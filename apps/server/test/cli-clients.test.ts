import type { AddressInfo } from 'node:net';
import { emitPlan } from './support/plans.ts';
import { expect, it } from '@vibench/test-kit';
import type { AttachmentUpload } from '@vibench/http';
import { ApiClient, agentEnvOf, createIssue, createProject, startSession, startTestServer, type TestServer } from './support/harness.ts';
import { count, hostedServer, ORIGIN, registerDevice } from './support/passkeys.ts';
import { waitFor } from './support/wait.ts';
import { TunnelClient } from './support/tunnel-client.ts';

const AUTH = '/api/cli/authorizations';
const CLIENTS = '/api/cli/clients';
const ME = '/api/cli/whoami';
const MINUTE = 60_000;

async function request(server: TestServer, name = '终端') {
  const response = await server.anonymous().post(AUTH, { name });
  expect(response.status).toBe(201);
  return response.body;
}

it('最高权限命令行客户端和做事会话均不能加入中转', async () => {
  const server = await startTestServer();
  const { sessionId } = await startSession(server);
  const session = new ApiClient(server.url, {
    'X-Vibench-Session': sessionId, Authorization: 'Bearer ' + agentEnvOf(server, sessionId).VIBENCH_SESSION_AUTH,
  });
  for (const api of [session, await approved(server, 'start')]) {
    const result = await api.post('/api/relay/join', { code: 'ri_' + 'x'.repeat(43) });
    expect(result.status).toBe(403);
    expect(result.body.error.code).toBe('relay_join_forbidden');
  }
});

it('Deck 全部读写只允许 Web 登录，命令行最高权限和做事会话都不能访问', async () => {
  const server = await startTestServer();
  const { sessionId } = await startSession(server);
  const session = new ApiClient(server.url, {
    'X-Vibench-Session': sessionId,
    Authorization: 'Bearer ' + agentEnvOf(server, sessionId).VIBENCH_SESSION_AUTH,
  });
  for (const [api, status] of [[server.anonymous(), 401], [session, 403], [await approved(server, 'start'), 403]] as const) {
    for (const path of ['projects', 'issues', 'issues/id', 'coordinators', 'stats', 'attention', 'issue-events'])
      expect((await api.get('/api/deck/' + path)).status).toBe(status);
    for (const path of ['issues', 'start']) expect((await api.post('/api/deck/' + path, {})).status).toBe(status);
    expect((await api.patch('/api/deck/issues/id', {})).status).toBe(status);
    for (const path of ['state', 'planned']) expect((await api.put('/api/deck/issues/id/' + path, {})).status).toBe(status);
  }
});

async function approved(server: TestServer, permission = 'read') {
  const { deviceCode, userCode } = await request(server);
  const approval = await server.api.post(`${AUTH}/${userCode}/approve`, { permission });
  expect(approval.status).toBe(200);
  const poll = await server.anonymous().post(AUTH + '/token', { deviceCode });
  expect(poll.body.status).toBe('approved');
  return new ApiClient(server.url, { Authorization: 'Bearer ' + poll.body.token });
}

it('申请与批准页显示同一验证码；并发轮询只发一次令牌，清空两种申请码，重开批准页仍能看到结果', async () => {
  const server = await startTestServer({ webOrigin: ORIGIN });
  server.clock.freeze();
  const req = await request(server, ' agent ');
  expect(req.userCode).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  expect(req).toMatchObject({ hostedUrl: ORIGIN + '/account/cli/authorize?code=' + req.userCode, localUrl: null,
    expiresAt: new Date(server.clock.now().getTime() + 20 * MINUTE).toISOString(), intervalSeconds: 3 });
  const path = AUTH + '/' + req.userCode;
  expect((await server.api.get(path)).body).toEqual({ name: ' agent ', userCode: req.userCode,
    requestedAt: server.clock.now().toISOString(), status: 'pending' });
  const poll = () => server.anonymous().post(AUTH + '/token', { deviceCode: req.deviceCode });
  expect((await poll()).body).toEqual({ status: 'pending' });
  expect((await server.api.post(path + '/approve', { permission: 'write' })).body.status).toBe('approved');
  expect((await server.api.post(path + '/deny')).status).toBe(409);
  const results = await Promise.all([poll(), poll()]);
  expect(results.map(r => r.body.status).sort()).toEqual(['approved', 'expired']);
  const success = results.find(r => r.body.status === 'approved')!.body;
  expect(success.client).toMatchObject({ name: ' agent ', permission: 'write', lastUsedAt: null });
  const row = server.runtime.db.$client.prepare('SELECT * FROM cli_clients').get()!;
  expect(row).toMatchObject({ userCode: null, deviceCodeHash: null });
  expect(row.tokenHash).not.toEqual(success.token);
  expect((await server.api.get(path)).body.status).toBe('approved');
});

