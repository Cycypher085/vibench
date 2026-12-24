import { expect, it } from '@vibench/test-kit';
import { claude, fail } from '@vibench/sessions/testing';
import { changeFacts } from './support/facts.ts';
import { ScriptedRouter } from './support/scripted-router.ts';
import { seam } from './support/world.ts';

const name = 'builder';

async function setup(startError = false, workerFailureCap?: number) {
  const router = new ScriptedRouter();
  const w = await seam({ workerFailureCap }, router);
  const id = w.create();
  w.say(id, 'Start.');
  await w.settle();
  if (startError) w.runner.next('start', fail('cwd_not_found', 'Initial directory missing'));
  expect(w.call(id, 'open_worker', { name, message: 'Build it.' })).toMatchObject({ ok: true });
  await w.settle();
  const worker = () => w.coordinators.worker(id, name)!;
  const sid = () => worker().sessions.at(-1)!.sessionId;
  const message = (task?: string) => w.call(id, 'message_worker', { name, message: 'Continue.', task });
  const start = () => w.started(id, { sessionId: sid() });
  const die = async () => {
    w.device.fail(sid());
    await w.settle();
  };
  const failRecovery = async () => {
    const sessionId = sid();
    const input = w.inputs(id, sessionId).at(-1)!;
    w.device.emitAll(sessionId, [...claude.taken(input.inputId), claude.text('Working.')]);
    await w.settle();
    w.runner.next('start', fail('cwd_not_found', 'Recovery directory missing'));
    w.device.crash();
    w.device.connect(w.sessions);
    await w.settle();
    expect(w.sessions.get(sessionId)).toMatchObject({ dead: true, recoveryFailed: { retryable: false } });
  };
  return { w, id, router, worker, sid, message, start, die, failRecovery };
}

async function failTwice() {
  const t = await setup(true);
  expect(t.worker()).toMatchObject({ failStreak: 1, failing: false, sessions: [{ deathCounted: true }] });
  expect(t.message()).toMatchObject({ ok: true });
  await t.w.settle();
  await t.start();
  await t.die();
  expect(t.worker()).toMatchObject({ failStreak: 2, failing: false });
  expect(t.message()).toMatchObject({ ok: true });
  await t.w.settle();
  await t.start();
  return t;
}

it.each(['delivered', 'held'] as const)(
  'counts three different failures and stops at the cap (%s event)',
  async (when) => {
    const { w, id, router, worker, sid, message, failRecovery } = await failTwice();
    const sessionId = sid();
    expect(w.call(id, 'create_task', { title: 'Follow-up', content: 'Check the result.' })).toMatchObject({ ok: true });
    if (when === 'held') w.hold();
    await failRecovery();
    const starts = w.runner.of('start').length;
    const sends = w.runner.of('send').length;

    expect(w.coordinators.nextInputSwitch(id, name)).toBeNull();
    // The read is the input path's judgment: the death the session shows counts before its event (counted
    // once all the same, below); nothing is written by reading it.
    expect(worker()).toMatchObject({ failStreak: 3, failing: true });
    expect(w.coordinators.workers(id)[0]).toMatchObject({ failStreak: 3, failing: true });
    expect(message('T1')).toMatchObject({ ok: false, reason: expect.stringContaining('Recovery directory missing') });
    expect(message()).toMatchObject({ ok: false, reason: expect.stringContaining('3 consecutive failures') });
    expect(w.thread(id).at(-1)).toMatchObject({ kind: 'router.call', rejected: true, inputId: null });
    expect(w.coordinators.tasks(id)[0]).toMatchObject({ status: 'todo' });
    expect(worker()).toMatchObject({
      failStreak: 3,
      failing: true,
      state: { state: 'error', reason: { kind: 'recovery_failed', returnsOnMessage: false } },
    });
    if (when === 'held') await w.release();
    expect(w.coordinators.workers(id)[0]).toMatchObject({ failStreak: 3, failing: true });
    expect(worker().sessions).toHaveLength(2);
    expect(worker().sessions.at(-1)).toMatchObject({ sessionId, deathCounted: true, endedReason: null });
    expect(w.thread(id).filter((entry) => entry.content.event === 'recovery_failed')).toMatchObject([
      { expects: 'act', content: { failStreak: 3, returnsOnMessage: false } },
    ]);
    router.play();
    await w.settle();
    expect(w.batches(id).at(-1)?.text).toContain('3 consecutive failures');
    expect(w.runner.of('start')).toHaveLength(starts);
    expect(w.runner.of('send')).toHaveLength(sends);
    expect(w.runner.of('stop')).toHaveLength(0);
  },
);

