import type { AddressInfo } from 'node:net';
import type { AttachmentUpload, CliPermission } from '@vibench/http';
import { eq } from 'drizzle-orm';
import { expect, it } from '@vibench/test-kit';
import { attachmentUploads, devices, sessions } from '../src/db/schema.ts';
import type { WebEvent } from '../src/bus.ts';
import { ApiClient, agentEnvOf, createIssue, createProject, getIssue, startSession, startTestServer, type TestServer } from './support/harness.ts';
import { stopsSessions, turnEnds } from './support/queue.ts';
import { issueService, startedBy } from './support/engine.ts';
import { TunnelClient } from './support/tunnel-client.ts';

const draft = { title: '拆出的任务', description: '  看 ![[图.png]]\n', workspace: 'main', autoReview: true };
const choices = '/api/issue-choices';
const issues = (projectId: string) => `/api/projects/${projectId}/issues`;
const denied = (code: string) => ({ status: 403, body: { error: { code } } });

async function approved(server: TestServer, permission: CliPermission, url = server.url) {
  const entry = new ApiClient(url);
  const { body: { userCode, deviceCode } } = await entry.post('/api/cli/authorizations', { name: '工作站' });
  expect((await server.api.post(`/api/cli/authorizations/${userCode}/approve`, { permission })).status).toBe(200);
  const { body: { token, client } } = await entry.post('/api/cli/authorizations/token', { deviceCode });
  return { api: new ApiClient(url, { Authorization: 'Bearer ' + token }), client };
}

function sessionApi(server: TestServer, sessionId: string, url = server.url) {
  return new ApiClient(url, { 'X-Vibench-Session': sessionId,
    Authorization: 'Bearer ' + agentEnvOf(server, sessionId).VIBENCH_SESSION_AUTH });
}

function deviceUrl(server: TestServer) {
  return 'http://127.0.0.1:' + (server.runtime.deviceServer!.address() as AddressInfo).port;
}

function upload(api: ApiClient) {
  return fetch(api.baseUrl + '/api/attachments?name=' + encodeURIComponent('图.png') + '&width=2&height=1', {
    method: 'POST', headers: api.headers(), body: Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
  });
}

async function withImage(api: ApiClient) {
  const response = await upload(api);
  expect(response.status).toBe(201);
  const { upload: image } = await response.json() as { upload: AttachmentUpload };
  return { ...draft, attachments: [image.id] };
}

it('旧创建按账号、客户端和会话分别绑定，不能借同账号的另一份凭据消费或编辑', async () => {
  const server = await startTestServer();
  const { project, issue, sessionId, dispatcher } = await startSession(server);
  const other = await createProject(server, '/repo/other');
  const second = await startedBy(server, createIssue(server, other.id, { start: true }), dispatcher);
  await dispatcher.waitForAck(second.run.session.id, 1);
  const actors = [
    { api: server.api, role: 'web' },
    { api: (await approved(server, 'write')).api, role: 'write' },
    { api: (await approved(server, 'start')).api, role: 'start' },
    { api: sessionApi(server, sessionId), role: 'session' },
    { api: sessionApi(server, second.run.session.id), role: 'session' },
  ];
  const uploads = new Map<ApiClient, Awaited<ReturnType<typeof withImage>>>();
  for (const { api } of actors) uploads.set(api, await withImage(api));
  const staged = () => server.runtime.db.select().from(attachmentUploads).all();
  const before = staged();
  expect(new Set(before.map(row => row.ownerId)).size).toBe(actors.length);
  const path = (role: string) => issues(role === 'session' ? 'current' : project.id);
  for (const { api, role } of actors) {
    if (role !== 'web') {
      const edit = await api.patch('/api/issues/' + issue.id, {
        expectedRevision: issue.revision, attachments: uploads.get(api)!.attachments,
      });
      expect(edit).toMatchObject(denied(role === 'session' ? 'session_not_allowed' : 'client_not_allowed'));
    }
    for (const [uploader, input] of uploads) {
      if (api === uploader) continue;
      const res = await api.post(path(role), { ...input, start: role === 'start' });
      expect(res).toMatchObject({ status: 409, body: { error: { code: 'attachments_invalid' } } });
    }
  }
  expect(staged()).toEqual(before);
  expect(dispatcher.commandsNamed('session.start')).toHaveLength(2);
  for (const { api, role } of actors) {
    const create = () => api.post(path(role), uploads.get(api));
    const results = await Promise.all([create(), create()]);
    expect(results.map(r => r.status).sort()).toEqual([201, 409]);
    expect(results.find(r => r.status === 201)!.body.issue.attachments).toMatchObject([{ name: '图.png' }]);
    expect(results.find(r => r.status === 409)!.body.error.code).toBe('attachments_invalid');
  }
  expect(staged()).toEqual([]);
});

