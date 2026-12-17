import { expect, it } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import type { Hello } from '@vibench/protocol';
import { loadFixture } from './support/fixtures.ts';
import { sessions } from '../src/db/schema.ts';
import { createIssue, createProject, startSession, startTestServer } from './support/harness.ts';
import { emitPlan, planVersionPath } from './support/plans.ts';

const other = { deviceId: 'dsp_sub' };
const manual = { goal: '检查', templateId: 'blank', prompt: '检查', agent: 'claude', model: 'claude-opus-5-5' };

it('创建并启动、改草稿和直接启动都明确拒绝别的设备', async () => {
  const server = await startTestServer();
  const dispatcher = await server.connectDispatcher();
  const project = await createProject(server);
  const created = await server.api.post(`/api/projects/${project.id}/issues`, {
    title: '检查',
    description: '检查',
    workspace: 'main',
    start: true,
    ...other,
  });
  const issue = await createIssue(server, project.id);
  const path = `/api/issues/${issue.id}`;
  for (const result of [
    created,
    await server.api.patchCurrentIssue(path, other),
    await server.api.post(path + '/start', other),
  ]) {
    expect(result.status).toBe(400);
    expect(result.body.error.message).toContain('主设备');
  }
  expect(dispatcher.commandsNamed('session.start')).toHaveLength(0);
});

it('执行 plan 时拒绝切换设备', async () => {
  const server = await startTestServer();
  const { dispatcher, issue, sessionId } = await startSession(server, { planMode: true });
  emitPlan(dispatcher, sessionId);
  await dispatcher.waitForAck(sessionId, 2);
  const path = await planVersionPath(server, issue.id);
  const result = await server.api.post(path + '/execute', other);
  expect(result.status).toBe(409);
  expect(result.body.error.message).toContain('主设备');
  expect(dispatcher.commandsNamed('session.stop')).toHaveLength(0);
});

it('新建会话拒绝指定别的设备，旧会话可读但不能继续执行', async () => {
  const server = await startTestServer();
  const { issue, sessionId } = await startSession(server);
  const path = `/api/issues/${issue.id}`;
  const rejected = await server.api.post(path + '/sessions', { ...manual, ...other });
  expect(rejected.status).toBe(400);
  expect(rejected.body.error.message).toContain('主设备');
  const hello = loadFixture<Hello>('hello');
  await server.connectDispatcher({ hello: { dispatcher: { ...hello.dispatcher, id: other.deviceId } } });
  server.runtime.db.update(sessions).set(other).where(eq(sessions.id, sessionId)).run();
  expect((await server.api.get(path)).body.issue.run.session.deviceId).toBe(other.deviceId);
  const resume = await server.api.post(`/api/sessions/${sessionId}/resume`, {});
  expect(resume.status).toBe(409);
  expect(resume.body.error.code).toBe('issue_device_locked');
  const result = await server.api.post(path + '/sessions', manual);
  expect(result.status).toBe(409);
  expect(result.body.error.message).toContain('主设备');
});