it('counts repeated process exits in the same session and respects a configured cap', async () => {
  const { w, id, start, die, worker, sid, message } = await setup(false, 2);
  const sessionId = sid();
  w.twice = true;
  await start();
  await die();
  expect(worker()).toMatchObject({ failStreak: 1, failing: false });
  expect(message()).toMatchObject({ ok: true });
  await w.settle();
  await start();
  await die();
  expect(worker()).toMatchObject({
    failStreak: 2,
    failing: true,
    sessions: [{ sessionId, deathCounted: false }],
    state: { state: 'error', reason: { kind: 'process_failed', returnsOnMessage: false } },
  });
  expect(w.thread(id).filter((entry) => entry.content.reason === 'failed')).toMatchObject([
    { content: { returnsOnMessage: true } },
    { expects: 'act', content: { failStreak: 2, returnsOnMessage: false } },
  ]);
  expect(message()).toMatchObject({ ok: false, reason: expect.stringContaining('2 consecutive failures') });
  await w.settle();
  expect(w.runner.of('start', sessionId)).toHaveLength(2);
});

it('stops after a startup failure at a cap of one', async () => {
  const { w, id, worker, message } = await setup(true, 1);
  expect(worker()).toMatchObject({
    failStreak: 1,
    failing: true,
    state: { state: 'error', reason: { kind: 'start_failed', returnsOnMessage: false } },
  });
  expect(w.thread(id).find((entry) => entry.content.event === 'start_failed')).toMatchObject({
    expects: 'act',
    content: { failStreak: 1, returnsOnMessage: false },
  });
  expect(message()).toMatchObject({ ok: false });
  expect(worker().sessions).toHaveLength(1);
});

it('refuses at the cap when a process exit shows on the session before its event, and counts it once', async () => {
  const { w, id, worker, sid, message, start, die } = await setup(false, 1);
  const sessionId = sid();
  await start();
  w.hold();
  await die();
  expect(w.sessions.get(sessionId)).toMatchObject({ status: 'ended', endReason: 'failed', dead: false });
  const starts = w.runner.of('start', sessionId).length;
  // Before its event the read already says what the input will do: at the cap.
  expect(worker()).toMatchObject({ failStreak: 1, failing: true });
  expect(message()).toMatchObject({ ok: false, reason: expect.stringContaining('consecutive failure') });
  expect(worker()).toMatchObject({ failStreak: 1, failing: true });
  await w.release();
  expect(worker()).toMatchObject({ failStreak: 1, failing: true });
  expect(w.thread(id).filter((entry) => entry.content.reason === 'failed')).toMatchObject([
    { expects: 'act', content: { failStreak: 1, returnsOnMessage: false } },
  ]);
  expect(w.runner.of('start', sessionId)).toHaveLength(starts);
});

/** The words the input an entry went with had (the session that took it, as the device was sent it). */
function sentWith(w: Awaited<ReturnType<typeof setup>>['w'], id: string, seq: number) {
  const entry = w.thread(id).find((e) => e.seq === seq)!;
  return entry.inputId === null ? undefined : w.sessions.inputText(entry.inputSession!, entry.inputId);
}

/** A message_worker call and the seq of its entry. */
function tell(w: Awaited<ReturnType<typeof setup>>['w'], id: string, message: string) {
  const result = w.call(id, 'message_worker', { name, message });
  const seq = w
    .thread(id)
    .filter((e) => e.kind === 'router.call')
    .at(-1)!.seq;
  return { ...result, seq };
}

/** The device lost the session (the proxy's facts of it), its recovery_failed still to come. */
function loseOnDevice(w: Awaited<ReturnType<typeof setup>>['w'], sessionId: string) {
  const failure = {
    at: w.clock.now().toISOString(),
    reason: 'start_failed' as const,
    retryable: false,
    inputs: [],
    error: { code: 'device_store_lost' },
  };
  changeFacts(w.host.sessions!, (_, sid) => (sid === sessionId ? { dead: true, recoveryFailed: failure } : {}));
  return failure;
}

it('shows beside a Worker what each read says of it by itself, a failure on its way counted once', async () => {
  const { w, id, worker, sid, message, start } = await setup(true);
  expect(message()).toMatchObject({ ok: true });
  await w.settle();
  await start();
  loseOnDevice(w, sid());
  // One failure recorded, one the session shows before its event: one short of the cap.
  expect(worker()).toMatchObject({ failStreak: 2, failing: false });
  const alone = {
    worker: worker(),
    session: w.host.sessions!.get(sid()),
    nextInputSwitch: w.coordinators.nextInputSwitch(id, name),
    lastMessage: w.coordinators.workerMessage(id, name),
  };
  expect(alone).toMatchObject({ session: { dead: true }, nextInputSwitch: 'dead', lastMessage: { text: 'Continue.' } });
  expect(w.coordinators.workerViews(id)).toEqual([alone]);
});

