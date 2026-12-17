import { startedBy } from './support/engine.ts';
import { describe, expect, it } from '@vibench/test-kit';
import { createProject, startSession, startTestServer, type TestServer } from './support/harness.ts';

// 上次新建 Issue 的选择 (kb/docs/server-api.md「新建 Issue 的上次选择」): the initial session and the
// four follow-up rows the account's last new issue was saved with, one for the whole account. A new
// issue's form starts from them. Creating an issue records them; saving a draft whose choices changed
// does too; a started issue's settings do not.

const PATH = '/api/issue-choices';

/** Everything but the built-in defaults: 设计 without the design skills, Codex, review on, verification off. */
const CHOSEN = {
  initialKind: 'design',
  planMode: false,
  designSkills: false,
  agent: 'codex',
  provider: null,
  model: 'gpt-6-astra',
  effort: 'high',
  executeAgent: 'claude',
  executeProvider: 'api',
  executeModel: 'claude-opus-5-5',
  executeEffort: 'max',
  autoReview: true,
  reviewAgent: 'codex',
  reviewProvider: null,
  reviewModel: 'gpt-6-astra',
  reviewEffort: 'medium',
  verificationMode: 'off',
  verificationAgent: null,
  verificationProvider: null,
  verificationModel: null,
  verificationEffort: null,
  mergeAgent: 'claude',
  mergeProvider: null,
  mergeModel: 'claude-sonnet-5-5',
  mergeEffort: null,
} as const;

/** What a new issue saved without any of them is stored with. */
const DEFAULTS = {
  initialKind: 'planning',
  planMode: true,
  designSkills: true,
  agent: 'claude',
  provider: 'subscription',
  model: 'claude-opus-5-5',
  effort: null,
  executeAgent: null,
  executeProvider: null,
  executeModel: null,
  executeEffort: null,
  autoReview: false,
  reviewAgent: null,
  reviewProvider: null,
  reviewModel: null,
  reviewEffort: null,
  verificationMode: 'auto',
  verificationAgent: null,
  verificationProvider: null,
  verificationModel: null,
  verificationEffort: null,
  mergeAgent: null,
  mergeProvider: null,
  mergeModel: null,
  mergeEffort: null,
} as const;

async function createIssue(server: TestServer, projectId: string, fields: object = {}) {
  const response = await server.api.post(`/api/projects/${projectId}/issues`, {
    title: '新 Issue',
    description: '记住选择',
    workspace: 'main',
    ...fields,
  });
  expect(response.status).toBe(201);
  if ('start' in fields && fields.start) expect(response.body.startError).toBeNull();
  return response.body.issue as { id: string };
}

