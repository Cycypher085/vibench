import { it, expect } from '@vibench/test-kit';
import { seam } from './support/world.ts';
import { currentSession } from '../src/workers/sessions.ts';
it('the plan Worker creates three tasks and the router assigns, receives and archives across two restarts', async () => {
  const w = await seam();
  const id = w.create();
  w.say(id, 'build it');
  await w.settle();
  await w.started(id);
  const call = (tool: string, args: unknown, session?: string) =>
    expect(w.call(id, tool, args, session)).toMatchObject({ ok: true });
  call('open_worker', { name: 'guide', role: 'plan', message: 'make tasks' });
  const guide = currentSession(w.db, id, 'guide')!.sessionId;
  await w.started(id, { sessionId: guide });
  await w.turn(id);
  for (const title of ['one', 'two', 'three']) call('create_task', { title, content: title }, guide);
  await w.turn(id, { sessionId: guide, reply: 'plan ready' });
  w.restart();
  await w.settle();
  for (const [name, task] of [
    ['maker', 'T1'],
    ['peer', undefined],
  ])
    call('open_worker', { name, task, message: 'go' });
  const maker = currentSession(w.db, id, 'maker')!.sessionId;
  await w.started(id, { sessionId: maker });
  await w.turn(id);
  await w.turn(id, { sessionId: maker, reply: 'built' });
  w.restart();
  await w.settle();
  call('set_task_status', { id: 'T1', status: 'submitted' });
  call('open_flag', { title: 'Review', impact: 'needs review', blocking: true, links: ['T1'] });
  call('message_worker', { name: 'peer', task: 'T1', message: 'Take over pending review' });
  call('archive_worker', { name: 'maker' });
  call('write_status', { goal: 'build', summary: 'built', next: 'review', title: 'Build' });
  call('record_decision', { chose: 'review', why: 'user asked' });
  await w.turn(id);
  expect(w.coordinators.tasks(id).map((t) => t.status)).toEqual(['submitted', 'todo', 'todo']);
  expect(w.coordinators.status(id)).toMatchObject({ goal: 'build', summary: 'built', next: 'review', title: 'Build' });
  expect(w.coordinators.decisions(id)).toMatchObject([{ chose: 'review', why: 'user asked' }]);
  expect(w.coordinators.worker(id, 'maker')).toMatchObject({ status: 'archived' });
  expect(
    w.coordinators
      .workers(id)
      .map((w) => w.name)
      .sort(),
  ).toEqual(['guide', 'peer']);
  expect(w.coordinators.flags(id)[0]?.blocking).toBe(true);
  expect(
    w
      .thread(id)
      .filter((e) => e.kind === 'worker.turn_end')
      .map((e) => e.content.reply),
  ).toEqual(['plan ready', 'built']);
  expect(
    w
      .thread(id)
      .filter((e) => e.kind === 'worker.call')
      .map((e) => e.links),
  ).toEqual([
    ['guide', 'T1'],
    ['guide', 'T2'],
    ['guide', 'T3'],
  ]);
});