it('does not decide on a death before the Thread has the completed turn before it: refuses, the turn names the refusal', async () => {
  const { w, id, worker, sid, failRecovery } = await failTwice();
  const sessionId = sid();
  w.hold();
  await w.turn(id, { sessionId, reply: 'Done.' });
  expect(w.call(id, 'message_worker', { name, message: 'Continue.' })).toMatchObject({ ok: true });
  await w.settle();
  await failRecovery();
  const starts = w.runner.of('start').length;
  const later = tell(w, id, 'After the record.');
  expect(later).toMatchObject({ ok: false, reason: expect.stringContaining('not reached the Thread yet') });
  expect(w.thread(id).find((e) => e.seq === later.seq)).toMatchObject({ rejected: true, inputId: null });
  expect(worker()).toMatchObject({ failStreak: 2, failing: false });
  expect(worker().sessions).toHaveLength(2);
  expect(w.runner.of('start')).toHaveLength(starts);

  await w.release();
  // The completed turn cleared the count and woke the Router, naming the refused call; the death counted after it.
  expect(worker()).toMatchObject({ failStreak: 1, failing: false });
  expect(worker().sessions).toHaveLength(3);
  expect(worker().sessions.at(-2)).toMatchObject({ sessionId, deathCounted: true, endedReason: 'dead' });
  const reply = w.thread(id).find((e) => e.kind === 'worker.turn_end' && e.content.outcome === 'completed')!;
  expect(reply).toMatchObject({ expects: 'reply', content: { settlingRefused: ['E:' + later.seq] } });
  expect(w.thread(id).find((e) => e.content.event === 'session_switched')).toMatchObject({ expects: 'info' });
  await w.started(id, { sessionId: sid() });
  expect(w.inputs(id, sid()).map((i) => i.text).join('\n')).not.toContain('After the record.');
  expect(w.call(id, 'message_worker', { name, message: 'Next.' })).toMatchObject({ ok: true });
  expect(worker().failStreak).toBe(1);
});

it('refuses the messages to a lost session whose interrupted turn is still on its way: the switch names them, in order', async () => {
  const { w, id, worker, sid, start } = await setup();
  await start();
  const old = sid();
  w.hold();
  const input = w.inputs(id, old)[0]!.inputId;
  w.device.emitAll(old, claude.taken(input));
  await w.settle();
  expect(w.db.transaction((tx) => w.sessions.interrupt(tx, old))).toBe('turn');
  await w.settle();
  w.device.emit(old, claude.result({ inputs: [input], end: 'interrupted' }));
  await w.settle();
  const failure = loseOnDevice(w, old);
  const first = tell(w, id, 'Check the green connector.');
  const second = tell(w, id, 'Then report.');
  expect([first, second]).toMatchObject([{ ok: false }, { ok: false }]);
  expect(w.thread(id).filter((e) => e.rejected).map((e) => e.seq)).toEqual([first.seq, second.seq]);
  expect(worker().sessions).toHaveLength(1);

  await w.release();
  await w.inject(old, 'recovery_failed', failure);
  await w.tick(6000);
  expect(sid()).not.toBe(old);
  await w.started(id, { sessionId: sid() });
  expect(w.inputs(id, sid())).toHaveLength(1);
  expect(w.inputs(id, sid())[0]!.text).not.toContain('green connector');
  expect(w.thread(id).filter((e) => e.content.event === 'session_switched')).toMatchObject([
    { expects: 'act', content: { settlingRefused: ['E:' + first.seq, 'E:' + second.seq] } },
  ]);
  expect(worker().failStreak).toBe(1);
});

it('refuses for now while a failed exit waits behind a turn on its way; the exit record then wakes the Router', async () => {
  const { w, id, router, worker, sid, message, start, die } = await setup();
  await start();
  const sessionId = sid();
  router.play();
  await w.settle();
  w.hold();
  await w.turn(id, { sessionId, reply: 'Done.' });
  await die();
  const starts = w.runner.of('start', sessionId).length;
  expect(message()).toMatchObject({ ok: false, reason: expect.stringContaining('not reached the Thread yet') });
  const batches = w.batches(id).length;
  const refused = w.thread(id).at(-1)!.seq;
  await w.release();
  expect(worker().failStreak).toBe(1);
  // The completed turn before the exit is the first record for the Router: it names the refusal, the exit does not.
  expect(w.thread(id).filter((e) => e.content.settlingRefused)).toMatchObject([
    { kind: 'worker.turn_end', content: { settlingRefused: ['E:' + refused] } },
  ]);
  expect(w.thread(id).filter((e) => e.content.reason === 'failed')).toMatchObject([{ expects: 'act' }]);
  router.play();
  await w.settle();
  expect(w.batches(id)).toHaveLength(batches + 1);
  expect(w.runner.of('start', sessionId)).toHaveLength(starts);
});

