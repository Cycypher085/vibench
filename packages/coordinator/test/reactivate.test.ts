import { claude } from '@vibench/sessions/testing';
import { expect, it } from '@vibench/test-kit';
import { assignedWorkerTasks, staleTaskApprovals, taskWorkers } from '../src/components/tasks.ts';
import { routerBrief } from '../src/composer/brief.ts';
import { testCtx } from './support/worker.ts';
import { tasksOnHand } from '../src/clocks/on-hand.ts';
import { dies, directWorld, NAME, type DirectWorld } from './support/direct.ts';

function archive(t: DirectWorld) {
  expect(t.w.call(t.id, 'archive_worker', { name: NAME }).ok).toBe(true);
}

it('keeps Worker display settings out of the Thread and Router reads, clearing only the pin on archive', async () => {
  const t = await directWorld();
  const { w, id } = t;
  const c = w.coordinators;
  expect(t.worker()).toMatchObject({ pinnedAt: null, color: null, contextSwitch: null });
  const before = t.thread();
  const pinnedAt = w.clock.now().toISOString();
  c.setWorkerDisplay(id, NAME, { pinned: true, color: 'magenta' });
  w.clock.advance(1000);
  c.setWorkerDisplay(id, NAME, { pinned: true });
  expect(t.worker()).toMatchObject({ pinnedAt, color: 'magenta' });
  expect(t.thread()).toEqual(before);
  for (const result of [w.call(id, 'list', { what: 'workers' }), w.call(id, 'read', { id: NAME })]) {
    expect(result.ok).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/magenta|pinnedAt|contextSwitch|color/);
  }
  archive(t);
  expect(t.worker()).toMatchObject({ pinnedAt: null, color: 'magenta' });
  expect(() => c.setWorkerDisplay(id, NAME, { pinned: true })).toThrow(/archived/);
  c.say(id, 'Continue', { to: NAME, reactivate: true });
  expect(t.worker()).toMatchObject({ pinnedAt: null, color: 'magenta' });
});

it('exposes actual advisor thresholds and accepts only palette keys or reset', async () => {
  const { w, id, worker } = await directWorld({
    role: 'advisor',
    switchTokens: 234567,
    advisorCacheSwitchTokens: 4567,
  });
  expect(w.coordinators.workers(id)[0]?.contextSwitch).toEqual({ tokens: 234567, cacheTokens: 4567 });
  for (const color of ['blue', 'teal', 'green', 'violet', 'magenta', null]) {
    w.coordinators.setWorkerDisplay(id, NAME, { color });
    expect(worker().color).toBe(color);
  }
  expect(() => w.coordinators.setWorkerDisplay(id, NAME, { color: 'red' })).toThrow();
});

it('explicitly reactivates the same stopped session and records the change for the next batch', async () => {
  const t = await directWorld({ workerFailureCap: 1 });
  const old = t.session();
  t.w.device.fail(old);
  await t.w.settle();
  expect(t.worker().failStreak).toBe(1);
  archive(t);
  expect(t.w.call(t.id, 'message_worker', { name: NAME, message: 'hi' }).ok).toBe(false);
  await t.answer();
  const attempts = t.attempts();
  const seq = t.w.coordinators.say(t.id, '  Continue.\n', { to: NAME, reactivate: true });
  expect(t.worker()).toMatchObject({ status: 'active', failStreak: 0, sessions: [{ sessionId: old, endedAt: null }] });
  await t.w.settle();
  expect(t.entry(seq - 1)).toMatchObject({
    to: 'router',
    expects: 'info',
    content: { event: 'worker_reactivated', worker: NAME },
  });
  await t.w.started(t.id, { sessionId: old });
  expect(t.lastInput().text).toBe('  Continue.\n');
  expect(t.attempts()).toBe(attempts);
  await t.reply('Continued.');
  expect(t.attempts()).toBe(attempts + 1);
  expect(t.w.batches(t.id).at(-1)!.text).toContain('The user reactivated Worker notes.');
  t.sayIn('Already active', { reactivate: true });
  expect(t.records('worker_reactivated')).toHaveLength(1);
});

it('rolls back a pending reactivation, counts the late turn while archived, clears its old refusal and starts a new talk', async () => {
  const t = await directWorld();
  const old = t.session();
  t.w.hold();
  t.speak('before archive');
  await t.reply('First turn.');
  t.w.device.fail(old);
  await t.w.settle();
  expect(t.w.call(t.id, 'message_worker', { name: NAME, message: 'Too early' }).ok).toBe(false);
  const sessionMark = () =>
    t.w.client.prepare('SELECT settling_refused FROM crd_worker_sessions WHERE session_id = ?').get(old);
  const mark = sessionMark();
  expect(mark).not.toEqual({ settling_refused: '[]' });
  archive(t);
  const length = t.thread().length;
  expect(() => t.sayIn('Again', { reactivate: true })).toThrow(/last turn/);
  expect(t.worker().status).toBe('archived');
  expect(t.thread()).toHaveLength(length);
  expect(sessionMark()).toEqual(mark);
  await t.w.release();
  expect(t.thread()).toHaveLength(length);
  const seq = t.sayIn('Again', { reactivate: true });
  expect(t.entry(seq).expects).toBe('info');
  expect(sessionMark()).toEqual({ settling_refused: '[]' });
  await t.w.started(t.id, { sessionId: old });
  await t.reply('Second turn.');
  expect(t.turnEnds().at(-1)?.content.settlingRefused).toBeUndefined();
});

