import { expect, it } from '@vibench/test-kit';
import { agentEnvOf, ApiClient, createProject, startSession, startTestServer } from './support/harness.ts';
import { hostedServer, registerDevice } from './support/passkeys.ts';

const pages = '/api/usage/pages';
const page = '/v1/issues/:issueId';

it('只记模板，拒绝未知页面和多余字段，忽略读取与失败，并发计数不丢', async () => {
  const server = await startTestServer();
  const db = server.runtime.db.$client;
  await server.connectDispatcher();
  const project = await createProject(server, '/example/private-project');
  db.exec('DELETE FROM usage_daily');
  const api = server.api;
  for (const body of [{ page: '/v1/issues/98765' }, { page, title: 'private' }, { page, agentCheck: 'true' }])
    expect((await api.post(pages, body)).status).toBe(400);
  await api.get('/api/projects');
  const path = '/api/projects/' + project.id + '/issues?x=98765';
  expect((await api.post(path, {})).status).toBeGreaterThanOrEqual(400);
  expect(
    (await api.post(path, { title: 'private-title', description: 'private-body', workspace: 'main' })).status,
  ).toBe(201);
  const replies = await Promise.all(Array.from({ length: 12 }, () => api.post(pages, { page })));
  expect(replies.every((r) => r.status === 204)).toBe(true);
  const day = expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/);
  expect(db.prepare('SELECT * FROM usage_daily ORDER BY entry').all()).toEqual([
    { day, entry: 'POST /api/projects/:projectId/issues', source: 'local', count: 1 },
    { day, entry: 'page ' + page, source: 'local', count: 12 },
  ]);
  db.exec('DROP TABLE usage_daily');
  expect((await api.post(pages, { page })).status).toBe(204);
  expect((await api.post(path, { title: 'still works', description: '', workspace: 'main' })).status).toBe(201);
});

it('隧道按登录隔离走查标记，后续页面和写请求沿用', async () => {
  const server = await hostedServer();
  const { device } = await registerDevice(server);
  const other = await registerDevice(server);
  for (const body of [{ page, agentCheck: true }, { page }])
    expect((await device.json('POST', pages, body)).status).toBe(204);
  expect((await other.device.json('POST', pages, { page })).status).toBe(204);
  expect((await device.json('POST', '/api/auth/logout', {})).status).toBe(204);
  expect(
    server.runtime.db.$client
      .prepare(
        "SELECT entry, source, count FROM usage_daily WHERE entry LIKE 'page %' OR entry LIKE '%/logout' ORDER BY entry,source",
      )
      .all(),
  ).toEqual([
    { entry: 'POST /api/auth/logout', source: 'agent_check', count: 1 },
    { entry: 'page ' + page, source: 'agent_check', count: 2 },
    { entry: 'page ' + page, source: 'hosted', count: 1 },
  ]);
});

it('批准客户端和会话命令行的评论分开计数', async () => {
  const server = await startTestServer();
  const { sessionId, project, issue } = await startSession(server);
  const auth = '/api/cli/authorizations';
  const { deviceCode, userCode } = (await server.anonymous().post(auth, { name: 'cli' })).body;
  await server.api.post(auth + '/' + userCode + '/approve', { permission: 'write' });
  const { token } = (await server.anonymous().post(auth + '/token', { deviceCode })).body;
  const cli = new ApiClient(server.url, { Authorization: 'Bearer ' + token, 'X-Vibench-Project': project.id });
  const session = new ApiClient(server.url, {
    'X-Vibench-Session': sessionId,
    Authorization: 'Bearer ' + agentEnvOf(server, sessionId).VIBENCH_SESSION_AUTH,
  });
  for (const api of [cli, session])
    expect((await api.post('/agent/v1/issues/' + issue.number + '/comments', { text: 'private' })).status).toBe(200);
  expect(
    server.runtime.db.$client
      .prepare("SELECT source FROM usage_daily WHERE entry = 'POST /agent/v1/issues/:number/comments' ORDER BY source")
      .all(),
  ).toEqual([{ source: 'client' }, { source: 'session' }]);
});
