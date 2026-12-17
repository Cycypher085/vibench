import { describe, expect, it } from '@vibench/test-kit';
import { claude } from '@vibench/sessions/testing';
import { entryText } from '../src/composer/batch.ts';
import { CoordinatorsError, type ToolResult } from '../src/index.ts';
import { directWorld, type DirectWorld, NAME, SETTLE } from './support/direct.ts';

// Interrupting a Worker's turn (kb/plans/coordinator/coordinator-interactions.md「打断」, G4; its
// criterion 16): the user's command and the Router's interrupt_worker both go through the sessions package's
// interrupt, which says whether there was a turn. Only a turn gets a command; what the turn ended as is its
// own record's (an interrupted one is for reference, one that ended first is a reply as usual).

/** What a tool call returned, or why it was refused. */
const told = (result: ToolResult) => (result.ok ? result.text : `(rejected) ${result.reason}`);

/** Why the user's interrupt was refused; it throws when it was not. */
const refusal = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    if (error instanceof CoordinatorsError) return { code: error.code, refusal: error.refusal, message: error.message };
    throw error;
  }
  throw new Error('not refused');
};

/** The Router gives the Worker work, and the Worker is in its turn on it: it took the input and said something. */
async function working(t: DirectWorld, message = 'Translate the README.') {
  expect(t.w.call(t.id, 'message_worker', { name: NAME, message }).ok).toBe(true);
  const call = t
    .thread()
    .filter((e) => e.kind === 'router.call')
    .at(-1)!;
  await t.w.settle();
  const input = t.sent(call.seq);
  t.w.device.emitAll(t.session(), [...claude.taken(input), claude.text('Translating…')]);
  await t.w.settle();
  return input;
}

/** The Worker's turn ends with only a background task left running; the Router has read its reply. */
async function backgroundOnly(t: DirectWorld) {
  const input = await working(t, 'Start the build in the background.');
  t.w.device.emitAll(t.session(), [
    claude.background(1),
    claude.text('Started the build.'),
    claude.result({ inputs: [input], reply: 'Started the build.' }),
  ]);
  await t.w.settle();
  await t.answer();
}

const interrupts = (t: DirectWorld) => t.w.runner.of('interrupt', t.session()).length;
const records = (t: DirectWorld) => t.records('interrupt_requested');