async function activities(server: TestServer, issueId: string) {
  return (await server.api.get(`/api/issues/${issueId}/activities`)).body.activities;
}

it('子设备入口的 write 客户端可以传图、建草稿和评论，改名并撤销后仍显示写入时的名字', async () => {
  const server = await startTestServer({ deviceBind: '127.0.0.1', devicePort: 0 });
  const { project, sessionId } = await startSession(server);
  const before = (await server.api.get(choices)).body;
  const { api, client } = await approved(server, 'write', deviceUrl(server));
  const path = issues(project.id);
  const rejected = await api.post(path, { ...draft, start: true });
  expect(rejected).toMatchObject(denied('client_not_allowed'));
  expect(rejected.body.error.message).toContain('启动');
  expect((await server.api.get(path)).body.issues).toHaveLength(1);
  const events: WebEvent[] = [];
  const unsubscribe = server.runtime.bus.subscribe(event => events.push(event));
  const res = await api.post(path, await withImage(api));
  unsubscribe();
  expect(res).toMatchObject({ status: 201, body: { issue: { run: { status: 'draft' } }, startError: null } });
  const issue = res.body.issue;
  expect(events).toContainEqual({ type: 'issue.updated', issue });
  expect(await getIssue(server, issue.id)).toMatchObject({
    description: draft.description, attachments: [{ name: '图.png', width: 2, height: 1 }],
  });
  expect((await server.api.get(choices)).body).toEqual(before);
  api.extraHeaders['X-Vibench-Project'] = project.id;
  const comment = '/agent/v1/issues/' + issue.number + '/comments';
  expect((await api.post(comment, { text: '  ' })).body.error.code).toBe('invalid_request');
  const text = '  意见\n';
  expect((await api.post(comment, { text })).body.comment).toMatchObject({ text, author: { type: 'client', name: '工作站' } });
  expect(await api.post('/agent/v1/reports')).toMatchObject(denied('client_not_allowed'));
  const account = '/api/cli/clients/' + client.id;
  expect((await server.api.patch(account, { name: '新名字' })).status).toBe(200);
  expect((await server.api.delete(account)).status).toBe(204);
  const author = { type: 'client', clientId: client.id, name: '工作站' };
  expect(await activities(server, issue.id)).toMatchObject([
    { kind: 'created', data: { by: author } }, { kind: 'comment', data: { text, author } },
  ]);
  expect((await sessionApi(server, sessionId).get(comment)).body.comments[0].author).toEqual({ type: 'client', name: '工作站' });
});

it('只读令牌不能上传、创建或评论；改为 start 后可以在子设备入口创建并启动', async () => {
  const server = await startTestServer({ deviceBind: '127.0.0.1', devicePort: 0 });
  await server.connectDispatcher();
  const project = await createProject(server);
  await createIssue(server, project.id);
  const { api, client } = await approved(server, 'read', deviceUrl(server));
  api.extraHeaders['X-Vibench-Project'] = project.id;
  const image = await upload(api);
  expect(image.status).toBe(403);
  expect(await image.json()).toMatchObject({ error: { code: 'client_not_allowed' } });
  expect(await api.post(issues(project.id), draft)).toMatchObject(denied('client_not_allowed'));
  expect(await api.post('/agent/v1/issues/1/comments', { text: 'x' })).toMatchObject(denied('client_not_allowed'));
  await server.api.patch('/api/cli/clients/' + client.id, { permission: 'start' });
  const started = await startedBy(server, api.post(issues(project.id), { ...draft, start: true }));
  expect(started).toMatchObject({ status: 201, body: { startError: null, issue: { run: { session: { id: expect.any(String) } } } } });
  expect(await activities(server, started.body.issue.id)).toContainEqual(expect.objectContaining({
    kind: 'session_started', data: expect.objectContaining({ by: { type: 'client', clientId: client.id, name: '工作站' } }),
  }));
  server.runtime.db.update(devices).set({ claudeGuard: { state: 'halted', reason: 'test', changedAt: server.clock.now().toISOString() } }).run();
  expect(await api.post(issues(project.id), { ...draft, start: true })).toMatchObject({
    status: 201, body: { startError: { code: 'claude_halted' }, issue: { id: expect.any(String), run: { status: 'draft' } } },
  });
  expect(await api.post('/api/issues/missing/start')).toMatchObject({ status: 404 });
});

