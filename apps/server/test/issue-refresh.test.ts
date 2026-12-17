import { expect, it } from '@vibench/test-kit';
import { getIssue, type TestServer } from './support/harness.ts';
import { bench, create, holding } from './support/queue.ts';
import { insertWorktree } from './support/worktrees.ts';

async function revisions(server: TestServer, id: string) {
  const issue = await getIssue(server, id);
  const project = (await server.api.get('/api/projects')).body.projects[0];
  return { issue: issue.revision, project: project.lastActivityAt };
}

it('worktree 只变 checkedAt，推送新观测，Issue 和项目都不往前排', async () => {
  const b = await bench();
  const { id } = (await create(b, { workspace: 'worktree' })).body.issue;
  insertWorktree(b.server, id, b.project.deviceId);
  const refresh = () => b.server.api.post(`/api/issues/${id}/worktree/refresh`);
  const first = (await refresh()).body.issue.run.worktree.observation;
  const before = await revisions(b.server, id);
  b.pushes.length = 0;
  b.server.clock.advance(1000);
  const second = (await refresh()).body.issue.run.worktree.observation;
  expect(second.checkedAt > first.checkedAt).toBe(true);
  expect(b.pushes).toContainEqual(
    expect.objectContaining({
      type: 'issue.updated',
      issue: expect.objectContaining({ id, revision: before.issue }),
    }),
  );
  expect(await revisions(b.server, id)).toEqual(before);
});

it('前一项撤掉，单独刷新队列位置不推进 Issue 和项目时间', async () => {
  const b = await bench();
  // Run just the view refresh synchronously, without the pump's scheduling or admission.
  const pump = b.server.runtime.queuePump;
  pump.close();
  await holding(b);
  const first = (await create(b, { start: true })).body.issue;
  const second = (await create(b, { start: true })).body.issue;
  expect(second.run.queue.position).toBe(2);
  pump['refreshViews']();
  expect((await b.server.api.delete(`/api/issues/${first.id}/queue`)).status).toBe(200);
  const before = await revisions(b.server, second.id);
  b.server.clock.advance(1000);
  b.pushes.length = 0;
  pump['refreshViews']();
  const pushed = b.pushes.find((e) => e.type === 'issue.updated' && e.issue.id === second.id);
  expect(pushed).toMatchObject({ issue: { revision: second.revision, run: { queue: { position: 1 } } } });
  expect(await revisions(b.server, second.id)).toEqual(before);
});