describe('the user interrupts a Worker (criterion 16)', () => {
  it('at work: the command goes out and a record for reference; the turn ends interrupted, for reference, the Router not woken', async () => {
    const t = await directWorld();
    const input = await working(t);
    expect(t.worker().interruptible).toBe(true);
    const attempts = t.attempts();
    const seq = t.w.coordinators.interruptWorker(t.id, NAME);
    expect(t.entry(seq)).toMatchObject({
      kind: 'system.event',
      from: 'system',
      to: 'router',
      expects: 'info',
      links: [NAME],
      content: { event: 'interrupt_requested', worker: NAME },
    });
    await t.w.settle();
    expect(interrupts(t)).toBe(1);
    t.w.device.emit(t.session(), claude.result({ inputs: [input], end: 'interrupted' }));
    await t.w.settle();
    expect(t.turnEnds().at(-1)).toMatchObject({ expects: 'info', content: { outcome: 'interrupted' } });
    await t.w.tick(SETTLE);
    expect(t.attempts()).toBe(attempts);
    expect(t.worker().failStreak).toBe(0);
  });

  it('after it took the input and before its first message: the same, an @name’s turn too', async () => {
    const t = await directWorld();
    const attempts = t.attempts();
    const seq = t.w.say(t.id, '@notes translate the first paragraph');
    await t.w.settle();
    const input = t.sent(seq);
    t.w.device.emitAll(t.session(), claude.taken(input));
    await t.w.settle();
    expect(t.worker().interruptible).toBe(true);
    t.w.coordinators.interruptWorker(t.id, NAME);
    await t.w.settle();
    expect(interrupts(t)).toBe(1);
    t.w.device.emit(t.session(), claude.result({ inputs: [input], end: 'interrupted' }));
    await t.w.settle();
    expect(t.turnEnds().at(-1)).toMatchObject({
      expects: 'info',
      links: [NAME, 'E:' + seq],
      content: { outcome: 'interrupted' },
    });
    await t.w.tick(SETTLE);
    expect(t.attempts()).toBe(attempts);
  });

  it('refused when only background tasks run or it is not working, saying which; an archived one or none: nothing recorded, no command', async () => {
    const t = await directWorld();
    const length = () => t.thread().length;
    let before = length();
    const idle = refusal(() => t.w.coordinators.interruptWorker(t.id, NAME));
    expect(idle).toMatchObject({ code: 'not_allowed', refusal: 'worker_not_working' });
    expect(idle.message).toMatch(/not working/);
    expect(length()).toBe(before);
    await backgroundOnly(t);
    before = length();
    const background = refusal(() => t.w.coordinators.interruptWorker(t.id, NAME));
    expect(background).toMatchObject({ code: 'not_allowed', refusal: 'worker_not_working' });
    expect(background.message).toMatch(/only its background tasks are running/);
    expect(length()).toBe(before);
    expect(refusal(() => t.w.coordinators.interruptWorker(t.id, 'ghost'))).toMatchObject({
      code: 'not_found',
      refusal: 'worker_not_found',
    });
    expect(t.w.call(t.id, 'archive_worker', { name: NAME }).ok).toBe(true);
    before = length();
    expect(refusal(() => t.w.coordinators.interruptWorker(t.id, NAME))).toMatchObject({
      code: 'not_allowed',
      refusal: 'worker_not_working',
    });
    expect(length()).toBe(before);
    expect(t.w.runner.of('interrupt')).toHaveLength(0);
    t.w.coordinators.end(t.id);
    expect(refusal(() => t.w.coordinators.interruptWorker(t.id, NAME))).toMatchObject({ refusal: 'coordinator_ended' });
  });

  it('then words: the words go out after the interrupt and are taken by the turn after it', async () => {
    const t = await directWorld();
    const input = await working(t);
    t.w.coordinators.interruptWorker(t.id, NAME);
    const said = t.sayIn('Stop that, translate only the title.');
    await t.w.settle();
    expect(t.w.runner.order(t.session()).slice(-2)).toEqual(['interrupt', 'send:Stop that, translate only the title.']);
    t.w.device.emit(t.session(), claude.result({ inputs: [input], end: 'interrupted' }));
    await t.w.settle();
    expect(t.turnEnds().at(-1)!.links).not.toContain('E:' + said);
    await t.reply('Only the title, then.', { inputs: [t.sent(said)] });
    expect(t.turnEnds().at(-1)).toMatchObject({
      expects: null,
      links: [NAME, 'E:' + said],
      content: { outcome: 'completed' },
    });
  });

  it('a turn that ends before the interrupt reaches it is a reply as usual: the Router is woken, the record of the request stays', async () => {
    const t = await directWorld();
    const input = await working(t);
    const attempts = t.attempts();
    t.w.runner.hold('interrupt');
    t.w.coordinators.interruptWorker(t.id, NAME);
    await t.w.settle();
    t.w.device.emitAll(t.session(), [
      claude.text('Translated.'),
      claude.result({ inputs: [input], reply: 'Translated.' }),
    ]);
    await t.w.settle();
    t.w.runner.release('interrupt');
    await t.w.settle();
    expect(t.turnEnds().at(-1)).toMatchObject({ expects: 'reply', content: { outcome: 'completed' } });
    expect(t.attempts()).toBe(attempts + 1);
    expect(records(t)).toHaveLength(1);
  });

  it('words right after the interrupt while its turn’s record is held: sent, not refused; an advisor over its tokens switches at the next input only', async () => {
    const t = await directWorld({ role: 'advisor' });
    const input = await working(t);
    const old = t.session();
    t.w.coordinators.interruptWorker(t.id, NAME);
    await t.w.settle();
    t.w.hold();
    t.w.device.emit(old, claude.result({ inputs: [input], end: 'interrupted' }));
    await t.w.settle();
    usage(t, 410_000, 10);
    const said = t.speak('Look at the glossary instead.');
    expect(t.session()).toBe(old);
    expect(t.entry(said)).toMatchObject({ inputSession: old });
    const message = t.w.call(t.id, 'message_worker', { name: NAME, message: 'And the index.' });
    expect(message.ok).toBe(true);
    await t.w.settle();
    expect(t.w.runner.order(old).slice(-2)).toEqual([
      'send:Look at the glossary instead.',
      expect.stringMatching(/^send:/),
    ]);
    await t.w.release();
    expect(t.turnEnds().at(-1)).toMatchObject({ content: { outcome: 'interrupted' } });
    const later = t
      .thread()
      .filter((e) => e.kind === 'router.call')
      .at(-1)!;
    await t.reply('Both.', { inputs: [t.sent(said), t.sent(later.seq)] });
    await t.answer();
    await t.w.tick(SETTLE);
    usage(t, 410_000, 10);
    expect(t.w.call(t.id, 'message_worker', { name: NAME, message: 'Next.' }).ok).toBe(true);
    expect(t.session()).not.toBe(old);
    expect(t.w.coordinators.worker(t.id, NAME)!.sessions.map((s) => s.endedReason)).toEqual(['tokens', null]);
  });

  it('a server restart does not interrupt the next turn', async () => {
    const t = await directWorld();
    const input = await working(t);
    t.w.runner.hold('interrupt');
    t.w.coordinators.interruptWorker(t.id, NAME);
    await t.w.settle();
    t.w.device.emitAll(t.session(), [
      claude.text('Translated.'),
      claude.result({ inputs: [input], reply: 'Translated.' }),
    ]);
    await t.w.settle();
    t.w.restart();
    await t.w.settle();
    t.w.runner.release('interrupt');
    await t.answer();
    await t.w.tick(SETTLE);
    const attempts = t.attempts();
    const seq = t.w.say(t.id, '@notes now the second paragraph');
    await t.w.settle();
    t.w.device.emitAll(t.session(), [...claude.taken(t.sent(seq)), claude.text('Translating the second.')]);
    await t.w.settle();
    await t.w.tick(SETTLE);
    await t.reply('Second done.', { inputs: [t.sent(seq)] });
    expect(interrupts(t)).toBe(1);
    expect(t.turnEnds().at(-1)).toMatchObject({ expects: 'reply', content: { outcome: 'completed' } });
    expect(t.attempts()).toBe(attempts + 1);
  });
});