it('做事会话可以读选择、传图和建同项目草稿；两边活动保存名字，写入不改账号偏好', async () => {
  const server = await startTestServer();
  const { project, issue: own, sessionId, dispatcher } = await startSession(server);
  const api = sessionApi(server, sessionId);
  const before = (await server.api.get(choices)).body;
  expect((await api.get(choices)).body).toEqual(before);
  const input = await withImage(api);
  const description = input.description + 'x'.repeat(65_536);
  const res = await api.post(issues('current'), { ...input, description });
  expect(res).toMatchObject({ status: 201, body: { issue: { description, attachments: [{ name: '图.png' }], run: { status: 'draft' } } } });
  const child = res.body.issue;
  expect((await server.api.get(choices)).body).toEqual(before);
  server.runtime.db.update(sessions).set({ name: '新名字' }).where(eq(sessions.id, sessionId)).run();
  // Its turn over, the user stops it, then deletes it.
  await turnEnds(dispatcher, sessionId);
  stopsSessions(dispatcher);
  await issueService(server).stopSession(sessionId);
  expect((await server.api.delete('/api/sessions/' + sessionId)).status).toBe(200);
  expect(await activities(server, child.id)).toMatchObject([{ kind: 'created', data: {
    by: { type: 'agent', issueId: own.id, issueNumber: own.number, sessionId, sessionName: own.run.session.name },
  } }]);
  expect((await activities(server, own.id)).at(-1)).toMatchObject({ kind: 'issue_created', sessionId: null,
    data: { issueId: child.id, issueNumber: child.number, title: draft.title, sessionId, sessionName: own.run.session.name } });
});

it('会话不能跨项目、启动或调用其它路由，Reporter 被拒，隧道和子设备入口不接受会话的 API 凭据', async () => {
  const server = await startTestServer({ deviceBind: '127.0.0.1', devicePort: 0 });
  const { project, sessionId } = await startSession(server);
  const api = sessionApi(server, sessionId);
  const other = await createProject(server, '/repo/other');
  expect(await api.post(issues(other.id), draft)).toMatchObject(denied('session_not_allowed'));
  expect(await api.post(issues(project.id), { ...draft, start: true })).toMatchObject(denied('session_not_allowed'));
  expect(await api.get('/api/workbench')).toMatchObject(denied('session_not_allowed'));
  const remote = sessionApi(server, sessionId, deviceUrl(server));
  expect((await remote.get(choices)).status).toBe(404);
  expect((await upload(remote)).status).toBe(404);
  expect((await remote.post(issues(project.id), draft)).status).toBe(404);
  expect((await remote.post('/api/cli/authorizations', { name: 'x' })).status).toBe(404);
  const tunnel = new TunnelClient(server);
  expect((await tunnel.request('POST', issues(project.id), draft, Object.entries(api.extraHeaders))).status).toBe(401);
  server.runtime.db.update(sessions).set({ role: 'side' }).where(eq(sessions.id, sessionId)).run();
  expect(await api.get(choices)).toMatchObject(denied('session_not_allowed'));
  expect(await api.post(issues(project.id), draft)).toMatchObject(denied('session_not_allowed'));
  expect((await upload(api)).status).toBe(403);
  expect((await server.api.get(issues(project.id))).body.issues).toHaveLength(1);
});

it('同一会话只可建十个草稿，并发争最后一个名额时也只写入一对活动', async () => {
  const server = await startTestServer();
  const { project, issue, sessionId } = await startSession(server);
  const api = sessionApi(server, sessionId);
  const create = () => api.post(issues(project.id), draft);
  for (let i = 0; i < 9; i++) expect((await create()).status).toBe(201);
  const results = await Promise.all([create(), create()]);
  expect(results.map(r => r.status).sort()).toEqual([201, 429]);
  expect(results.find(r => r.status === 429)?.body.error.code).toBe('issue_limit');
  expect((await activities(server, issue.id)).filter((a: { kind: string }) => a.kind === 'issue_created')).toHaveLength(10);
  expect((await server.api.get(issues(project.id))).body.issues).toHaveLength(11);
});