describe('GET /api/issue-choices', () => {
  it('还没新建过 Issue：没有选择', async () => {
    const server = await startTestServer();
    const response = await server.api.get(PATH);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ choices: null, updatedAt: null });
    expect((await server.anonymous().get(PATH)).status).toBe(401);
  });

  it('存为草稿就记下它的初始会话和后续会话，updatedAt 是当时的 now()', async () => {
    const server = await startTestServer();
    await server.connectDispatcher();
    server.clock.freeze();
    const project = await createProject(server);
    await createIssue(server, project.id, CHOSEN);
    expect((await server.api.get(PATH)).body).toEqual({ choices: CHOSEN, updatedAt: server.clock.now().toISOString() });
  });

  it('没选的项记成 Issue 存下的默认值', async () => {
    const server = await startTestServer();
    await server.connectDispatcher();
    const project = await createProject(server);
    await createIssue(server, project.id);
    expect((await server.api.get(PATH)).body.choices).toEqual(DEFAULTS);
  });

  it('整个账号一份：在另一个项目新建的 Issue 盖掉上一次', async () => {
    const server = await startTestServer();
    await server.connectDispatcher();
    const first = await createProject(server);
    const second = await createProject(server, '/Users/me/Code/other');
    await createIssue(server, first.id, CHOSEN);
    await createIssue(server, second.id, { initialKind: 'default' });
    expect((await server.api.get(PATH)).body.choices).toEqual({ ...DEFAULTS, initialKind: 'default' });
  });

  it('创建并启动也记下', async () => {
    const server = await startTestServer();
    await server.connectDispatcher();
    const project = await createProject(server);
    await startedBy(server, createIssue(server, project.id, {
      ...CHOSEN,
      agent: 'claude',
      provider: 'subscription',
      model: 'claude-opus-5-5',
      effort: 'high',
      start: true,
    }));
    expect((await server.api.get(PATH)).body.choices).toEqual({
      ...CHOSEN,
      agent: 'claude',
      provider: 'subscription',
      model: 'claude-opus-5-5',
      effort: 'high',
    });
  });

  it('草稿改了这些项再保存，记下改后的；只改标题不动上一次的选择', async () => {
    const server = await startTestServer();
    await server.connectDispatcher();
    const project = await createProject(server);
    const draft = await createIssue(server, project.id, CHOSEN);
    await createIssue(server, project.id);
    expect((await server.api.patchCurrentIssue(`/api/issues/${draft.id}`, { title: '改了标题', ...CHOSEN })).status).toBe(200);
    expect((await server.api.get(PATH)).body.choices).toEqual(DEFAULTS);
    expect(
      (await server.api.patchCurrentIssue(`/api/issues/${draft.id}`, { initialKind: 'default', autoReview: false })).status,
    ).toBe(200);
    expect((await server.api.get(PATH)).body.choices).toEqual({ ...CHOSEN, initialKind: 'default', autoReview: false });
  });

  it('已启动 Issue 在设置页改后续会话不算新建的选择', async () => {
    const server = await startTestServer();
    const { issue } = await startSession(server);
    const before = (await server.api.get(PATH)).body;
    const response = await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { autoReview: true, verificationMode: 'off' });
    expect(response.status).toBe(200);
    expect((await server.api.get(PATH)).body).toEqual(before);
  });
});
describe('新建 Issue 的 preset 使用记录与 Issue 同事务', () => {
  async function setup() {
    const server = await startTestServer();
    await server.connectDispatcher();
    server.clock.freeze();
    const project = await createProject(server);
    const selection = { agent: 'claude', model: 'claude-opus-5-5', effort: 'high' };
    const saved = await server.api.post('/api/agent-presets', { ...selection, modelName: 'Opus' });
    return { server, project, selection, id: saved.body.presets[0].id };
  }

  for (const start of [false, true]) {
    it(`创建 Issue（start=${start}）记初始配置；不记后续会话的 preset`, async () => {
      const { server, project, selection, id } = await setup();
      await server.api.post('/api/agent-presets', { ...selection, effort: 'low', modelName: 'Opus' });
      const issue = await startedBy(server, createIssue(server, project.id, { ...selection, start, executeEffort: 'low' }));
      const state = (await server.api.get('/api/agent-presets')).body;
      expect(state.lastUsedId).toBe(id);
      expect(state.presets[0].usedAt).toBe(server.clock.now().toISOString());
      expect(state.presets[1].usedAt).toBeNull();
      if (start) {
        server.clock.advance(1000);
        expect((await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { autoReview: true })).status).toBe(200);
        expect((await server.api.get('/api/agent-presets')).body).toEqual(state);
      }
    });
  }

  it('草稿选择没变不更新，后续配置变化也更新初始 preset；非 preset 和墓碑都不记', async () => {
    const { server, project, selection, id } = await setup();
    const draft = await createIssue(server, project.id, selection);
    const before = (await server.api.get('/api/agent-presets')).body;
    server.clock.advance(1000);
    expect((await server.api.patchCurrentIssue(`/api/issues/${draft.id}`, { title: '改标题', ...selection })).status).toBe(200);
    expect((await server.api.get('/api/agent-presets')).body).toEqual(before);
    expect((await server.api.patchCurrentIssue(`/api/issues/${draft.id}`, { autoReview: true })).status).toBe(200);
    const changed = (await server.api.get('/api/agent-presets')).body;
    expect(changed.presets[0].usedAt).toBe(server.clock.now().toISOString());
    server.clock.advance(1000);
    await createIssue(server, project.id, { ...selection, effort: null });
    expect((await server.api.get('/api/agent-presets')).body).toEqual(changed);
    await server.api.delete(`/api/agent-presets/${id}`);
    await createIssue(server, project.id, selection);
    expect((await server.api.post(`/api/agent-presets/${id}/restore`)).body).toEqual(changed);
  });

  it('写入 preset 后的创建失败会回滚 Issue、上次选择和使用记录', async () => {
    const { server, project, selection } = await setup();
    const before = (await server.api.get('/api/agent-presets')).body;
    const choices = (await server.api.get(PATH)).body;
    // recordActivity is after rememberChoices/markPresetUsed inside the creation transaction.
    server.runtime.db.$client.exec(`CREATE TRIGGER fail_created_activity BEFORE INSERT ON issue_activities
      WHEN NEW.kind = 'created' BEGIN SELECT RAISE(ABORT, 'test creation failure'); END`);
    const response = await server.api.post(`/api/projects/${project.id}/issues`, {
      title: '失败',
      description: '',
      workspace: 'main',
      ...selection,
    });
    expect(response.status).toBe(500);
    expect((await server.api.get('/api/agent-presets')).body).toEqual(before);
    expect((await server.api.get(PATH)).body).toEqual(choices);
    expect(server.runtime.db.$client.prepare('SELECT count(*) AS n FROM issues').get()!.n).toBe(0);
  });
});

