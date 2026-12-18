import { expect, it } from '@vibench/test-kit';
import { insertAssignment, updateTask, insertWorkerSession, recordWorkerInput, insertEntry } from '../src/store.ts';
import { seam } from './support/world.ts';
import { ScriptedRouter } from './support/scripted-router.ts';
import { fc, runs } from './support/property.ts';

async function setup() {
  const router = new ScriptedRouter();
  const w = await seam({}, router);
  const id = w.create();
  w.say(id, 'private');
  await w.settle();
  const call = (tool: string, args: unknown) => {
    w.clock.advance(10);
    const result = w.coordinators.callTool(router.unplayed()[0]!, tool, args);
    expect(result.ok).toBe(true);
    return w.thread(id).at(-1)!;
  };
  return { w, id, call, report: () => w.coordinators.workReport(id)! };
}

it('closes unfinished work on archive and starts a fresh interval on reactivation, ignoring cancelled words', async () => {
  const { w, id, call, report } = await setup();
  const name = 'helper';
  w.coordinators.cancelMessage(id, w.coordinators.say(id, 'cancelled'));
  const start = call('open_worker', { name, message: 'private' });
  const end = call('archive_worker', { name });
  await w.settle();
  w.clock.advance(10);
  w.coordinators.say(id, 'private', { to: name, reactivate: true });
  const data = report();
  const first = { from: start.at, to: end.at };
  const second = { from: data.you[1]!.at, to: null };
  expect(data.you).toHaveLength(2);
  expect(data.workers[0]).toMatchObject({
    open: [first, second],
    spans: [
      { ...first, tasks: [] },
      { ...second, tasks: [] },
    ],
  });
  expect(JSON.stringify(data)).not.toContain('private');
});

it('keeps simultaneous assignments together, later assignments timed separately and cascaded drops', async () => {
  const { w, id, call, report } = await setup();
  for (const title of ['a', 'b', 'c', 'd'])
    call('create_task', { title, content: 'private', parent: title === 'a' ? undefined : 'T1' });
  const name = 'helper';
  const start = call('open_worker', { name, message: 'go', task: 'T1' });
  // Legacy multi-assignment, no longer accepted by the single-task tool.
  insertAssignment(w.db, { coordinatorId: id, worker: name, entry: start.seq, task: 2, at: start.at });
  updateTask(w.db, id, 2, { status: 'doing', statusSince: start.at });
  const later = ['T3', 'T4'].map((task) => call('message_worker', { name, message: 'go', task }).at);
  call('set_task_status', { id: 'T1', note: 'private' });
  call('drop_task', { id: 'T1' });
  const end = call('archive_worker', { name });
  const data = report();
  expect(data.workers[0]!.spans).toEqual([{ from: start.at, to: end.at, tasks: [1, 2] }]);
  expect(data.tasks.map((t) => t.assigned[0]!.at)).toEqual([start.at, start.at, ...later]);
  for (const task of data.tasks) expect(task.moves.map((m) => m.status)).toEqual(['todo', 'doing', 'dropped']);
});

it('preserves the input which triggered replacement of a dead session', async () => {
  const { w, id, call, report } = await setup();
  const name = 'helper';
  const first = call('open_worker', { name, message: 'go' });
  const retry = call('message_worker', { name, message: 'retry' });
  const at = retry.at;
  insertWorkerSession(w.db, { coordinatorId: id, name, n: 2, sessionId: 'replacement', startedAt: at, endedAt: null });
  recordWorkerInput(w.db, id, retry.seq, 'replacement', 'next');
  insertEntry(w.db, id, {
    at,
    kind: 'system.event',
    from: 'system',
    to: 'router',
    expects: 'info',
    links: [name],
    content: { event: 'session_switched', who: name, reason: 'dead', from: 1, to: 2 },
    byBatch: null,
    byAttempt: null,
    sessionId: null,
    turn: null,
    source: null,
  });
  expect(report().workers[0]!.spans).toEqual([
    { from: first.at, to: at, tasks: [] },
    { from: at, to: null, tasks: [] },
  ]);
});

it('replays legal Task histories up to the stored status', async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(fc.integer({ min: 0, max: 4 }), { minLength: 1, maxLength: 8 }), async (steps) => {
      const { w, id, call, report } = await setup();
      for (const [i, step] of steps.entries()) {
        const task = 'T' + (i + 1);
        call('create_task', { title: task, content: 'details' });
        if (step > 0) call('open_worker', { name: 'helper' + i, task, message: 'go' });
        if (step >= 2) call('set_task_status', { id: task, status: 'submitted' });
        if (step === 3) call('drop_task', { id: task });
        if (step === 4) call('set_task_status', { id: task, note: 'note' });
      }
      expect(report().tasks.map((t) => t.moves.at(-1)!.status)).toEqual(w.coordinators.tasks(id).map((t) => t.status));
    }),
    { numRuns: runs(20) },
  );
});