describe('the Router’s interrupt_worker (criterion 16)', () => {
  it('interrupts a turn; refused, as a call, when only background tasks run or the Worker is not working', async () => {
    const t = await directWorld();
    const call = () => t.w.call(t.id, 'interrupt_worker', { name: NAME });
    const last = () =>
      t
        .thread()
        .filter((e) => e.kind === 'router.call')
        .at(-1)!;
    const idle = call();
    expect(idle.ok).toBe(false);
    expect(last()).toMatchObject({ rejected: true, content: { tool: 'interrupt_worker' } });
    await backgroundOnly(t);
    expect(call().ok).toBe(false);
    expect(last().rejected).toBe(true);
    expect(t.w.runner.of('interrupt')).toHaveLength(0);
    const input = await working(t);
    const attempts = t.attempts();
    expect(call().ok).toBe(true);
    expect(last()).toMatchObject({ rejected: false, links: [NAME] });
    // Then a message, after the interrupt's result: it goes out after the interrupt.
    expect(t.w.call(t.id, 'message_worker', { name: NAME, message: 'Only the title.' }).ok).toBe(true);
    const next = last();
    await t.w.settle();
    expect(t.w.runner.order(t.session()).slice(-2)).toEqual(['interrupt', expect.stringMatching(/^send:/)]);
    t.w.device.emit(t.session(), claude.result({ inputs: [input], end: 'interrupted' }));
    await t.w.settle();
    expect(t.turnEnds().at(-1)).toMatchObject({ expects: 'info', content: { outcome: 'interrupted' } });
    expect(records(t)).toHaveLength(0);
    await t.w.tick(SETTLE);
    expect(t.attempts()).toBe(attempts);
    expect(t.worker().failStreak).toBe(0);
    expect(t.turnEnds().at(-1)!.links).not.toContain('E:' + next.seq);
    await t.reply('Only the title.', { inputs: [t.sent(next.seq)] });
    expect(t.turnEnds().at(-1)).toMatchObject({
      expects: 'reply',
      links: [NAME, 'E:' + next.seq],
      content: { outcome: 'completed' },
    });
  });

  it('a refused one is not among the calls a retry says were made; one that interrupted is', async () => {
    const t = await directWorld();
    t.w.say(t.id, 'Hold notes for a moment.');
    await t.w.settle();
    t.router.play({
      calls: [
        { tool: 'interrupt_worker', args: { name: NAME } },
        { tool: 'message_worker', args: { name: NAME, message: 'Wait for me.' } },
        { tool: 'interrupt_worker', args: { name: NAME } },
      ],
      end: { failed: 'session_lost' },
    });
    await t.w.settle();
    const calls = t.thread().filter((e) => e.kind === 'router.call' && e.content.tool === 'interrupt_worker');
    expect(calls.map((e) => e.rejected)).toEqual([true, false]);
    await t.w.tick(1_000);
    const retry = t.router.unplayed().at(-1)!;
    const done = retry.text.split('\n').filter((line) => line.startsWith('- '));
    expect(done.filter((line) => line.startsWith('- interrupt_worker'))).toHaveLength(1);
    expect(done.filter((line) => line.startsWith('- message_worker'))).toHaveLength(1);
  });

  it('is the Router’s alone', async () => {
    const t = await directWorld();
    expect(t.w.coordinators.routerTools().map((tool) => tool.name)).toContain('interrupt_worker');
    const names = t.w.coordinators.toolsFor({ coordinatorId: t.id, sessionId: t.session() }).map((tool) => tool.name);
    expect(names.length).toBeGreaterThan(0);
    expect(names).not.toContain('interrupt_worker');
    expect(t.w.call(t.id, 'interrupt_worker', { name: NAME }, t.session())).toMatchObject({ ok: false });
  });
});