// The web's defaultExecution returns the remembered selection unchanged; IssueForm spreads it into the request.
// Cover both a named effort and a preset with no effort, without calling the separate /use endpoint.
for (const effort of ['xhigh', null]) {
  it(`原样提交上次新建的默认值（effort=${effort}），再换另一个 preset：顺序随保存更新`, async () => {
    const server = await startTestServer();
    await server.connectDispatcher();
    server.clock.freeze();
    const project = await createProject(server);
    const selection = { agent: 'claude', model: 'claude-opus-5-5', effort };
    await createIssue(server, project.id, selection);
    const first = await server.api.post('/api/agent-presets', { ...selection, modelName: 'Opus 5.5' });
    const firstId = first.body.presets[0].id;
    const secondSelection = { ...selection, effort: 'high' };
    const second = await server.api.post('/api/agent-presets', { ...secondSelection, modelName: 'Opus 5.5' });
    const secondId = second.body.presets[0].id;
    expect(second.body.presets.map((p: { id: string }) => p.id)).toEqual([secondId, firstId]);
    const { choices } = (await server.api.get(PATH)).body;
    expect(choices).toMatchObject(selection);
    server.clock.advance(1000);
    await createIssue(server, project.id, choices);
    const firstUse = (await server.api.get('/api/agent-presets')).body;
    expect(firstUse.presets.map((p: { id: string }) => p.id)).toEqual([firstId, secondId]);
    expect(firstUse.presets[0].usedAt).toBe(server.clock.now().toISOString());
    server.clock.advance(1000);
    await createIssue(server, project.id, secondSelection);
    const secondUse = (await server.api.get('/api/agent-presets')).body;
    expect(secondUse.presets.map((p: { id: string }) => p.id)).toEqual([secondId, firstId]);
    expect(secondUse.lastUsedId).toBe(secondId);
    expect(secondUse.presets[0].usedAt).toBe(server.clock.now().toISOString());
    expect(secondUse.presets[1].usedAt).toBe(firstUse.presets[0].usedAt);
  });
}
