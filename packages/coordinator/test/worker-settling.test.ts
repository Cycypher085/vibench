import { expect, it } from '@vibench/test-kit';
import { claude } from '@vibench/sessions/testing';
import { ScriptedRouter } from './support/scripted-router.ts';
import { seam } from './support/world.ts';

// KI-158: a message to a Worker whose death or failed exit shows on its session before the turn on its
// way to the Thread is refused (worker_settling), never taken; the refusal is kept on the session, and the
// first record of it that asks the Router to act or reply (or the switch its death makes) names the
// refused calls, once.

const name = 'builder';

async function workerWorld(cap = 3) {
  const router = new ScriptedRouter();
  const w = await seam({ workerFailureCap: cap }, router);
  const id = w.create();
  w.say(id, 'Start');
  await w.settle();
  const call = (message: string, task?: string) => w.call(id, 'message_worker', { name, message, task });
  const worker = () => w.coordinators.worker(id, name)!;
  expect(w.call(id, 'open_worker', { name, message: 'Study it.' }).ok).toBe(true);
  await w.settle();
  const old = worker().sessions[0]!.sessionId;
  await w.started(id, { sessionId: old });
  /** The first turn ends interrupted, its event held: the session shows it, the Thread does not. */
  const holdInterrupted = async () => {
    w.hold();
    const first = w.inputs(id, old)[0]!.inputId;
    w.device.emitAll(old, claude.taken(first));
    await w.settle();
    expect(w.db.transaction((tx) => w.sessions.interrupt(tx, old))).toBe('turn');
    await w.settle();
    w.device.emit(old, claude.result({ inputs: [first], end: 'interrupted' }));
    await w.settle();
  };
  /** The device lost the session (the proxy's facts of it), its recovery_failed still to come. */
  const lose = (inputs: string[] = []) => {
    const api = w.host.sessions!;
    const { get, input } = api;
    const failure = {
      at: w.clock.now().toISOString(),
      reason: 'start_failed' as const,
      retryable: false,
      inputs,
      error: { code: 'device_store_lost' },
    };
    api.get = (sid, tx) => {
      const s = get(sid, tx);
      return sid === old && s ? { ...s, dead: true, status: 'ended', recoveryFailed: failure } : s;
    };
    api.input = (sid, key, tx) => {
      const row = input(sid, key, tx);
      return sid === old && inputs.includes(key) && row ? { ...row, delivery: 'failed' } : row;
    };
    return failure;
  };
  /** The exit event the device had not sent when it lost its store. */
  const dropExitEvent = () => {
    const removed = w.client
      .prepare("DELETE FROM as_outbox WHERE session_id=? AND kind='ended' AND state='ready'")
      .run(old);
    expect(Number(removed.changes)).toBe(1);
  };
  const latestCall = () =>
    w
      .thread(id)
      .filter((e) => e.content.tool === 'message_worker')
      .at(-1)!;
  /** The records for the Router that name refused calls, and what they name. */
  const wakes = () =>
    w
      .thread(id)
      .filter((e) => Array.isArray(e.content.settlingRefused))
      .map((e) => ({ kind: e.kind, event: e.content.event, expects: e.expects, refused: e.content.settlingRefused }));
  return { w, id, old, router, call, worker, holdInterrupted, lose, dropExitEvent, latestCall, wakes };
}

const SETTLING = { ok: false, reason: expect.stringContaining('Wait for that record') };

