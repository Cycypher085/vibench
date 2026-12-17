import { describe, expect, it } from '@vibench/test-kit';
import { claude, codex } from '@vibench/sessions/testing';
import { DIRECT_TALK_TEXT, QUESTIONS_CANCELLED_REASON, USER_TALKED_TEXT } from '@vibench/prompts';
import { and, eq } from 'drizzle-orm';
import { CoordinatorsError, type ToolResult } from '../src/index.ts';
import { crdWorkerSessions } from '../src/schema.ts';
import { FakeDeviceFiles, FakeFiles } from './support/files.ts';
import { directWorld, MIN, NAME, SETTLE } from './support/direct.ts';

// The user's words to a Worker (kb/plans/coordinator/coordinator-interactions.md「直通」「在会话里直接谈」,
// G1a; acceptance criteria 11 and 12): an @name goes through the Router's box for its reference, words said
// in the Worker's session are for nobody but the two of them. What the Router may read of them is the leak
// test's (direct-leak.test.ts).

const refusal = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    if (error instanceof CoordinatorsError) return { code: error.code, refusal: error.refusal };
    throw error;
  }
  throw new Error('not refused');
};

/** What a tool call returned, or why it was refused. */
const told = (result: ToolResult) => (result.ok ? result.text : result.reason);

const question = {
  question: 'Which glossary?',
  impact: 'The wording waits.',
  options: [{ name: 'A' }, { name: 'B' }],
  recommend: 'A',
};