it('最多五条待批准；拒绝释放名额，超时清理待批准、拒绝、批准后未领取的申请', async () => {
  const server = await startTestServer();
  const requests = [];
  for (let i = 0; i < 5; i++) requests.push(await request(server));
  expect((await server.anonymous().post(AUTH, { name: 'six' })).status).toBe(429);
  const first = requests[0];
  expect((await server.api.post(AUTH + '/' + first.userCode + '/deny')).body.status).toBe('denied');
  expect((await server.api.post(AUTH + '/token', { deviceCode: first.deviceCode })).body.status).toBe('denied');
  const last = await request(server);
  await server.api.post(AUTH + '/' + last.userCode + '/approve', { permission: 'start' });
  server.clock.advance(19 * MINUTE);
  expect((await server.api.get(AUTH + '/' + requests[1].userCode)).body.status).toBe('pending');
  server.clock.advance(MINUTE);
  expect((await server.api.post(AUTH + '/' + requests[1].userCode + '/approve', { permission: 'read' })).status).toBe(410);
  expect((await server.api.post(AUTH + '/token', { deviceCode: last.deviceCode })).body).toEqual({ status: 'expired' });
  expect(count(server, 'cli_clients')).toBe(0);
});

it.each(['read', 'write', 'start'])('%s 只放行指定读接口和退出自己的登录；账号改名、改权限和撤销即时生效', async permission => {
  const server = await startTestServer();
  const cli = await approved(server, permission);
  for (const path of ['/api/projects', '/api/workbench', '/api/issue-choices', ME]) {
    expect((await cli.get(path)).status, path).toBe(200);
  }
  const me = (await cli.get(ME)).body;
  const path = CLIENTS + '/' + me.id;
  expect((await server.api.get(CLIENTS)).body.clients).toEqual([me]);
  for (const response of [await cli.post('/api/projects', {}), await cli.get('/api/devices'), await cli.get(CLIENTS),
    await cli.get(AUTH + '/missing'), await cli.post(AUTH + '/missing/approve', {}), await cli.post(AUTH + '/missing/deny'),
    await cli.patch(path, { permission: 'start' }), await cli.delete(path)]) {
    expect(response).toMatchObject({ status: 403, body: { error: { code: 'client_not_allowed' } } });
  }
  expect((await server.api.patch(path, { name: '改名', permission: 'read' })).body.name).toBe('改名');
  expect((await cli.get(ME)).body).toMatchObject({ name: '改名', permission: 'read' });
  expect((await server.api.delete(path)).status).toBe(204);
  expect((await cli.get(ME)).status).toBe(401);
  const another = await approved(server);
  expect((await another.post('/api/cli/logout')).status).toBe(204);
  expect((await another.get(ME)).status).toBe(401);
});

it('最后使用时间每分钟至多更新一次；有登录 cookie 时优先使用 cookie', async () => {
  const server = await startTestServer();
  server.clock.freeze();
  const cli = await approved(server);
  const usedAt = (await cli.get(ME)).body.lastUsedAt;
  expect(usedAt).toBe(server.clock.now().toISOString());
  server.clock.advance(MINUTE - 1);
  expect((await cli.get(ME)).body.lastUsedAt).toBe(usedAt);
  server.clock.advance(1);
  expect((await cli.get(ME)).body.lastUsedAt).toBe(server.clock.now().toISOString());
  cli.cookie = server.api.cookie;
  expect((await cli.get(ME)).status).toBe(403);
  expect((await cli.get(CLIENTS)).status).toBe(200);
});

