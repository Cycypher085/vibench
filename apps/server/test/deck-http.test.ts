import { expect, it, onTestFinished } from '@vibench/test-kit';
import { coordinatorProject, started } from './support/coordinator.ts';
import { createIssue, createProject, getIssue, startTestServer } from './support/harness.ts';
import { startedBy } from './support/engine.ts';
import { openStream } from './support/stream.ts';

const root = '/api/deck';
const issuePath = (id: string) => root + '/issues/' + id;
const invalid = { status: 400, body: { error: { code: 'invalid_request' } } };
const conflict = { status: 409, body: { error: { code: 'issue_edit_conflict' } } };

it('旧编辑从打开时的版本保存，抽屉和保存接启动双向拦截过期输入', async () => {
  const { server, project, dispatcher } = await coordinatorProject();
  const { api } = server;
  const issue = await createIssue(server, project.id, { model: 'claude-sonnet-5-5', effort: 'high' });
  const path = '/api/issues/' + issue.id;
  expect(await api.patch(path, { title: '漏了版本' })).toMatchObject(invalid);
  const save = await api.patch(path, { title: '已保存', expectedRevision: issue.revision });
  expect(save.status).toBe(200);
  const saved = save.body.issue;
  const deck = issuePath(issue.id);
  expect(await api.patch(deck, { description: '晚到', expectedUpdatedAt: issue.updatedAt })).toMatchObject(conflict);
  const changed = await api.patch(deck, { description: '原文\n', expectedUpdatedAt: saved.updatedAt });
  expect(changed.status).toBe(200);
  const stale = { expectedRevision: saved.revision };
  expect(await api.patch(path, { ...stale, title: '过期', attachments: ['missing'] })).toMatchObject(conflict);
  expect(await api.post(path + '/start', stale)).toMatchObject(conflict);
  expect(dispatcher.commandsNamed('session.start')).toHaveLength(0);
  const latest = await getIssue(server, issue.id);
  expect(latest).toMatchObject({ title: '已保存', description: '原文\n' });
  expect(latest).not.toHaveProperty('startRevision');
  const settings = await api.patch(path, { expectedRevision: latest.revision, autoReview: !latest.run.autoReview });
  expect(settings.status).toBe(200);
  expect(await api.patch(path, { expectedRevision: latest.revision, title: '晚到' })).toMatchObject(conflict);
  const response = await startedBy(
    server,
    api.post(path + '/start', { expectedRevision: settings.body.issue.revision }),
    dispatcher,
  );
  expect(response).toMatchObject({ status: 200, body: { startError: null } });
});

it('严格校验各层键、模型、开关、附件和字段，拒绝时没有创建和调度', async () => {
  const { server, project, dispatcher, coordinators } = await coordinatorProject();
  const { api } = server;
  const start = { projectId: project.id, issueIds: [], text: 'go' };
  const model = { agent: 'claude', model: 'claude-sonnet-5-5', effort: null };
  for (const fields of [
    { text: '  ' },
    { features: { notify_router: 'false' } },
    { features: { unknown: true } },
    { by: 'user' },
    { models: { other: model } },
    { models: { router: { ...model, provider: 'api' } } },
    { models: { roles: { unknown: model } } },
    { models: { roles: { advisor: { ...model, agent: 'codex' } } } },
    { models: { router: { ...model, agent: 'codex' } } },
    { attachments: Array(21).fill('a') },
    { issueIds: ['missing'] },
    { issueIds: ['x', 'x'] },
  ])
    expect(await api.post(root + '/start', { ...start, ...fields })).toMatchObject(invalid);
  expect(await api.post('/api/coordinators', { projectId: project.id, features: { unknown: true } })).toMatchObject(
    invalid,
  );
  expect((await api.put('/api/coordinators/missing/models', { router: model })).status).toBe(404);
  for (const fields of [{ title: ' ' }, { description: 5 }, { by: 'user' }, { planned: true }, { dependsOn: [] }])
    expect(
      await api.post(root + '/issues', { projectId: project.id, title: 'test', description: '', ...fields }),
    ).toMatchObject(invalid);
  const path = issuePath('missing');
  for (const fields of [{ title: 'x' }, { expectedUpdatedAt: 'x' }, { expectedUpdatedAt: 'x', workspace: 'main' }])
    expect(await api.patch(path, fields)).toMatchObject(invalid);
  expect(await api.put(path + '/state', { state: 'running', expectedUpdatedAt: 'x' })).toMatchObject(invalid);
  expect(await api.put(path + '/planned', { planned: 'true', expectedUpdatedAt: 'x' })).toMatchObject(invalid);
  expect(coordinators.list()).toHaveLength(0);
  expect(dispatcher.commandsNamed('session.start')).toHaveLength(0);
});