describe('@name (criterion 11)', () => {
  it('goes to the Worker as written, recorded for the Router’s reference; the reply wakes the Router and points back', async () => {
    const t = await directWorld();
    const before = t.attempts();
    const text = '@notes  translate the first paragraph {{title}} $&  \n';
    const seq = t.w.say(t.id, text);
    expect(t.entry(seq)).toMatchObject({ kind: 'user.message', to: NAME, expects: 'info', content: { text } });
    expect(t.entry(seq).content).toEqual({ text });
    await t.w.settle();
    const input = t.lastInput();
    expect(input.text).toBe(text);
    expect(t.w.sessions.input(t.session(), input.inputId)?.origin ?? null).toBeNull();
    expect(t.entry(seq)).toMatchObject({ inputSession: t.session(), inputId: input.inputId });
    await t.w.settle();
    expect(t.attempts()).toBe(before);
    await t.reply('Translated.');
    const turn = t.turnEnds().at(-1)!;
    expect(turn).toMatchObject({ expects: 'reply', links: [NAME, 'E:' + seq] });
    expect(t.attempts()).toBe(before + 1);
    const batch = t.w.batches(t.id).at(-1)!.text;
    expect(batch).toContain(`to="${NAME}"`);
    expect(batch).toContain(text);
    expect(batch).toContain('Translated.');
  });

  it('to wins over the start of the words; a name with punctuation after it or of no Worker goes to the Router', async () => {
    const t = await directWorld();
    expect(t.entry(t.w.coordinators.say(t.id, '@other look', { to: NAME })).to).toBe(NAME);
    for (const text of ['@notes：看一下', '@notes, look', '@nobody look', 'look @notes', '@Notes look'])
      expect(t.entry(t.w.say(t.id, text))).toMatchObject({ to: 'router', expects: 'reply' });
    expect(t.entry(t.w.say(t.id, '@notes\nlook'))).toMatchObject({ to: NAME, expects: 'info' });
    expect(t.entry(t.w.say(t.id, '@notes'))).toMatchObject({ to: NAME });
  });

  it('refuses an archived Worker, a Worker of no name, via or reactivate without to: nothing recorded', async () => {
    const t = await directWorld();
    const length = t.thread().length;
    expect(refusal(() => t.w.coordinators.say(t.id, 'hi', { to: 'ghost' }))).toEqual({
      code: 'not_found',
      refusal: 'worker_not_found',
    });
    expect(refusal(() => t.w.coordinators.say(t.id, 'hi', { via: 'session' }))).toMatchObject({
      code: 'invalid_message',
    });
    expect(refusal(() => t.w.coordinators.say(t.id, 'hi', { reactivate: true }))).toMatchObject({
      code: 'invalid_message',
    });
    expect(t.thread()).toHaveLength(length);
    expect(t.w.call(t.id, 'archive_worker', { name: NAME }).ok).toBe(true);
    const archived = t.thread().length;
    for (const say of [
      () => t.w.say(t.id, '@notes hi'),
      () => t.sayIn('hi'),
      () => t.w.coordinators.say(t.id, 'hi', { to: NAME }),
    ])
      expect(refusal(say)).toEqual({ code: 'not_allowed', refusal: 'worker_archived' });
    expect(t.thread()).toHaveLength(archived);
  });

  it('starts with no direct conversation when the reactivation attachment cannot be delivered', async () => {
    const device = new FakeDeviceFiles();
    const files = new FakeFiles();
    const t = await directWorld({ deviceFiles: device, files });
    t.sayIn('Private talk before archive.');
    await t.reply('Done.');
    expect(!!t.worker().takeover).toBe(true);
    t.release();
    expect(t.w.call(t.id, 'archive_worker', { name: NAME }).ok).toBe(true);
    await t.w.settle();
    t.w.device.emit(t.session(), claude.ended('stopped'));
    await t.w.settle();
    await t.w.tick(60 * MIN);
    device.fail('deliver', 'invalid_request');
    const seq = t.w.coordinators.say(t.id, 'Review this.', {
      to: NAME,
      reactivate: true,
      attachments: [files.keep(t.id, 'broken.md', 'x')],
    });
    await t.w.settle();
    expect(t.entry(seq).held).toBe('dropped');
    await t.w.tick(1000);
    expect(!!t.worker().takeover).toBe(false);
    expect(t.worker().state).not.toMatchObject({ waitingFor: 'conversation' });
    expect(told(t.w.call(t.id, 'read', { id: NAME }))).not.toContain(DIRECT_TALK_TEXT);
    expect(t.records('conversation_idle')).toHaveLength(0);
    expect(t.entry(t.sayIn('Start again.')).content.opens).toBeUndefined();
  });

  it('keeps the failure count until a deferred human input reaches the Worker', async () => {
    const device = new FakeDeviceFiles();
    const files = new FakeFiles();
    const t = await directWorld({ deviceFiles: device, files, workerFailureCap: 1 });
    t.w.device.fail(t.session());
    await t.w.settle();
    expect(t.worker().failStreak).toBe(1);
    device.fail('deliver', 'invalid_request');
    const failed = t.sayIn('Review.', { attachments: [files.keep(t.id, 'bad.md', 'x')] });
    await t.w.settle();
    expect(t.entry(failed).held).toBe('dropped');
    expect(t.worker().failStreak).toBe(1);
    const sent = t.sayIn('Review.', { attachments: [files.keep(t.id, 'good.md', 'ok')] });
    await t.w.settle();
    expect(t.sent(sent)).toBeTruthy();
    expect(t.worker().failStreak).toBe(0);
  });

  it('delivers an addressed file, later private words and hand back in order once across restart', async () => {
    const device = new FakeDeviceFiles();
    const files = new FakeFiles();
    const t = await directWorld({ deviceFiles: device, files });
    device.hold('deliver');
    const first = t.w.coordinators.say(t.id, '@notes  ![[a.md]]  ', { attachments: [files.keep(t.id, 'a.md', 'A')] });
    const later = t.sayIn('Look again.');
    const back = t.w.coordinators.handBack(t.id, NAME, true);
    const before = t.attempts();
    t.w.say(t.id, 'What happened?');
    await t.w.settle();
    expect(t.attempts()).toBe(before);
    expect(t.w.call(t.id, 'message_worker', { name: NAME, message: 'Do more.' }).ok).toBe(false);
    expect([first, later, back].map((n) => t.entry(n).held)).toEqual(['attachments', 'worker', 'worker']);
    expect([first, later, back].map(t.sent)).toEqual([null, null, null]);
    t.w.restart();
    device.release('deliver');
    await t.w.settle();
    await t.w.tick(10_001);
    expect(
      t.w
        .inputs(t.id, t.session())
        .slice(1)
        .map((i) => i.inputId),
    ).toEqual([first, later, back].map(t.sent));
    expect(
      t.w
        .inputs(t.id, t.session())
        .slice(1, 3)
        .map((i) => i.text),
    ).toEqual([`@notes  [File: /att/${t.id}/cfl_1/a.md]  `, 'Look again.']);
    expect(t.attempts()).toBe(before + 1);
  });

  it('drops all queued inputs at archive, even when the same Worker immediately reactivates', async () => {
    const device = new FakeDeviceFiles();
    const files = new FakeFiles();
    const t = await directWorld({ deviceFiles: device, files });
    device.hold('deliver');
    const old = t.sayIn('', { attachments: [files.keep(t.id, 'old.md', 'old')] });
    const later = t.sayIn('Old conversation.');
    await t.w.settle();
    t.release();
    expect(t.w.call(t.id, 'archive_worker', { name: NAME }).ok).toBe(true);
    const fresh = t.sayIn('New', { reactivate: true, attachments: [files.keep(t.id, 'new.md', 'new')] });
    device.release('deliver');
    await t.w.settle();
    expect([old, later].map((n) => t.entry(n))).toMatchObject([
      { held: 'dropped', heldDetail: { kind: 'worker_archived' }, inputId: null },
      { held: 'dropped', heldDetail: { kind: 'worker_archived' }, inputId: null },
    ]);
    expect(t.entry(fresh)).toMatchObject({ held: null, inputSession: t.session() });
    expect(t.sent(fresh)).toBeTruthy();
  });

  it('refuses the words while the Worker’s last turn is on its way and its process gone: nothing kept', async () => {
    const t = await directWorld();
    const session = t.session();
    t.w.hold();
    const input = t.sent(t.sayIn('one'));
    await t.reply('One.', { inputs: [input] });
    t.w.device.fail(session);
    await t.w.settle();
    const length = t.thread().length;
    expect(refusal(() => t.sayIn('two'))).toEqual({ code: 'not_allowed', refusal: 'worker_settling' });
    expect(t.thread()).toHaveLength(length);
    const row = t.w.db
      .select()
      .from(crdWorkerSessions)
      .where(and(eq(crdWorkerSessions.sessionId, session)))
      .get()!;
    expect(row.settlingRefused).toEqual([]);
    await t.w.release();
    expect(t.sayIn('two')).toBeGreaterThan(0);
  });
});