it('子设备入口接受其他机器的申请、轮询和令牌；批准、管理和密码登录留在 Web', async () => {
  const server = await startTestServer({ deviceBind: '127.0.0.1', devicePort: 0 });
  const port = (server.runtime.deviceServer!.address() as AddressInfo).port;
  // As in device-entry.test.ts, the loopback listener stands in for a forwarded device entrance.
  const remote = new ApiClient(`http://127.0.0.1:${port}`, { 'X-Forwarded-For': '192.0.2.1' });
  const auth = await remote.post(AUTH, { name: 'remote' });
  expect(auth.status).toBe(201);
  const poll = () => remote.post(AUTH + '/token', { deviceCode: auth.body.deviceCode });
  expect((await poll()).body).toEqual({ status: 'pending' });
  const path = AUTH + '/' + auth.body.userCode;
  expect((await remote.post(path + '/approve', { permission: 'read' })).status).toBe(404);
  expect((await server.api.post(path + '/approve', { permission: 'read' })).status).toBe(200);
  const granted = await poll();
  expect(granted.body.status).toBe('approved');
  const cli = new ApiClient(remote.baseUrl, { ...remote.extraHeaders, Authorization: 'Bearer ' + granted.body.token });
  const { project, issue } = await startSession(server);
  cli.extraHeaders['X-Vibench-Project'] = project.id;
  for (const route of ['/api/projects', '/api/workbench', '/api/issue-choices', ME]) {
    expect((await remote.get(route)).status, route).toBe(404);
    expect((await cli.get(route)).status, route).toBe(200);
  }
  expect((await cli.get('/agent/v1/issues')).body.issues).toMatchObject([{ number: issue.number, current: false }]);
  expect((await cli.post('/agent/v1/comments', {})).status).toBe(403);
  expect((await cli.get(CLIENTS)).status).toBe(404);
  expect((await cli.login()).status).toBe(404);
  expect((await cli.get('/api/version')).status).toBe(404);
  remote.cookie = server.api.cookie;
  expect((await remote.post(AUTH, { name: 'cookie' })).status).toBe(404);
  expect((await remote.get('/api/projects')).status).toBe(404);
  cli.cookie = server.api.cookie;
  expect((await cli.get('/api/projects')).status).toBe(404);
  cli.cookie = undefined;
  expect((await cli.post('/api/cli/logout')).status).toBe(204);
  expect((await cli.get(ME)).status).toBe(401);
});

it('隧道拒绝命令行申请和轮询，也不接受客户端令牌', async () => {
  const server = await startTestServer();
  const cli = await approved(server);
  const tunnel = new TunnelClient(server);
  for (const path of [AUTH, AUTH + '/token']) {
    expect(await tunnel.json('POST', path, {})).toMatchObject({ status: 403, body: { error: { code: 'tunnel_not_allowed' } } });
  }
  expect((await tunnel.request('GET', ME, undefined, [['Authorization', cli.extraHeaders.Authorization!]])).status).toBe(401);
});

it('手机批准与改权限要求五分钟内验证；过期仍能改名字', async () => {
  const server = await hostedServer();
  const { device } = await registerDevice(server);
  const first = await request(server);
  expect((await device.json('POST', AUTH + '/' + first.userCode + '/approve', { permission: 'read' })).status).toBe(200);
  const client = (await device.json('GET', CLIENTS)).body.clients[0];
  server.clock.advance(5 * MINUTE);
  const second = await request(server);
  for (const res of [await device.json('POST', AUTH + '/' + second.userCode + '/approve', { permission: 'start' }),
    await device.json('PATCH', CLIENTS + '/' + client.id, { permission: 'write' })]) {
    expect(res).toMatchObject({ status: 403, body: { error: { code: 'passkey_verification_required' } } });
  }
  expect((await device.json('PATCH', CLIENTS + '/' + client.id, { name: 'new' })).status).toBe(200);
});

