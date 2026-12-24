import { expect, it } from '@vibench/test-kit';
import replay from './fixtures/round-4-replay.json' with { type: 'json' };
import { crdEntries, crdWorkers, type TaskRow, type WorkerRow } from '../src/schema.ts';
import { insertAssignment, insertTask } from '../src/store.ts';
import { seam, type Seam } from './support/world.ts';
import { ScriptedRouter } from './support/scripted-router.ts';

async function start() {
  const router = new ScriptedRouter();
  const w = await seam({}, router);
  const id = w.create();
  w.say(id, 'Start');
  await w.settle();
  const caller = router.unplayed()[0]!;
  const call = (tool: string, args: unknown) => w.coordinators.callTool(caller, tool, args);
  return { w, id, router, caller, call };
}

it('opens Workers with a name and verbatim message; their board rows show assigned Tasks', async () => {
  const { w, id, call } = await start();
  expect(call('open_worker', { name: 'empty', message: ' \n ' })).toMatchObject({
    ok: false,
    reason: expect.stringMatching(/initial message/),
  });
  expect(call('create_task', { title: 'Build', content: 'Full boundaries' }).ok).toBe(true);
  expect(call('open_worker', { name: 'builder', role: 'execute', task: 'T1', message: '  Go\n ' }).ok).toBe(true);
  expect(call('open_worker', { name: 'checker', role: 'verify', task: 'T1', message: '  Check\n ' }).ok).toBe(true);
  const sessionId = w.coordinators.worker(id, 'checker')!.sessions[0]!.sessionId;
  await w.settle();
  await w.started(id, { sessionId });
  const input = w.inputs(id, sessionId)[0]!.text;
  expect(input).toContain('builder · execute · T1 · /work/app');
  expect(input).toContain('Task T1: Build\nFull boundaries\n\nRouter message:\n  Check\n ');
  expect(input).not.toContain('Charter:');
  expect(call('read_status', {})).toMatchObject({
    text: expect.stringContaining('builder execute · T1 · /work/app · claude'),
  });
  const read = call('read', { id: 'builder' });
  expect(read.ok).toBe(true);
  if (read.ok) expect(read.text).not.toContain('charter:');
});

it.each([
  { label: 'doing with only its implementer', allowed: false },
  { label: 'submitted with only its implementer', status: 'submitted', allowed: false },
  { label: 'with only a verifier left', role: 'verify', allowed: false },
  { label: 'with only a reviewer left', role: 'review', allowed: false },
  { label: 'after assigning a replacement in the same batch', role: 'execute', allowed: true },
  { label: 'after completion', status: 'done', allowed: true },
  { label: 'after dropping the Task', status: 'dropped', allowed: true },
  { label: 'without a Task', noTask: true, allowed: true },
])(
  'archives $label only when the Task keeps its implementer or needs none',
  async ({ status, role, noTask, allowed }) => {
    const { w, id, call } = await start();
    const task = noTask ? undefined : 'T1';
    if (task) expect(call('create_task', { title: 'Build', content: 'Work' }).ok).toBe(true);
    const open = (name: string, role?: string) =>
      expect(call('open_worker', { name, role, task, message: 'Start' }).ok).toBe(true);
    open('builder');
    if (role) open('replacement', role);
    if (status === 'dropped') expect(call('drop_task', { id: task }).ok).toBe(true);
    else if (status)
      expect(
        call('set_task_status', { id: task, status, approval_entry: status === 'done' ? 'E:1' : undefined }).ok,
      ).toBe(true);
    const result = call('archive_worker', { name: 'builder' });
    expect(result.ok).toBe(allowed);
    if (!result.ok) expect(result.reason).toMatch(/T1.*another Worker.*dropped/);
    expect(w.coordinators.worker(id, 'builder')?.status).toBe(allowed ? 'archived' : 'active');
  },
);

function seedTask(w: Seam, id: string, facts: Pick<TaskRow, 'n' | 'status' | 'createdEntry' | 'approvalEntry'>) {
  const at = w.clock.now().toISOString();
  insertTask(w.db, {
    ...facts,
    coordinatorId: id,
    title: 'Replay Task',
    content: 'Fixture',
    parent: null,
    dependsOn: [],
    statusSince: at,
    createdBy: 'router',
    droppedReason: null,
    createdAt: at,
    updatedAt: at,
    checkCount: 0,
    checkAt: null,
    checkMutedUntil: null,
    checkMuteReason: null,
  });
}