it('按范围翻页，校验游标和正整数，列表与统计复用主机时钟', async () => {
  const { server, project } = await coordinatorProject();
  const { api, clock } = server;
  clock.freeze();
  const list = root + '/issues?group=open';
  for (const path of [
    '/projects?projectId=x',
    '/issues',
    '/issues?group=bad',
    '/issues?group=open&cursor=bad',
    '/issues?group=open&limit=201',
    '/issues?group=open&limit=1.0',
    '/issues?group=open&limit=0',
    '/issues/x?before=-1',
    '/issues/x?before=1e3',
    '/issues/x?limit=201',
    '/issues/x?projectId=x',
    '/attention?unknown=x',
    '/stats?projectId=',
    '/coordinators?limit=1',
    '/issue-events?group=open',
  ])
    expect(await api.get(root + path)).toMatchObject(invalid);
  for (const path of [
    '/issues/x',
    '/issues?group=open&projectId=x',
    '/attention?projectId=x',
    '/stats?projectId=x',
    '/coordinators?projectId=x',
    '/issue-events?projectId=x',
  ])
    expect(await api.get(root + path)).toMatchObject({ status: 404, body: { error: { code: 'not_found' } } });
  const other = await createProject(server, '/projects/other');
  const ids = [];
  for (const projectId of [project.id, other.id, project.id]) {
    const made = await api.post(root + '/issues', { projectId, title: 'test', description: '' });
    expect(made.status).toBe(201);
    if (projectId === project.id) ids.push(made.body.id);
  }
  const scoped = list + '&projectId=' + project.id + '&limit=1';
  const page = (await api.get(scoped)).body;
  expect(page).toMatchObject({ asOf: clock.now().toISOString(), counts: { open: 2 }, scope: { id: project.id } });
  const cursor = '&cursor=' + encodeURIComponent(page.nextCursor);
  const next = (await api.get(scoped + cursor)).body;
  expect([page.rows[0].id, next.rows[0].id]).toEqual(ids.sort());
  expect(next.nextCursor).toBeNull();
  for (const base of [list, scoped.replace('open', 'closed')])
    expect(await api.get(base + cursor)).toMatchObject(invalid);
  expect((await api.get(root + '/stats')).body.totals.openIssueCount).toBe(3);
});

it('SSE 只发布一次，旧入口和重连可见，拒绝及幂等写不额外通知', async () => {
  const { server, project } = await coordinatorProject();
  const { api } = server;
  const stream = await openStream(server);
  onTestFinished(() => stream.close());
  const other = await createProject(server, '/projects/other');
  const added = await api.post(root + '/issues', { projectId: project.id, title: 'hello', description: '' });
  expect(added.status).toBe(201);
  const { id, updatedAt } = added.body;
  const path = issuePath(id);
  const plan = await api.put(path + '/planned', { expectedUpdatedAt: updatedAt, planned: true });
  expect(plan.status).toBe(200);
  expect((await api.put(path + '/planned', { expectedUpdatedAt: plan.body.updatedAt, planned: true })).status).toBe(
    200,
  );
  expect(await api.put(path + '/state', { expectedUpdatedAt: updatedAt, state: 'done' })).toMatchObject(conflict);
  const old = '/api/issues/' + id;
  const comment = await api.post(old + '/comments', { text: '  comment\n' });
  expect(comment.status).toBe(201);
  await stream.waitForEvent('issue.activity.updated', (e) => e.activity.id === comment.body.activity.id);
  expect(stream.events.filter((e) => e.type === 'deck.changed')).toEqual([
    { type: 'deck.changed', projectId: other.id },
    ...Array(2).fill({ type: 'deck.changed', projectId: project.id, issueIds: [id] }),
  ]);
  expect(stream.events.filter((e) => e.type === 'issue.updated' && e.issue.id === id)).toHaveLength(2);
  await stream.close();
  const latest = await getIssue(server, id);
  expect((await api.patch(old, { expectedRevision: latest.revision, title: '离线改' })).status).toBe(200);
  const again = await openStream(server);
  onTestFinished(() => again.close());
  expect((await api.get(path)).body.issue.title).toBe('离线改');
  const changed = await api.put(path + '/state', {
    expectedUpdatedAt: (await getIssue(server, id)).updatedAt,
    state: 'done',
  });
  expect(changed.status).toBe(200);
  await again.waitForEvent('deck.changed', (e) => e.issueIds?.includes(id));
  expect((await api.get(root + '/issues?group=recent')).body.rows[0].id).toBe(id);
});