it('客户端按项目头切换 Issue、各条会话 current 都为 false；本机设备离线时附件保留原因', async () => {
  const server = await startTestServer();
  const cli = await approved(server);
  const own = await startSession(server);
  const other = await createProject(server, '/repo/other');
  const upload = await fetch(server.url + '/api/attachments?name=x.txt', { method: 'POST', headers: server.api.headers(), body: 'file' });
  expect(upload.status).toBe(201);
  const uploaded = await upload.json() as { upload: AttachmentUpload };
  const issue = await createIssue(server, other.id, { attachments: [uploaded.upload.id] });
  expect((await cli.get('/agent/v1/issues')).status).toBe(400);
  cli.extraHeaders['X-Vibench-Project'] = 'missing';
  expect((await cli.get('/agent/v1/issues')).status).toBe(404);
  cli.extraHeaders['X-Vibench-Project'] = own.project.id;
  const list = await cli.get('/agent/v1/issues');
  expect(list.headers.get('X-Vibench-Cli-Version')).toBeTruthy();
  expect(list.body.issues).toEqual([expect.objectContaining({ number: own.issue.number, current: false, attention: null, updatedAt: expect.any(String) })]);
  const env = agentEnvOf(server, own.sessionId);
  const session = new ApiClient(server.url, { Accept: 'application/json', 'X-Vibench-Session': own.sessionId, Authorization: 'Bearer ' + env.VIBENCH_SESSION_AUTH });
  expect((await session.get('/agent/v1/issues')).body.issues[0]).toMatchObject({ current: true, updatedAt: expect.any(String) });
  expect((await cli.get('/agent/v1/issues/1/sessions')).body.sessions[0].current).toBe(false);
  cli.extraHeaders['X-Vibench-Session'] = own.sessionId;
  expect((await cli.get('/agent/v1/issues')).body.error.code).toBe('invalid_agent_credential');
  delete cli.extraHeaders['X-Vibench-Session'];
  cli.extraHeaders['X-Vibench-Project'] = other.id;
  expect((await cli.get('/agent/v1/issue')).status).toBe(400);
  await own.dispatcher.close();
  await waitFor(() => !server.runtime.gateway.isOnline(own.project.deviceId), 'host dispatcher offline');
  // A sub-device online through a forward must not receive files for this Mac's client.
  const remote = await server.connectDispatcher({ headers: { Host: 'other.example' } });
  const detail = await cli.get('/agent/v1/issues/1');
  expect(remote.commandsNamed('attachment.stat')).toHaveLength(0);
  expect(detail.body.issue).toMatchObject({ id: issue.id, attachments: [{ name: 'x.txt', path: null, error: expect.stringContaining('本机') }] });
  for (const path of ['/reports', '/comments', '/issues/1/comments']) {
    expect(await cli.post('/agent/v1' + path, {})).toMatchObject({ status: 403, body: { error: { code: 'client_not_allowed' } } });
  }
});

it('同一个 plan 对会话给出设备下载路径，对客户端只给内容和版本', async () => {
  const server = await startTestServer();
  const { dispatcher, issue, project, sessionId } = await startSession(server, { initialKind: 'planning', planMode: true });
  emitPlan(dispatcher, sessionId, { input: { plan: '计划', planFilePath: '/repo/plan.md' } });
  await dispatcher.waitForAck(sessionId, 2);
  const session = new ApiClient(server.url, { 'X-Vibench-Session': sessionId,
    Authorization: 'Bearer ' + agentEnvOf(server, sessionId).VIBENCH_SESSION_AUTH });
  const cli = await approved(server);
  cli.extraHeaders['X-Vibench-Project'] = project.id;
  const path = `/agent/v1/issues/${issue.number}/plan`;
  const plan = (await session.get(path)).body.plan;
  expect(plan).toMatchObject({ content: '计划', downloadPath: expect.any(String) });
  expect((await cli.get(path)).body.plan).toEqual({ ...plan, downloadPath: null });
});

it('改密码结束该账号全部登录，包括已批准但尚未领取的令牌', async () => {
  const server = await startTestServer();
  const cli = await approved(server);
  const unclaimed = await request(server);
  await server.api.post(AUTH + '/' + unclaimed.userCode + '/approve', { permission: 'read' });
  await server.runtime.auth.setUser('admin', 'new-password', { memory: 64, passes: 1, parallelism: 1 });
  expect((await cli.get(ME)).status).toBe(401);
  expect((await server.anonymous().post(AUTH + '/token', { deviceCode: unclaimed.deviceCode })).body.status).toBe('expired');
});