it('counts a failed exit and the later loss of that stopped session as two failures before deciding', async () => {
  const { w, id, worker, sid, message, start } = await setup(false, 2);
  await start();
  const old = sid();
  w.hold();
  w.device.fail(old);
  await w.settle();
  expect(w.sessions.get(old)).toMatchObject({ endReason: 'failed', dead: false });
  const failure = loseOnDevice(w, old);
  expect(message()).toMatchObject({ ok: false, reason: expect.stringContaining('2 consecutive failures') });
  await w.release();
  await w.inject(old, 'recovery_failed', failure);
  expect(worker()).toMatchObject({ failStreak: 2, failing: true, sessions: [{ sessionId: old }] });
  expect(w.thread(id).filter((e) => e.rejected)).toHaveLength(1);
});

it('counts a death while the Coordinator is ended: after reopen a turn lost with the device does not hold the Worker', async () => {
  const { w, id, worker, sid, message, start } = await setup();
  await start();
  const sessionId = sid();
  const failure = { at: w.clock.now().toISOString(), reason: 'start_failed' as const, retryable: false, inputs: [] };
  // Its last turn ended on the device, which lost the session before that event came out: only the facts have it.
  changeFacts(w.host.sessions!, (real, sid) =>
    sid === sessionId
      ? { dead: true, turnCount: real.turnCount + 1, recoveryFailed: { ...failure, error: null } }
      : {},
  );
  w.coordinators.end(id);
  await w.inject(sessionId, 'recovery_failed', failure);
  expect(worker()).toMatchObject({ failStreak: 1, sessions: [{ deathCounted: true }] });
  w.coordinators.reopen(id);
  expect(message()).toMatchObject({ ok: true });
  expect(worker().sessions).toHaveLength(2);
});

it('keeps the count through error, interrupt and quota outcomes, and clears it on a completed turn', async () => {
  const { w, id, worker, sid, message, start, die } = await setup();
  const sessionId = sid();
  await start();
  await die();
  expect(message()).toMatchObject({ ok: true });
  await w.settle();
  await start();
  await w.turn(id, { sessionId, end: 'error', errorText: 'Service unavailable.' });
  expect(worker().failStreak).toBe(1);

  expect(message()).toMatchObject({ ok: true });
  await w.settle();
  const next = w.inputs(id, sessionId).at(-1)!.inputId;
  w.device.emitAll(sessionId, claude.taken(next));
  await w.settle();
  expect(w.db.transaction((tx) => w.sessions.interrupt(tx, sessionId))).toBe('turn');
  await w.settle();
  w.device.emit(sessionId, claude.result({ inputs: [next], end: 'interrupted' }));
  await w.settle();
  expect(worker().failStreak).toBe(1);

  expect(message()).toMatchObject({ ok: true });
  await w.settle();
  w.device.emit(sessionId, claude.rateLimit(new Date(w.clock.at + 3_600_000)));
  await w.turn(id, { sessionId, end: 'usage_limit' });
  expect(worker().failStreak).toBe(1);
  await w.tick(3_660_000);
  await start();
  await w.turn(id, { sessionId, reply: 'I cannot finish the work.' });
  expect(
    w
      .thread(id)
      .filter((entry) => entry.kind === 'worker.turn_end')
      .map((entry) => entry.content.outcome),
  ).toEqual(['error', 'interrupted', 'usage_limit', 'completed']);
  expect(worker()).toMatchObject({ failStreak: 0, failing: false });
});

it('ignores lost, halted, stopped, stop-requested failed exits, and retryable recovery failures', async () => {
  const { w, id, worker, sid, start, die } = await setup();
  await start();
  await die();
  const sessionId = sid();
  const at = w.clock.now().toISOString();
  const lastEnd = { stopRequested: false, failed: [], queued: [], handed: [], wasWorking: true };
  for (const reason of ['lost', 'halted', 'stopped', 'failed']) {
    await w.inject(sessionId, 'ended', { at, reason, lastEnd: { ...lastEnd, stopRequested: reason === 'failed' } });
    expect(worker().failStreak).toBe(1);
  }
  await w.inject(sessionId, 'recovery_failed', { at, reason: 'start_failed', retryable: true, inputs: [] });
  expect(worker()).toMatchObject({ failStreak: 1, failing: false });
  w.device.crash();
  await w.tick(30_001);
  expect(w.sessions.blocked(sessionId)).toBeTruthy();
  expect(w.coordinators.workers(id)[0]).toMatchObject({ failStreak: 1, failing: false });
});