it('F1: a correction to a dead session is refused, not put before nor after the old words; the switch names it', async () => {
  const { w, id, old, call, holdInterrupted, lose, latestCall, wakes } = await workerWorld();
  await holdInterrupted();
  w.device.disconnect();
  expect(call('Use the red connector.').ok).toBe(true);
  const earlier = latestCall();
  const failure = lose([earlier.inputId!]);
  expect(call('Correction: use the green connector.')).toMatchObject(SETTLING);
  const later = latestCall();
  expect(later).toMatchObject({ rejected: true, inputId: null });
  await w.release();
  await w.inject(old, 'recovery_failed', failure);
  const relinked = w.thread(id).find((e) => e.seq === earlier.seq)!;
  expect(relinked.inputSession).not.toBe(old);
  const words = w.sessions
    .inputText(relinked.inputSession!, relinked.inputId!)!
    .split('## Messages for you not handled yet, oldest first\n\n')
    .at(-1);
  expect(words).toBe('Use the red connector.');
  expect(wakes()).toEqual([
    { kind: 'system.event', event: 'session_switched', expects: 'act', refused: ['E:' + later.seq] },
  ]);
  // Sent again now, it follows the old words into the new session.
  expect(call('Correction: use the green connector.').ok).toBe(true);
  expect(latestCall().inputSession).toBe(relinked.inputSession);
});

it('F2: at the cap a message to a dead session is refused, its Task untouched; the cap record names it', async () => {
  const { w, id, old, call, worker, holdInterrupted, lose, latestCall, wakes } = await workerWorld(1);
  expect(w.call(id, 'create_task', { title: 'Connector', content: 'Verify it' }).ok).toBe(true);
  await holdInterrupted();
  const failure = lose();
  expect(call('Inspect the connector.', 'T1')).toMatchObject(SETTLING);
  const entry = latestCall();
  expect(w.coordinators.tasks(id)[0]!.status).toBe('todo');
  await w.release();
  await w.inject(old, 'recovery_failed', failure);
  expect(worker()).toMatchObject({ failing: true, sessions: [{ sessionId: old }] });
  expect(w.coordinators.tasks(id)[0]!.status).toBe('todo');
  expect(wakes()).toEqual([
    { kind: 'system.event', event: 'recovery_failed', expects: 'act', refused: ['E:' + entry.seq] },
  ]);
});

it('F3: counts the failed exit kept in the replica when the device lost its exit event', async () => {
  const { w, old, worker, lose, dropExitEvent } = await workerWorld(2);
  w.hold();
  w.device.fail(old);
  await w.settle();
  expect(w.sessions.get(old)).toMatchObject({ status: 'ended', endReason: 'failed', dead: false });
  dropExitEvent();
  const failure = lose();
  await w.release();
  await w.inject(old, 'recovery_failed', failure);
  expect({ streak: worker().failStreak, sessions: worker().sessions.length }).toEqual({ streak: 2, sessions: 1 });
});

it('reports the failure cap on the death, not also on the earlier exit the input counted with it', async () => {
  const { w, id, old, worker, lose, call } = await workerWorld(2);
  w.hold();
  w.device.fail(old);
  await w.settle();
  const failure = lose();
  expect(call('Continue').ok).toBe(false);
  await w.release();
  await w.inject(old, 'recovery_failed', failure);
  expect(worker().failStreak).toBe(2);
  const capEvents = w
    .thread(id)
    .filter((e) => e.kind === 'system.event' && e.content.failStreak === 2)
    .map((e) => e.content.event);
  expect(capEvents).toEqual(['recovery_failed']);
});

it('F4: a settling refusal is answered by the switch even when the device lost the exit event', async () => {
  const { w, id, old, router, call, holdInterrupted, lose, dropExitEvent, worker, latestCall, wakes } =
    await workerWorld();
  await holdInterrupted();
  w.device.fail(old);
  await w.settle();
  expect(call('Check the connector')).toMatchObject(SETTLING);
  const refused = latestCall();
  dropExitEvent();
  const failure = lose();
  await w.release();
  await w.inject(old, 'recovery_failed', failure);
  expect(worker()).toMatchObject({ failStreak: 2, sessions: [{}, {}] });
  expect(wakes()).toEqual([
    { kind: 'system.event', event: 'session_switched', expects: 'act', refused: ['E:' + refused.seq] },
  ]);
  const batches = w.batches(id).length;
  router.play();
  await w.settle();
  expect(w.batches(id)).toHaveLength(batches + 1);
  expect(w.batches(id).at(-1)!.text).toContain('Not sent: E:' + refused.seq);
});

