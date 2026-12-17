import { startedBy } from './support/engine.ts';
import { eq } from 'drizzle-orm';
import { expect, it } from '@vibench/test-kit';
import { issues, issueActivities } from '../src/db/schema.ts';
import { createIssue, createProject, getIssue, startTestServer } from './support/harness.ts';

it('草稿立即分配项目内序号，删除最大号后不重用，生命周期不变号', async () => {
  const server = await startTestServer();
  const dispatcher = await server.connectDispatcher();
  dispatcher.on('session.stop', c => {
    dispatcher.emit('event.session.ended.stopped', { sessionId: c.payload.sessionId });
    return { kind: 'result', name: c.name, ok: true, payload: {} };
  });
  const project = await createProject(server);
  const other = await createProject(server, '/repo/other');
  const first = await createIssue(server, project.id);
  const second = await createIssue(server, project.id);
  const elsewhere = await createIssue(server, other.id);
  expect([first.number, second.number, elsewhere.number]).toEqual([1, 2, 1]);
  expect(second.run.taskBranch).toBe('vibench/2');
  expect((await server.api.patchCurrentIssue(`/api/issues/${first.id}`, { title: '新标题' })).status).toBe(200);
  const started = await startedBy(server, server.api.post(`/api/issues/${first.id}/start`));
  expect(started.status).toBe(200);
  expect(started.body.startError).toBeNull();
  expect((await server.api.post(`/api/issues/${first.id}/cancel`, { interrupt: true })).status).toBe(200);
  expect((await server.api.post(`/api/issues/${first.id}/reopen`)).status).toBe(200);
  expect((await getIssue(server, first.id)).number).toBe(1);
  const db = server.runtime.db;
  db.delete(issueActivities).where(eq(issueActivities.issueId, second.id)).run();
  db.delete(issues).where(eq(issues.id, second.id)).run();
  expect((await createIssue(server, project.id)).number).toBe(3);
});