describe('talking in the Worker’s session (criterion 12)', () => {
  it('three rounds: the Router is never woken; no implicit opening; the Worker waits for the user', async () => {
    const t = await directWorld();
    const before = { attempts: t.attempts(), batches: t.w.batches(t.id).length };
    const said: number[] = [];
    for (const round of [1, 2, 3]) {
      said.push(t.sayIn(`round ${round}`));
      await t.reply(`answer ${round}`);
    }
    await t.w.tick(SETTLE);
    expect({ attempts: t.attempts(), batches: t.w.batches(t.id).length }).toEqual(before);
    expect(said.map((seq) => t.entry(seq))).toMatchObject([
      { to: NAME, expects: null, content: { text: 'round 1', via: 'session' } },
      { to: NAME, expects: null, content: { text: 'round 2', via: 'session' } },
      { to: NAME, expects: null, content: { text: 'round 3', via: 'session' } },
    ]);
    expect(said.map((seq) => t.entry(seq).content.opens)).toEqual([undefined, undefined, undefined]);
    expect(
      t
        .turnEnds()
        .slice(-3)
        .map((e) => [e.expects, e.links]),
    ).toEqual(said.map((seq) => [null, [NAME, 'E:' + seq]]));
    expect(t.worker()).toMatchObject({
      takeover: { talked: true },
      state: { state: 'waiting_user', waitingFor: 'conversation' },
    });
    expect(told(t.w.call(t.id, 'list', { what: 'workers' }))).toContain(DIRECT_TALK_TEXT);
    expect(told(t.w.call(t.id, 'read', { id: NAME }))).toContain(DIRECT_TALK_TEXT);
    expect(t.w.call(t.id, 'read', { id: 'E:' + said[0] })).toMatchObject({ ok: false });
    for (const tool of ['message_worker', 'archive_worker', 'interrupt_worker']) {
      expect(
        t.w.call(t.id, tool, { name: NAME, ...(tool === 'message_worker' ? { message: 'Wait' } : {}) }),
      ).toMatchObject({ ok: false, reason: expect.stringContaining('taken over') });
    }
    t.release();
    expect(t.w.call(t.id, 'message_worker', { name: NAME, message: 'Go on with the README.' }).ok).toBe(true);
    expect(!!t.worker().takeover).toBe(false);
    expect(told(t.w.call(t.id, 'read', { id: NAME }))).not.toContain(DIRECT_TALK_TEXT);
    expect(t.entry(t.sayIn('round 4')).content.opens).toBeUndefined();
  });

  it('while it answers the user it is working and still read as talking with the user', async () => {
    const t = await directWorld();
    const said = t.sayIn('look at this');
    t.w.device.emitAll(t.session(), claude.taken(t.sent(said)));
    await t.w.settle();
    expect(t.worker()).toMatchObject({ takeover: { talked: true }, state: { state: 'working' } });
    expect(told(t.w.call(t.id, 'list', { what: 'workers' }))).toContain(DIRECT_TALK_TEXT);
  });

  it('the idle clock leaves it alone and the quiet clock counts it as the user’s; an @name is no talk, reminded as usual', async () => {
    const IDLE = 10 * MIN;
    const QUIET = 8 * MIN;
    const t = await directWorld({ idleRemindMs: IDLE, quietMs: QUIET, task: true });
    t.sayIn('let us talk');
    await t.reply('Sure.');
    await t.w.tick(SETTLE);
    await t.w.tick(3 * IDLE);
    await t.w.tick(3 * IDLE);
    expect([...t.records('worker_idle'), ...t.records('quiet')]).toEqual([]);
    expect(t.records('conversation_idle')).toMatchObject([{ content: { worker: NAME, tasks: ['T1'] } }]);
    t.w.say(t.id, '@notes carry on');
    await t.reply('Carrying on.');
    await t.answer();
    await t.w.tick(SETTLE);
    expect(t.worker().takeover).toMatchObject({ talked: true });
    t.release();
    await t.w.tick(IDLE);
    expect(t.records('worker_idle')).toHaveLength(0);
    await t.w.tick(IDLE + 1);
    expect(t.records('worker_idle').map((e) => e.content.worker)).toEqual([NAME]);
  });

  it('a turn of the Router’s work the user also spoke in wakes the Router, saying so without the words', async () => {
    const t = await directWorld();
    expect(t.w.call(t.id, 'message_worker', { name: NAME, message: 'Translate the README.' }).ok).toBe(true);
    const call = t
      .thread()
      .filter((e) => e.kind === 'router.call')
      .at(-1)!;
    const routerInput = t.sent(call.seq);
    t.w.device.emitAll(t.session(), claude.taken(routerInput));
    await t.w.settle();
    const said = t.sayIn('Also keep the headings in English.');
    const userInput = t.sent(said);
    t.w.device.emitAll(t.session(), [
      ...claude.taken(userInput),
      claude.text('Translated, headings kept.'),
      claude.result({ inputs: [routerInput, userInput], reply: 'Translated, headings kept.' }),
    ]);
    await t.w.settle();
    const turn = t.turnEnds().at(-1)!;
    expect(turn).toMatchObject({ expects: 'reply', links: [NAME, 'E:' + call.seq], content: { userTalked: true } });
    expect(turn.links).not.toContain('E:' + said);
    const batch = t.w.batches(t.id).at(-1)!.text;
    expect(batch).toContain(USER_TALKED_TEXT);
    expect(batch).not.toContain('Also keep the headings');
    expect(batch).not.toContain('E:' + said);
  });

  it('keeps the old rules for an error or a usage limit, for a turn of no input, and hides one only the words caused even interrupted', async () => {
    const t = await directWorld();
    await t.answer();
    const attempts = t.attempts();
    const input = t.sent(t.sayIn('stop halfway'));
    t.w.device.emitAll(t.session(), claude.taken(input));
    await t.w.settle();
    t.w.coordinators.interruptWorker(t.id, NAME);
    await t.w.settle();
    t.w.device.emit(t.session(), claude.result({ inputs: [input], end: 'interrupted' }));
    await t.w.settle();
    expect(t.turnEnds().at(-1)).toMatchObject({ expects: null, content: { outcome: 'interrupted' } });
    expect(t.attempts()).toBe(attempts);
    await t.w.tick(SETTLE);
    await t.reply('A background task finished.', { inputs: [] });
    expect(t.turnEnds().at(-1)).toMatchObject({ expects: null, links: [NAME] });
    t.sayIn('break it');
    await t.reply('', { end: 'error' });
    expect(t.turnEnds().at(-1)).toMatchObject({
      expects: 'act',
      links: [NAME],
      content: { outcome: 'error', userTalked: true },
    });
    t.sayIn('use it up');
    await t.reply('', { end: 'usage_limit' });
    expect(t.turnEnds().at(-1)).toMatchObject({ links: [NAME], content: { outcome: 'usage_limit', userTalked: true } });
    expect(t.turnEnds().at(-1)!.expects).not.toBeNull();
  });

  it.each([false, true])('Codex candidates with addressed input %s', async (mixed) => {
    const t = await directWorld({ agent: 'codex' });
    if (mixed) t.w.say(t.id, '@notes begin');
    else t.sayIn('first');
    await t.w.settle();
    const turn = t.codexTurn();
    t.w.device.emit(t.session(), codex.turnStarted('codex-thread', turn));
    await t.w.settle();
    t.sayIn('second');
    await t.w.settle();
    t.w.device.emitAll(t.session(), [
      codex.agentMessage('Both.', 'final_answer'),
      codex.turnCompleted('codex-thread', turn),
    ]);
    await t.w.settle();
    expect(t.turnEnds().at(-1)).toMatchObject({ expects: mixed ? 'reply' : null, content: { unattributed: true } });
  });

  it('cancels the open Questions asked for it when the user talks in its session, not on an @name; an answer racing it is refused', async () => {
    const t = await directWorld();
    const ask = () => {
      expect(t.w.call(t.id, 'ask_user', { questions: [question], for_worker: NAME }).ok).toBe(true);
      return t.w.coordinators.questions(t.id).at(-1)!;
    };
    const q1 = ask();
    t.speak('A public note');
    t.w.say(t.id, '@notes hello');
    expect(t.w.coordinators.questions(t.id).at(-1)!.status).toBe('open');
    const attempts = t.attempts();
    const said = t.sayIn('No need to wait for that question: take A.');
    const cancelled = t.w.coordinators.questions(t.id).find((q) => q.n === q1.n)!;
    expect(cancelled).toMatchObject({
      status: 'cancelled',
      cancelledBy: 'system',
      cancelReason: QUESTIONS_CANCELLED_REASON,
    });
    const [record] = t.records('questions_cancelled');
    expect(record).toMatchObject({
      kind: 'system.event',
      expects: 'info',
      links: [NAME, 'Q' + q1.n],
      content: { event: 'questions_cancelled', worker: NAME, questions: ['Q' + q1.n] },
    });
    expect(record!.seq).toBeLessThan(said);
    await t.w.settle();
    expect(t.attempts()).toBe(attempts);
    expect(
      refusal(() => t.w.coordinators.answerGroup(t.id, q1.askedEntry, [{ n: q1.n, option: 'A' }], 'alice')),
    ).toMatchObject({
      code: 'question_not_open',
    });
    // Answered first, nothing is left to cancel.
    const q2 = ask();
    t.w.coordinators.answerGroup(t.id, q2.askedEntry, [{ n: q2.n, option: 'B' }], 'alice');
    t.sayIn('Thanks.');
    expect(t.records('questions_cancelled')).toHaveLength(1);
    expect(t.w.coordinators.questions(t.id).find((q) => q.n === q2.n)!.status).toBe('answered');
  });

  it('words said in the session that did not arrive are recorded for the user only; the program’s own input for the Router', async () => {
    const t = await directWorld();
    await t.answer();
    const attempts = t.attempts();
    for (const kind of ['input_failed', 'input_unknown']) {
      const input = t.sent(t.sayIn(kind));
      await t.w.inject(t.session(), kind, { at: 't', input, error: { code: 'gone' } });
      expect(t.records(kind).at(-1)).toMatchObject({ expects: null, links: [NAME], content: { automatic: false } });
    }
    expect(t.attempts()).toBe(attempts);
    await t.w.inject(t.session(), 'input_failed', { at: 't', input: 'auto-resume-1', error: { code: 'gone' } });
    expect(t.records('input_failed').at(-1)).toMatchObject({ expects: 'act', content: { automatic: true } });
    expect(t.attempts()).toBe(attempts + 1);
  });
});