it('names every refused call once, on the first record for the Router, through a restart', async () => {
  const { w, id, old, call, worker, latestCall, wakes } = await workerWorld();
  w.hold();
  await w.turn(id, { sessionId: old, reply: 'Done.' });
  w.device.fail(old);
  await w.settle();
  expect(call('First')).toMatchObject(SETTLING);
  const first = latestCall();
  expect(call('Second')).toMatchObject(SETTLING);
  const second = latestCall();
  w.restart();
  await w.settle();
  // The completed turn wakes the Router with both; the exit record after it does not name them again.
  expect(wakes()).toEqual([
    { kind: 'worker.turn_end', event: undefined, expects: 'reply', refused: ['E:' + first.seq, 'E:' + second.seq] },
  ]);
  expect(w.thread(id).filter((e) => e.content.reason === 'failed')).toMatchObject([{ expects: 'act' }]);
  expect(worker().failStreak).toBe(1);
});

it('keeps every refusal until a record names it: resending one Task does not drop the other (B1)', async () => {
  const { w, id, old, call, holdInterrupted, latestCall, wakes } = await workerWorld();
  for (const title of ['Inspect cable', 'Verify backup'])
    expect(w.call(id, 'create_task', { title, content: title }).ok).toBe(true);
  await holdInterrupted();
  w.device.fail(old);
  await w.settle();
  expect(call('Inspect cable', 'T1')).toMatchObject(SETTLING);
  const first = latestCall().seq;
  expect(call('Verify backup', 'T2')).toMatchObject(SETTLING);
  const second = latestCall().seq;
  // The interrupted turn comes (for the Router's information only); the exit record is held back.
  const exit = w.client
    .prepare("UPDATE as_outbox SET state='waiting' WHERE session_id=? AND kind='ended' AND state='ready'")
    .run(old);
  expect(Number(exit.changes)).toBe(1);
  await w.release();
  expect(wakes()).toEqual([]);
  // Settled now: the Router sends T1 again; that says nothing of T2.
  expect(call('Inspect cable', 'T1').ok).toBe(true);
  expect(latestCall()).toMatchObject({ rejected: false, inputSession: old });
  w.client
    .prepare("UPDATE as_outbox SET state='ready' WHERE session_id=? AND kind='ended' AND state='waiting'")
    .run(old);
  w.sessions.tick();
  await w.settle();
  expect(w.coordinators.tasks(id).map((t) => t.status)).toEqual(['doing', 'todo']);
  // Both named, the one sent again too (no way to tell which call a later message stands for).
  expect(wakes()).toEqual([
    { kind: 'system.event', event: 'ended', expects: 'act', refused: ['E:' + first, 'E:' + second] },
  ]);
});

it('a switch the input makes names the refusals of the session it leaves', async () => {
  const { w, id, old, call, holdInterrupted, lose, latestCall, wakes } = await workerWorld();
  await holdInterrupted();
  const failure = lose();
  expect(call('Too early')).toMatchObject(SETTLING);
  const refused = latestCall().seq;
  await w.release();
  expect(wakes()).toEqual([]);
  // The turn is in, the death not yet: the next message counts it and switches; the old session's later
  // records do not come to the Router, so the switch names what it owed.
  expect(call('Something else').ok).toBe(true);
  expect(latestCall().inputSession).not.toBe(old);
  await w.inject(old, 'recovery_failed', failure);
  expect(wakes()).toEqual([
    { kind: 'system.event', event: 'session_switched', expects: 'act', refused: ['E:' + refused] },
  ]);
});

it('names nothing after the Worker is archived', async () => {
  const { w, id, old, call, holdInterrupted, wakes } = await workerWorld();
  await holdInterrupted();
  w.device.fail(old);
  await w.settle();
  expect(call('Too early')).toMatchObject(SETTLING);
  expect(w.call(id, 'archive_worker', { name }).ok).toBe(true);
  await w.release();
  expect(wakes()).toEqual([]);
});