function seedTurn(w: Seam, id: string, seq: number, name: string) {
  w.db
    .insert(crdEntries)
    .values({
      coordinatorId: id,
      seq,
      at: w.clock.now().toISOString(),
      kind: 'worker.turn_end',
      from: name,
      to: 'router',
      expects: 'act',
      links: [],
      content: { reply: 'Replay turn' },
      // A reply without paths is marked checked immediately by withReplyCheck.
      filesCheckedAt: w.clock.now().toISOString(),
    })
    .run();
}

it.each(replay.archive)('replays rejected archive at $run E:$seq', async (entry) => {
  const { w, id, call } = await start();
  const at = w.clock.now().toISOString();
  seedTask(w, id, { n: entry.task, status: entry.status as TaskRow['status'], createdEntry: 2, approvalEntry: null });
  for (const row of entry.assignments) {
    expect(row.active).toBe(true);
    expect(call('open_worker', { name: row.name, role: row.role, message: 'Start' }).ok).toBe(true);
    insertAssignment(w.db, { coordinatorId: id, task: row.task, worker: row.name, entry: row.entry, at });
  }
  w.db.insert(crdEntries).values({
    coordinatorId: id, seq: entry.seq - 1, at, kind: 'router.call', from: 'router',
    links: ['T' + entry.task], content: { tool: 'set_task_status', args: { id: 'T' + entry.task, status: entry.status } },
  }).run();
  const result = call('archive_worker', { name: entry.name });
  expect(result).toMatchObject({ ok: false, reason: expect.stringContaining('T' + entry.task) });
  expect(w.thread(id).at(-1)).toMatchObject({ seq: entry.seq, rejected: true, content: { tool: 'archive_worker' } });
  expect(w.coordinators.worker(id, entry.name)?.status).toBe('active');
});

const warnings: Record<string, number[]> = {
  'round-1/pass-1': [2],
  'round-3/pass-1': [4],
  'round-3/pass-2': [3, 4],
};

it.each(replay.approval)('replays approval and later turns from $run through E:$through', async (entry) => {
  const { w, id, router, caller, call } = await start();
  const at = w.clock.now().toISOString();
  for (const row of entry.tasks) seedTask(w, id, { ...row, status: row.status as TaskRow['status'] });
  const workers = new Map(entry.assignments.map((row) => [row.name, row]));
  for (const { name, role, active } of workers.values()) {
    w.db
      .insert(crdWorkers)
      .values({
        coordinatorId: id,
        name,
        role: role as WorkerRow['role'],
        independentCheck: role === 'review' || role === 'verify',
        cwd: '/work/app',
        agent: 'claude',
        canWriteTasks: false,
        status: active ? 'active' : 'archived',
        createdAt: at,
        archivedAt: active ? null : at,
      })
      .run();
  }
  for (const { task, name, entry: seq } of entry.assignments)
    insertAssignment(w.db, { coordinatorId: id, task, worker: name, entry: seq, at });
  for (const turn of entry.turns) seedTurn(w, id, turn.seq, turn.name);
  router.play({ end: { replied: 'Ready' } }, caller);
  await w.settle();
  const batch = router.sent.at(-1)!.text;
  const board = call('read_status', {});
  expect(board.ok).toBe(true);
  if (!board.ok) return;
  for (const task of entry.tasks) {
    const warning = `T${task.n} was approved by E:${task.approvalEntry} before a later implementation turn.`;
    const record = call('read', { id: 'T' + task.n });
    expect(record.ok).toBe(true);
    if (!record.ok) throw new Error(record.reason);
    const parts = [batch, board.text, record.text];
    for (const part of parts) {
      if (warnings[entry.run]!.includes(task.n)) expect(part).toContain(warning);
      else expect(part).not.toContain(warning);
    }
  }
  if (entry.run === 'round-3/pass-1') {
    const block = batch.match(/<entry-[^\n]+id="E:104"[^\n]*\n([\s\S]*?)\n<\/entry-/)?.[1];
    await expect(block).toMatchFileSnapshot('./messages/worker-stale-approval.txt');
  }
});