describe('what the Router is told of it (snapshot)', () => {
  it('a Worker talking with the user, the Questions cancelled for it and a mixed turn, as the Router reads them', async () => {
    const t = await directWorld();
    expect(t.w.call(t.id, 'ask_user', { questions: [question], for_worker: NAME }).ok).toBe(true);
    await t.answer();
    t.sayIn('Take A, and let us talk.');
    await t.reply('Sure.');
    await t.w.tick(SETTLE);
    const talking = [told(t.w.call(t.id, 'list', { what: 'workers' })), told(t.w.call(t.id, 'read', { id: NAME }))];
    t.release();
    expect(t.w.call(t.id, 'message_worker', { name: NAME, message: 'Translate the README.' }).ok).toBe(true);
    const call = t
      .thread()
      .filter((e) => e.kind === 'router.call')
      .at(-1)!;
    t.w.device.emitAll(t.session(), claude.taken(t.sent(call.seq)));
    await t.w.settle();
    const said = t.sayIn('Keep the headings.');
    t.w.device.emitAll(t.session(), [
      ...claude.taken(t.sent(said)),
      claude.text('Translated.'),
      claude.result({ inputs: [t.sent(call.seq), t.sent(said)], reply: 'Translated.' }),
    ]);
    await t.w.settle();
    const batch = t.w.batches(t.id).at(-1)!.text;
    await expect([...talking, batch].join('\n\n---\n\n') + '\n').toMatchFileSnapshot('./messages/direct-talk.txt');
  });
});

