import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { crdWorkerSessions } from '../src/schema.ts';
import { sendToWorker } from '../src/workers/sessions.ts';
import { dies, directWorld, NAME, SETTLE, type DirectOptions, type DirectWorld } from './support/direct.ts';
import { FakeDeviceFiles, FakeFiles } from './support/files.ts';
import { testCtx } from './support/worker.ts';

// A person's words on the way into a Worker's session (kb/plans/coordinator/coordinator-interactions.md
// 「直通」, G1b; its criterion 15 but for the hand back and the reactivation, G2 and G3): they clear
// the failures in a row (D281) after counting what the session already shows, they are not refused at the
// cap, and they go to a new session the way the Router's do, carried again when a brief is lost.

const HEADER = '## Messages for you not handled yet, oldest first';
/** The part of a new session's first input after the brief: the messages, each as sent. */
function carried(text: string): string[] {
  const at = text.indexOf(`\n\n${HEADER}\n\n`);
  return at < 0 ? [] : text.slice(at + HEADER.length + 4).split('\n\n---\n\n');
}
const briefOf = (text: string) => text.split(`\n\n${HEADER}\n\n`)[0]!;
const count = (text: string, part: string) => text.split(part).length - 1;

/** The Worker's session rows, oldest first. */
const rows = (t: DirectWorld) => t.worker().sessions;
const sessionRow = (t: DirectWorld, sessionId: string) =>
  t.w.db
    .select()
    .from(crdWorkerSessions)
    .where(and(eq(crdWorkerSessions.sessionId, sessionId)))
    .get()!;

/** The ways a person's words reach a Worker in this step: said in its session, or through the Router's box. */
const ways: [string, (t: DirectWorld, text: string) => number][] = [
  ['said in its session', (t, text) => t.speak(text)],
  ['@name', (t, text) => t.w.say(t.id, `@${NAME} ${text}`)],
];

/** The Router tells the Worker something: whether that went through. */
const routerTells = (t: DirectWorld) => t.w.call(t.id, 'message_worker', { name: NAME, message: 'Go on.' });

describe('a person’s words clear the failures in a row (D281)', () => {
  it.each(ways)(
    '%s to a Worker past the cap after its process exits: it comes back, the count is 0, the Router is heard again',
    async (_, say) => {
      const t = await directWorld({ workerFailureCap: 1 });
      const sessionId = t.session();
      t.w.device.fail(sessionId);
      await t.w.settle();
      expect(t.worker()).toMatchObject({ failStreak: 1, failing: true });
      expect(routerTells(t)).toMatchObject({ ok: false, reason: expect.stringContaining('consecutive failure') });
      const starts = t.w.runner.of('start', sessionId).length;

      const seq = say(t, 'Carry on.');
      expect(t.worker()).toMatchObject({ failStreak: 0, failing: false });
      expect(t.entry(seq)).toMatchObject({ inputSession: sessionId });
      await t.w.settle();
      expect(t.w.runner.of('start', sessionId)).toHaveLength(starts + 1);
      await t.w.started(t.id, { sessionId });
      expect(t.lastInput().text).toContain('Carry on.');
      expect(routerTells(t).ok).toBe(true);
    },
  );

  it.each(ways)(
    '%s to a Worker past the cap whose session cannot come back: a new session, the count is 0',
    async (_, say) => {
      const t = await directWorld({ workerFailureCap: 1 });
      const { sessionId, failure } = dies(t);
      await t.w.inject(sessionId, 'recovery_failed', failure);
      // At the cap the dead session stays the current one, for a person to bring it back.
      expect(t.worker()).toMatchObject({ failStreak: 1, failing: true });
      expect(rows(t)).toHaveLength(1);
      expect(routerTells(t).ok).toBe(false);

      const seq = say(t, 'Carry on.');
      expect(t.worker()).toMatchObject({ failStreak: 0, failing: false });
      expect(rows(t).map((s) => s.endedReason)).toEqual(['dead', null]);
      expect(t.entry(seq).inputSession).toBe(t.session());
      expect(routerTells(t).ok).toBe(true);
    },
  );

  it('a failed exit the session shows before its event: counted first, then cleared; the late event leaves the count at 0', async () => {
    const t = await directWorld();
    const sessionId = t.session();
    t.w.hold();
    t.w.device.fail(sessionId);
    await t.w.settle();
    expect(t.w.sessions.get(sessionId)).toMatchObject({ status: 'ended', endReason: 'failed', dead: false });
    expect(t.worker().failStreak).toBe(1);
    t.sayIn('Carry on.');
    expect(t.worker().failStreak).toBe(0);
    // Counted: marked on the session, so its event does not count it once more.
    expect(sessionRow(t, sessionId).failedRun).toBeGreaterThan(0);
    await t.w.release();
    expect(t.records('ended')).toHaveLength(1);
    expect(t.worker()).toMatchObject({ failStreak: 0, failing: false });
  });

  it('a death the session shows before its event: counted first, then cleared; the late event leaves the count at 0', async () => {
    const t = await directWorld();
    const { sessionId, failure } = dies(t);
    expect(t.worker().failStreak).toBe(1);
    t.sayIn('Carry on.');
    expect(t.worker().failStreak).toBe(0);
    expect(sessionRow(t, sessionId)).toMatchObject({ deathCounted: true, endedReason: 'dead' });
    await t.w.inject(sessionId, 'recovery_failed', failure);
    expect(t.worker()).toMatchObject({ failStreak: 0, failing: false });
  });

  it('refused while the last turn’s record is on its way: nothing on the Thread, no refusal kept for a record to name', async () => {
    const t = await directWorld();
    const sessionId = t.session();
    t.w.hold();
    const input = t.sent(t.sayIn('one'));
    await t.reply('One.', { inputs: [input] });
    t.w.device.fail(sessionId);
    await t.w.settle();
    const length = t.thread().length;
    // The way in itself, given a person's words: the refusal is not kept (the Router's is, see worker-failures).
    const sent = t.w.db.transaction((tx) =>
      sendToWorker(testCtx(t.w), tx, t.id, NAME, 'two', { seq: 999, human: 'direct' }),
    );
    expect(sent).toEqual({ refusal: { kind: 'worker_settling' } });
    expect(sessionRow(t, sessionId).settlingRefused).toEqual([]);
    expect(t.thread()).toHaveLength(length);
    await t.w.release();
    expect(t.records('ended').at(-1)?.content.settlingRefused).toBeUndefined();
    expect(t.turnEnds().at(-1)?.content.settlingRefused).toBeUndefined();
    t.sayIn('two');
    expect(t.worker().failStreak).toBe(0);
  });
});