it('客户端请求直接执行时主分支已被占用，入队活动保留发起时的客户端名字', async () => {
  const server = await startTestServer();
  const { project, dispatcher, issue: holder, sessionId } = await startSession(server);
  const { api, client } = await approved(server, 'start');
  const queued = await api.post(issues(project.id), { ...draft, initialKind: 'default', start: true });
  expect(queued).toMatchObject({ status: 201, body: { startError: null, issue: { run: { status: 'waiting' } } } });
  await server.api.patch('/api/cli/clients/' + client.id, { name: '新名字' });
  expect(await activities(server, queued.body.issue.id)).toContainEqual(expect.objectContaining({
    kind: 'queued', data: { kind: 'start', by: { type: 'client', clientId: client.id, name: '工作站' } },
  }));
  await turnEnds(dispatcher, sessionId);
  expect((await server.api.post(`/api/issues/${holder.id}/main-branch/release`, {})).status).toBe(200);
  await expect.poll(async () => (await getIssue(server, queued.body.issue.id)).run.status).toBe('running');
  for (const id of [holder.id, queued.body.issue.id]) {
    const history = await activities(server, id);
    const started = history.find((a: { kind: string }) => a.kind === 'session_started');
    expect(started.data.trigger).toBe('start');
    expect(started.data).not.toHaveProperty('by');
  }
});

it('同名客户端独立计数，并发上传只能占一个剩余名额，绑定后可以再传', async () => {
  const server = await startTestServer();
  await server.connectDispatcher();
  const project = await createProject(server);
  const { api } = await approved(server, 'write');
  const first = await withImage(api);
  for (let i = 1; i < 39; i++) expect((await upload(api)).status).toBe(201);
  const last = await Promise.all([upload(api), upload(api)]);
  expect(last.map(r => r.status).sort()).toEqual([201, 429]);
  expect(await last.find(r => r.status === 429)!.json()).toMatchObject({ error: { code: 'upload_limit' } });
  expect(server.runtime.db.select({ id: attachmentUploads.id }).from(attachmentUploads).all()).toHaveLength(40);

  const other = await approved(server, 'write');
  expect((await upload(other.api)).status).toBe(201);
  expect((await api.post(issues(project.id), first)).status).toBe(201);
  expect((await upload(api)).status).toBe(201);
});

it('storage is private to the Web login', async () => {
  const server = await startTestServer({ deviceBind: '127.0.0.1', devicePort: 0 });
  const { sessionId, project } = await startSession(server);
  const path = '/api/storage/' + project.deviceId + '/measure';
  for (const [api, code] of [
    [sessionApi(server, sessionId), 'session_not_allowed'],
    [(await approved(server, 'start')).api, 'client_not_allowed'],
  ] as const) {
    expect(await api.get('/api/storage')).toMatchObject(denied(code));
    expect(await api.post(path, {})).toMatchObject(denied(code));
    const device = new ApiClient(deviceUrl(server), api.extraHeaders);
    expect((await device.get('/api/storage')).status).toBe(404);
    expect((await device.post(path, {})).status).toBe(404);
  }
});

it.each(['session', 'cookie'] as const)('%s 的暂存总量可以正好 320 MiB，过期后释放额度', async (caller) => {
  const server = await startTestServer();
  const { sessionId } = await startSession(server);
  const session = sessionApi(server, sessionId);
  const api = caller === 'session' ? session : server.api;
  const first = await withImage(api);
  // Quota sums stored file sizes. Exercise the byte boundary without allocating 320 MiB.
  server.runtime.db.update(attachmentUploads).set({ size: 320 * 1024 * 1024 - 8 })
    .where(eq(attachmentUploads.id, first.attachments[0]!)).run();
  expect((await upload(api)).status).toBe(201);
  const refused = await upload(api);
  expect(refused.status).toBe(429);
  expect(await refused.json()).toMatchObject({ error: { code: 'upload_limit' } });
  expect((await upload(caller === 'session' ? server.api : session)).status).toBe(201);
  server.clock.advance(24 * 60 * 60 * 1000 + 1);
  expect((await upload(api)).status).toBe(201);
});