it('takes over between speech and reply, rejects stale sends and preserves the takeover on reopen', async () => {
  const t = await directWorld();
  expect(t.worker()).toMatchObject({ takeover: null, takeoverAsked: false });
  const first = t.speak('public');
  expect(t.entry(first).expects).toBe('info');
  expect(t.worker().takeoverAsked).toBe(true);
  await t.reply('public answer');
  expect(t.turnEnds().at(-1)).toMatchObject({ expects: 'reply', links: [NAME, 'E:' + first] });
  await t.answer();
  const attempts = t.attempts();
  t.speak('still public');
  const take = t.take();
  expect(t.worker().takeover).toEqual({ since: t.entry(take).at, talked: false });
  const size = t.thread().length;
  expect(refusal(t.take).refusal).toBe('worker_taken_over');
  expect(refusal(() => t.speak('stale', { takenOver: false })).refusal).toBe('takeover_changed');
  expect(t.thread()).toHaveLength(size);
  await t.reply('private answer');
  expect(t.turnEnds().at(-1)?.expects).toBeNull();
  expect(t.attempts()).toBe(attempts);
  t.w.coordinators.end(t.id);
  t.w.coordinators.reopen(t.id);
  expect(t.worker().takeover?.since).toBe(t.entry(take).at);
});