/** Makes the next input of the Worker go to a new session, for this reason. */
const switches: [string, DirectOptions, (t: DirectWorld) => void][] = [
  ['dead', {}, (t) => void dies(t)],
  ['requested', { role: 'advisor' }, (t) => t.w.coordinators.switchWorkerSession(t.id, NAME, 'alice')],
  ['cache_expired', { role: 'advisor' }, (t) => usage(t, 410_000, 61)],
];

/** The context usage of the current session, as the agent last reported it (cache 60 minutes). */
function usage(t: DirectWorld, used: number, minutesAgo: number, windowTokens = 1_000_000) {
  t.w.client.prepare('UPDATE as_sessions SET context_usage = ? WHERE id = ?').run(
    JSON.stringify({
      usedTokens: used,
      windowTokens,
      model: 'claude-opus-5-5',
      at: new Date(t.w.clock.at - minutesAgo * 60_000).toISOString(),
      cacheTtlMinutes: 60,
    }),
    t.session(),
  );
}

describe('an advisor keeps the conversation for direct talk and its summary', () => {
  it('keeps the first message, follow-up and hand back, then rechecks usage for the Router', async () => {
    const t = await directWorld({ role: 'advisor' });
    const old = t.session();
    for (const used of [130_257, 410_000]) {
      usage(t, used, 2);
      expect(t.entry(t.sayIn('One more detail.')).inputSession).toBe(old);
      await t.reply('Noted.');
      await t.w.tick(SETTLE);
    }
    usage(t, 420_000, 2);
    const summary = t.w.coordinators.handBack(t.id, NAME, true);
    expect(t.entry(summary).inputSession).toBe(old);
    await t.reply('Summary.');
    await t.answer();
    await t.w.tick(SETTLE);
    usage(t, 430_000, 2);
    expect(routerTells(t).ok).toBe(true);
    expect(rows(t).map((s) => s.endedReason)).toEqual(['tokens', null]);
  });

  it('decides by the queued message even if hand back is already queued behind it', async () => {
    const files = new FakeFiles();
    const t = await directWorld({ role: 'advisor', files, deviceFiles: new FakeDeviceFiles() });
    const old = t.session();
    usage(t, 410_000, 2);
    const said = t.sayIn('Look.', { attachments: [files.keep(t.id, 'a.md', 'A')] });
    const summary = t.w.coordinators.handBack(t.id, NAME, true);
    await t.w.settle();
    expect([t.entry(said).inputSession, t.entry(summary).inputSession]).toEqual([old, old]);
  });

  it('checks a queued @name with an attachment against the fixed dispatch threshold on delivery', async () => {
    for (const used of [400_000, 400_001]) {
      const device = new FakeDeviceFiles();
      const files = new FakeFiles();
      const t = await directWorld({ role: 'advisor', files, deviceFiles: device });
      const old = t.session();
      device.hold('deliver');
      const seq = t.w.coordinators.say(t.id, `@${NAME} ![[a.md]]`, { attachments: [files.keep(t.id, 'a.md', 'A')] });
      await t.w.settle();
      expect(t.entry(seq).held).toBe('attachments');
      usage(t, used, 2, 512_000);
      device.release('deliver');
      await t.w.settle();
      expect(rows(t).map((s) => s.endedReason)).toEqual(used > 400_000 ? ['tokens', null] : [null]);
      expect(t.entry(seq).inputSession).toBe(t.session());
      if (used > 400_000) {
        expect(t.session()).not.toBe(old);
        await t.w.started(t.id, { sessionId: t.session() });
        expect(carried(t.lastInput().text)).toEqual([`@${NAME} [File: /att/${t.id}/cfl_1/a.md]`]);
      }
    }
  });

  it('an @name in the Router box preserves takeover and applies the dispatch threshold', async () => {
    const t = await directWorld({ role: 'advisor' });
    t.sayIn('Look.');
    await t.reply('Done.');
    await t.w.tick(SETTLE);
    usage(t, 410_000, 2);
    t.w.say(t.id, `@${NAME} Next.`);
    expect(rows(t).map((s) => s.endedReason)).toEqual(['tokens', null]);
  });
});