describe('interruptible', () => {
  it('says what an interrupt at the same moment does, in each of the four cases', async () => {
    const t = await directWorld();
    /** The Worker's interruptible, then what the user's interrupt did at the same moment. */
    const both = (name = NAME) => {
      const readable = t.w.coordinators.worker(t.id, name)!.interruptible;
      try {
        t.w.coordinators.interruptWorker(t.id, name);
        return [readable, 'turn'];
      } catch (error) {
        if (!(error instanceof CoordinatorsError)) throw error;
        return [readable, /background tasks/.test(error.message) ? 'background_only' : 'not working'];
      }
    };
    expect(both()).toEqual([false, 'not working']);
    expect(t.w.call(t.id, 'open_worker', { name: 'other', message: 'Wait.' }).ok).toBe(true);
    await t.answer();
    const starting = t.w.coordinators.worker(t.id, 'other')!.sessions[0]!.sessionId;
    expect(t.w.sessions.get(starting)?.status).toBe('starting');
    expect(both('other')).toEqual([false, 'not working']);
    // Not sent then: its first input goes once it runs.
    await t.w.started(t.id, { sessionId: starting });
    expect(t.w.inputs(t.id, starting)).toHaveLength(1);
    expect(t.w.runner.of('interrupt')).toHaveLength(0);
    await backgroundOnly(t);
    expect(both()).toEqual([false, 'background_only']);
    await working(t);
    expect(both()).toEqual([true, 'turn']);
    expect(t.w.coordinators.worker(t.id, NAME)!.interruptible).toBe(true);
    expect(t.w.call(t.id, 'archive_worker', { name: 'other' }).ok).toBe(true);
    expect(t.w.coordinators.worker(t.id, 'other')!.interruptible).toBe(false);
  });
});

describe('what the Router is told of it (snapshot)', () => {
  it('interrupt_worker’s result and its two refusals, the user’s interrupt as a record', async () => {
    const t = await directWorld();
    const call = () => told(t.w.call(t.id, 'interrupt_worker', { name: NAME }));
    const notWorking = call();
    await backgroundOnly(t);
    const background = call();
    await working(t);
    const interrupted = call();
    const record = t.entry(t.w.coordinators.interruptWorker(t.id, NAME));
    await expect(
      [interrupted, background, notWorking, entryText(record)].join('\n\n---\n\n') + '\n',
    ).toMatchFileSnapshot('./messages/interrupt.txt');
  });
});

/** The context usage of the current session, as the agent last reported it (cache 60 minutes). */
function usage(t: DirectWorld, used: number, minutesAgo: number) {
  t.w.client.prepare('UPDATE as_sessions SET context_usage = ? WHERE id = ?').run(
    JSON.stringify({
      usedTokens: used,
      windowTokens: 1_000_000,
      model: 'claude-opus-5-5',
      at: new Date(t.w.clock.at - minutesAgo * 60_000).toISOString(),
      cacheTtlMinutes: 60,
    }),
    t.session(),
  );
}