it('a direct hand back during work sends nothing, the pending reply is public', async () => {
  const t = await directWorld();
  const seq = t.sayIn('private');
  t.w.device.emitAll(t.session(), claude.taken(t.sent(seq)));
  await t.w.settle();
  const before = t.attempts();
  const back = t.release();
  expect(t.entry(back)).toMatchObject({ inputId: null, expects: 'info', content: { summary: false } });
  expect(refusal(() => t.speak('private', { takenOver: true })).refusal).toBe('takeover_changed');
  await t.w.settle();
  expect(t.attempts()).toBe(before);
  expect(t.lastInput().inputId).toBe(t.sent(seq));
  t.w.device.emit(t.session(), claude.result({ inputs: [t.sent(seq)], reply: 'Done' }));
  await t.w.settle();
  expect(t.turnEnds().at(-1)).toMatchObject({ expects: 'reply', links: [NAME], content: { userTalked: true } });
});

it('freezes visibility before attachment delivery and never queues direct hand back', async () => {
  const device = new FakeDeviceFiles();
  const files = new FakeFiles();
  const t = await directWorld({ deviceFiles: device, files });
  device.hold('deliver');
  const first = t.speak('public', { attachments: [files.keep(t.id, 'a.txt', 'A')] });
  t.take();
  const second = t.speak('private', { attachments: [files.keep(t.id, 'b.txt', 'B')] });
  await t.w.settle();
  const back = t.release();
  expect(t.entry(back)).toMatchObject({ inputId: null, held: null });
  device.release('deliver');
  await t.w.settle();
  expect(t.entry(first)).toMatchObject({ expects: 'info', inputId: expect.any(String) });
  expect(t.entry(second)).toMatchObject({ expects: null, inputId: expect.any(String) });
  expect(t.lastInput().inputId).toBe(t.sent(second));
  await t.reply('ok', { inputs: [t.sent(first), t.sent(second)] });
  expect(t.turnEnds().at(-1)).toMatchObject({ links: [NAME, 'E:' + first], content: { userTalked: true } });
});