describe('other reasons to switch still apply in direct talk', () => {
  it.each(switches)(
    '%s: the brief, then the words as written; the entry points at it; the reply points back, for nobody',
    async (reason, options, make) => {
      const t = await directWorld(options);
      const old = t.session();
      make(t);
      expect(t.w.coordinators.nextInputSwitch(t.id, NAME)).toBe(reason);
      const attempts = t.attempts();
      const text = '  Keep the headings in English.\n';
      const seq = t.sayIn(text);
      expect(rows(t).map((s) => s.endedReason)).toEqual([reason, null]);
      expect(t.session()).not.toBe(old);
      await t.w.started(t.id, { sessionId: t.session() });
      const [first, ...more] = t.w.inputs(t.id, t.session());
      expect(more).toEqual([]);
      expect(t.w.sessions.input(t.session(), first!.inputId)?.origin).toBe('coordinator_brief');
      expect(briefOf(first!.text)).toContain('This is a new session for you.');
      expect(carried(first!.text)).toEqual([text]);
      expect(t.entry(seq)).toMatchObject({ inputSession: t.session(), inputId: first!.inputId });
      await t.reply('Kept.');
      expect(t.turnEnds().at(-1)).toMatchObject({ expects: null, links: [NAME, 'E:' + seq] });
      await t.answer();
      expect(t.attempts()).toBe(attempts);
    },
  );

  it('an @name to a dead session: the same, and the reply wakes the Router as before', async () => {
    const t = await directWorld();
    dies(t);
    const text = `@${NAME} keep the headings`;
    const seq = t.w.say(t.id, text);
    await t.w.started(t.id, { sessionId: t.session() });
    const [first] = t.w.inputs(t.id, t.session());
    expect(carried(first!.text)).toEqual([text]);
    expect(t.entry(seq)).toMatchObject({ inputSession: t.session(), inputId: first!.inputId });
    await t.reply('Kept.');
    expect(t.turnEnds().at(-1)).toMatchObject({ expects: 'reply', links: [NAME, 'E:' + seq] });
  });

  it('words of the user the dead session did not get go to the new one after the brief, as written and once', async () => {
    const t = await directWorld();
    const lost = '  Use the glossary in docs/terms.md.  ';
    const lostSeq = t.sayIn(lost);
    await t.w.settle();
    const input = t.sent(lostSeq);
    dies(t, [input], { [input]: 'failed' });
    const now = t.sayIn('And keep it short.');
    await t.w.started(t.id, { sessionId: t.session() });
    const [first] = t.w.inputs(t.id, t.session());
    expect(carried(first!.text)).toEqual([lost, 'And keep it short.']);
    expect(count(first!.text, lost.trim())).toBe(1);
    for (const seq of [lostSeq, now])
      expect(t.entry(seq)).toMatchObject({ inputSession: t.session(), inputId: first!.inputId });
    await t.reply('Done.');
    expect(t.turnEnds().at(-1)).toMatchObject({ expects: null, links: [NAME, 'E:' + lostSeq, 'E:' + now] });
  });

  it('the user’s words after a brief that is lost too are carried again, as written and once, not the brief', async () => {
    const t = await directWorld();
    dies(t);
    const words = 'Prepare the report.\n' + 'x'.repeat(41_000) + '\nSend it only to the owner.';
    const seq = t.sayIn(words);
    const second = t.session();
    const brief = t.sent(seq);
    dies(t, [brief], { [brief]: 'failed' });
    const now = t.sayIn('Then stop.');
    expect(rows(t).map((s) => s.endedReason)).toEqual(['dead', 'dead', null]);
    expect(t.session()).not.toBe(second);
    await t.w.started(t.id, { sessionId: t.session() });
    const [first] = t.w.inputs(t.id, t.session());
    expect(carried(first!.text)).toEqual([words, 'Then stop.']);
    expect(count(first!.text, 'Send it only to the owner.')).toBe(1);
    expect(briefOf(first!.text)).not.toMatch(new RegExp(`id="E:${seq}"`));
    for (const s of [seq, now])
      expect(t.entry(s)).toMatchObject({ inputSession: t.session(), inputId: first!.inputId });
    expect(t.w.logs.filter((l) => l.message.includes('words after a lost brief'))).toEqual([]);
  });
});