it('旧 Coordinator 入口逐次推送，新开工和生命周期带关系，首条历史页和全文共用定位', async () => {
  const { server, project } = await coordinatorProject();
  const { api } = server;
  const stream = await openStream(server);
  onTestFinished(() => stream.close());
  const projectId = project.id;
  const created = await api.post('/api/coordinators', { projectId });
  const coordinatorId = created.body.summary.id;
  const path = '/api/coordinators/' + coordinatorId;
  const sent = await api.post(path + '/messages', { text: 'hello' });
  expect(sent.status).toBe(201);
  expect((await api.post(path + '/messages', { text: 'hello again' })).status).toBe(201);
  for (const change of [{ title: 'test' }, { title: 'renamed' }])
    expect((await api.patch(path, change)).status).toBe(200);
  expect((await api.put(path + '/read', { seq: sent.body.entry.seq })).status).toBe(200);
  expect((await api.patch(path, { title: ' ' })).status).toBe(400);
  expect((await api.post(path + '/messages', { text: ' ' })).status).toBe(400);
  for (const action of ['end', 'reopen']) expect((await api.post(path + '/' + action, {})).status).toBe(200);
  const { id } = await createIssue(server, projectId);
  const text = '  #123\n' + '正文'.repeat(12000);
  const input = { projectId, issueIds: [id], text, features: { notify_router: false } };
  const res = await api.post(root + '/start', input);
  expect(res.status).toBe(201);
  const { firstSeq, coordinator } = res.body;
  expect(coordinator.meta.features.notify_router).toBe(false);
  const base = '/api/coordinators/' + coordinator.summary.id;
  for (const action of ['end', 'reopen']) expect((await api.post(base + '/' + action, {})).status).toBe(200);
  // A later committed event bounds all previous SSE assertions, including the silent requests.
  const barrier = await createProject(server, '/projects/barrier');
  await stream.waitForEvent('deck.changed', (e) => e.projectId === barrier.id);
  const changed = { type: 'deck.changed', projectId, coordinatorId };
  expect(stream.events.filter((e) => e.type === 'deck.changed' && e.projectId === projectId)).toEqual([
    ...Array(5).fill(changed),
    ...Array(2).fill({ ...changed, issueIds: [] }),
    ...Array(3).fill({ ...changed, coordinatorId: coordinator.summary.id, issueIds: [id] }),
  ]);
  const page = (await api.get(base + '/thread?before=' + (firstSeq + 1) + '&limit=1')).body;
  const full = (await api.get(base + '/thread/' + firstSeq)).body.entry;
  expect(page.entries[0]).toMatchObject({ truncated: true, deckStart: full.deckStart });
  expect(full.deckStart.issues[0].id).toBe(id);
  expect(full.content.text.slice(full.deckStart.userTextStart)).toBe(text);
});

it('P9 回合中通知在 Thread 可读，三个读入口都按配置的 Worker 失败上限计数', async () => {
  const { server, project, dispatcher, coordinators } = await coordinatorProject(
    await startTestServer({ coordinatorLimits: { workerFailureCap: 1 } }),
  );
  const { api } = server;
  const issue = await createIssue(server, project.id);
  const res = await api.post(root + '/start', {
    projectId: project.id,
    text: 'go',
    issueIds: [issue.id],
    features: { notify_router: true, worker_messages: false },
  });
  expect(res.status).toBe(201);
  const { coordinator } = res.body;
  expect(coordinator.meta.features.notify_router).toBe(true);
  expect(coordinator.meta.features.worker_messages).toBe(false);
  expect(coordinator.meta.preference.router).toMatchObject({ notify: true, workerMessages: false });
  const id = coordinator.summary.id;
  const router = (await dispatcher.waitForCommand('session.start')).payload.sessionId;
  await started(dispatcher, router);
  await dispatcher.waitForCommand('session.send');
  expect(
    coordinators.callTool({ coordinatorId: id, sessionId: router }, 'open_worker', { name: 'builder', message: 'go' })
      .ok,
  ).toBe(true);
  const worker = (await dispatcher.waitForCommand('session.start', 1)).payload.sessionId;
  await started(dispatcher, worker);
  await dispatcher.waitForCommand('session.send', 1);
  const text = '  notification\n';
  expect(coordinators.callTool({ coordinatorId: id, sessionId: worker }, 'notify_router', { message: text }).ok).toBe(
    true,
  );
  const path = '/api/coordinators/' + id + '/thread';
  const msg = (await api.get(path)).body.entries.find((e: { kind: string }) => e.kind === 'worker.message');
  expect(msg).toMatchObject({
    from: 'builder',
    to: 'router',
    expects: 'act',
    session: { id: worker },
    content: { text },
    placement: { inBatch: null },
  });
  expect((await api.get(path + '/' + msg.seq)).body.entry).toEqual(msg);
  async function counts() {
    return [
      (await api.get(root + '/coordinators')).body.rows[0].workingWorkerCount,
      (await api.get(root + '/issues?group=open')).body.rows[0].openCoordinators[0].workingWorkerCount,
      (await api.get(issuePath(issue.id))).body.issue.coordinators[0].workingWorkerCount,
    ];
  }
  expect(await counts()).toEqual([1, 1, 1]);
  server.runtime.db.$client.prepare('UPDATE crd_workers SET fail_streak = 1 WHERE coordinator_id = ?').run(id);
  expect(await counts()).toEqual([0, 0, 0]);
});