it('rebuilds each turn with the assignments at its batch across reactivation', async () => {
  const t = await directWorld({ task: true });
  const { w, id } = t;
  expect(w.call(id, 'open_worker', { name: 'other', message: 'Help.', task: 'T1' }).ok).toBe(true);
  archive(t);
  w.coordinators.say(id, 'Back?', { to: NAME, reactivate: true });
  await w.settle();
  await w.started(id, { sessionId: t.session() });
  await t.reply('Back again.');
  await t.answer();
  const brief = routerBrief(testCtx(w), w.db, w.coordinator(id));
  for (const [reply, assigned] of [
    ['Read it.', 'T1 doing'],
    ['Back again.', 'none'],
  ] as const) {
    const batch = w.batches(id).find((b) => b.text.includes(reply))!;
    const turn = (text: string) => text.split(reply + '\nOutcome:')[1]?.match(/^[^]*?Assigned Tasks: [^\n]+/)?.[0];
    expect(turn(batch.text)).toContain('Assigned Tasks: ' + assigned);
    expect(brief).toContain(reply);
    expect(brief).not.toContain('Assigned Tasks:');
  }
  expect(w.call(id, 'message_worker', { name: NAME, task: 'T1', message: 'Resume.' }).ok).toBe(true);
  await w.settle();
  expect(t.lastInput().text).toContain('T1: Translate');
  expect(tasksOnHand(w.db, id, NAME)).toEqual(['T1']);
});

it('switches a dead session, retains historical assignments and approval evidence, and starts current assignments anew', async () => {
  const t = await directWorld({ task: true, idleRemindMs: 60_000, stallSilentMs: 60_000 });
  const { w, id } = t;
  expect(w.call(id, 'open_worker', { name: 'second', task: 'T1', message: 'Help.' }).ok).toBe(true);
  expect(w.call(id, 'create_task', { title: 'Old evidence', content: 'Investigate.' }).ok).toBe(true);
  expect(w.call(id, 'message_worker', { name: NAME, task: 'T2', message: 'Check.' }).ok).toBe(true);
  expect(w.call(id, 'set_task_status', { id: 'T2', status: 'done', approval_entry: 'E:1' }).ok).toBe(true);
  await t.reply('Checked.');
  await t.answer();
  const historicalBatch = w.batches(id).at(-1)!.n;
  archive(t);
  const old = dies(t).sessionId;
  const seq = w.coordinators.say(id, '  Back.\n', { to: NAME, reactivate: true });
  expect(t.session()).not.toBe(old);
  await w.started(id, { sessionId: t.session() });
  expect(t.lastInput().text).toContain('This is a new session for you.');
  expect(t.lastInput().text).not.toContain('title: Old evidence');
  expect(t.lastInput().text.endsWith('  Back.\n')).toBe(true);
  expect(t.entry(seq).inputId).toBe(t.lastInput().inputId);
  w.device.emitAll(t.session(), claude.taken(t.lastInput().inputId));
  await w.settle();
  await w.tick(60_001);
  expect(t.records('worker_stalled').find((e) => e.content.worker === NAME)?.content.tasks).toEqual([]);
  await t.reply('Back.');
  await w.tick(60_001);
  expect(t.records('worker_idle').find((e) => e.content.worker === NAME)?.content.tasks).toEqual([]);
  expect(taskWorkers(w.db, id, 1)).toEqual(['second']);
  expect(assignedWorkerTasks(w.db, id, NAME)).toEqual([]);
  expect(tasksOnHand(w.db, id, NAME)).toEqual([]);
  expect(assignedWorkerTasks(w.db, id, NAME, historicalBatch).map((task) => task.n)).toEqual([1, 2]);
  expect(staleTaskApprovals(w.db, id).get(2)).toBe(1);
  expect(w.call(id, 'archive_worker', { name: 'second' }).ok).toBe(false);
  expect(w.call(id, 'message_worker', { name: NAME, task: 'T1', message: 'New assignment.' }).ok).toBe(true);
  expect(tasksOnHand(w.db, id, NAME)).toEqual(['T1']);
  expect(w.call(id, 'archive_worker', { name: 'second' }).ok).toBe(true);
  expect(w.call(id, 'archive_worker', { name: NAME }).ok).toBe(false);
});
