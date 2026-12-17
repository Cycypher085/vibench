import { startedBy } from './support/engine.ts';
import { BUILT_IN_CLAUDE_RUNTIME } from '../src/domain/claude-runtime.ts';
import { byEngine } from './support/differences.ts';
import { describe, expect, it } from '@vibench/test-kit';
import { startPayloadOf } from './support/engine.ts';
import { createIssue, createProject, getIssue, agentEnvOf, sessionNoteOf, startTestServer } from './support/harness.ts';
import { holdFirstPreflight } from './support/preflight.ts';
import { loadFixture } from './support/fixtures.ts';

async function setup() {
  const server = await startTestServer();
  const dispatcher = await server.connectDispatcher();
  const project = await createProject(server);
  return { server, dispatcher, project };
}

describe('创建 Issue（PRD 5.1）', () => {
  it('存为草稿时不启动会话', async () => {
    const { server, dispatcher, project } = await setup();

    const issue = await createIssue(server, project.id, {
      title: '登录接口',
      description: '给项目加上登录接口',
      planMode: true,
      workspace: 'worktree',
      extraRequirements: '密码错误 5 次后锁定 10 分钟',
    });

    expect(issue).toMatchObject({
      projectId: project.id,
      title: '登录接口',
      description: '给项目加上登录接口',
      dependsOn: [],
      run: { planMode: true, workspace: 'worktree', extraRequirements: '密码错误 5 次后锁定 10 分钟', status: 'draft', errorText: null, session: null },
    });
    expect(dispatcher.commandsNamed('session.start')).toEqual([]);
  });

  it('plan mode 默认不勾选，验收标准默认为空', async () => {
    const { server, project } = await setup();

    const issue = await createIssue(server, project.id);

    expect(issue.run).toMatchObject({ planMode: false, extraRequirements: null });
  });

  it('description 首尾的空白原样保存', async () => {
    const { server, project } = await setup();

    const issue = await createIssue(server, project.id, { description: '\n  给项目加上登录接口  \n' });

    expect((await getIssue(server, issue.id)).description).toBe('\n  给项目加上登录接口  \n');
  });

  it.each([
    ['缺少标题', { title: undefined }],
    ['标题为空', { title: '' }],
    ['description 为空又要启动', { description: '', start: true }],
    ['缺少工作区', { workspace: undefined }],
    ['工作区不是主分支或 worktree', { workspace: 'somewhere' }],
  ])('%s时拒绝创建', async (_label, fields) => {
    const { server, project } = await setup();

    const response = await server.api.post(`/api/projects/${project.id}/issues`, {
      title: '登录接口',
      description: '给项目加上登录接口',
      workspace: 'main',
      ...fields,
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('invalid_request');
  });

  it('项目的 Issue 列表按创建时间从新到旧排列', async () => {
    const { server, project } = await setup();
    const first = await createIssue(server, project.id, { title: 'A' });
    server.clock.advance(1000);
    const second = await createIssue(server, project.id, { title: 'B' });

    const { body } = await server.api.get(`/api/projects/${project.id}/issues`);

    expect(body.issues.map((issue: any) => issue.id)).toEqual([second.id, first.id]);
  });

  it('草稿可以修改', async () => {
    const { server, project } = await setup();
    const issue = await createIssue(server, project.id);

    const response = await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, {
      description: '改过的内容 ',
      planMode: true,
      extraRequirements: '有测试',
    });

    expect(response.status).toBe(200);
    expect(response.body.issue).toMatchObject({
      title: '登录接口',
      description: '改过的内容 ',
      run: { planMode: true, extraRequirements: '有测试' },
    });
  });

  it('启动之后不能再修改', async () => {
    const { server, project } = await setup();
    const issue = await startedBy(server, createIssue(server, project.id, { start: true }));

    const response = await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { description: '改过的内容' });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('issue_not_editable');
  });
});

describe('Issue 依赖（PRD 5.1）', () => {
  it('依赖被保存下来；M1 启动时不检查依赖', async () => {
    const { server, dispatcher, project } = await setup();
    const a = await createIssue(server, project.id, { title: 'A' });

    const b = await startedBy(server, createIssue(server, project.id, { title: 'B', dependsOn: [a.id], start: true }));

    expect(b.dependsOn).toEqual([a.id]);
    expect(b.run.status).toBe('running');
    expect(dispatcher.commandsNamed('session.start')).toHaveLength(1);
  });

  it('不能依赖不存在的 Issue', async () => {
    const { server, project } = await setup();

    const response = await server.api.post(`/api/projects/${project.id}/issues`, {
      title: 'B',
      description: 'b',
      workspace: 'main',
      dependsOn: ['iss_missing'],
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('invalid_dependency');
  });

  it('不能依赖其他项目的 Issue', async () => {
    const { server, project } = await setup();
    const other = await createProject(server, '/Users/me/Code/other');
    const foreign = await createIssue(server, other.id);

    const response = await server.api.post(`/api/projects/${project.id}/issues`, {
      title: 'B',
      description: 'b',
      workspace: 'main',
      dependsOn: [foreign.id],
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('invalid_dependency');
  });

  it('不能依赖自己', async () => {
    const { server, project } = await setup();
    const a = await createIssue(server, project.id);

    const response = await server.api.patchCurrentIssue(`/api/issues/${a.id}`, { dependsOn: [a.id] });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('dependency_cycle');
  });

  it('不允许形成环', async () => {
    const { server, project } = await setup();
    const a = await createIssue(server, project.id, { title: 'A' });
    const b = await createIssue(server, project.id, { title: 'B', dependsOn: [a.id] });
    const c = await createIssue(server, project.id, { title: 'C', dependsOn: [b.id] });

    const response = await server.api.patchCurrentIssue(`/api/issues/${a.id}`, { dependsOn: [c.id] });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('dependency_cycle');
    expect((await getIssue(server, a.id)).dependsOn).toEqual([]);
  });
});

describe('发送内容的预览（PRD 5.2）', () => {
  it('创建之前就能预览', async () => {
    const { server } = await setup();

    const response = await server.api.post('/api/issues/preview', {
      description: '给项目加上登录接口',
      extraRequirements: '密码错误 5 次后锁定 10 分钟',
    });

    expect(response.status).toBe(200);
    expect(response.body.text).toBe('给项目加上登录接口');
  });

  it('勾选 plan mode 不改变预览的内容', async () => {
    const { server } = await setup();

    const response = await server.api.post('/api/issues/preview', { description: '做个计划', initialKind: 'planning' });

    expect(response.body.text).toBe('做个计划');
  });

  it('已保存的 Issue 也能预览', async () => {
    const { server, project } = await setup();
    const issue = await createIssue(server, project.id, { description: ' a ', extraRequirements: 'b' });

    const response = await server.api.get(`/api/issues/${issue.id}/preview`);

    expect(response.body.text).toBe(' a ');
  });
});

describe('启动 Issue：Claude Code 收到的内容', () => {
  it('Dispatcher 退出期间拒绝启动，保存错误且不留下 starting 或 running 会话', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await createIssue(server, project.id, { agent: 'codex', model: 'gpt-6.1-sol', effort: 'low' });
    dispatcher.on('session.start', command => ({
      kind: 'result', id: command.id, name: command.name, ok: false,
      error: { code: 'shutting_down', message: 'dispatcher is shutting down' },
    }));
    const result = await server.api.post(`/api/issues/${issue.id}/start`);
    // The device keeps the start the Dispatcher refused while shutting down and sends it again on the next one.
    if (byEngine('start-resent-after-restart', { legacy: true, device: false })) {
      expect(result.body.startError).toMatchObject({ code: 'shutting_down' });
      expect((await getIssue(server, issue.id))).toMatchObject({
        status: 'error', session: { status: 'failed', busy: false, errorMessage: 'dispatcher is shutting down' },
      });
    } else {
      expect(result.body.startError).toBeNull();
      expect((await getIssue(server, issue.id)).run).toMatchObject({ status: 'running', session: { status: 'starting' } });
    }
  });
  it('S1 未填验收标准时，发送内容与 description 一字不差', async () => {
    const { server, dispatcher, project } = await setup();
    const description = '  给项目加上登录接口。\n\n注意：保留 `空白` 和换行\n';

    const issue = await startedBy(server, createIssue(server, project.id, { description, start: true }));

    await dispatcher.waitForCommand('session.start');
    // firstSeq: the device's numbering of the run's events, for its runner; nothing the Agent gets.
    const { firstSeq: _firstSeq, ...payload } = startPayloadOf(dispatcher);
    expect(payload).toEqual({
      sessionId: issue.run.session.id,
      agent: 'claude',
      model: 'claude-opus-5-5', effort: 'high',
      permissions: 'full',
      cwd: '/Users/me/Code/demo',
      systemAppend: await sessionNoteOf(server, issue.run.session.id),
      env: agentEnvOf(server, issue.run.session.id),
      claudeRuntime: BUILT_IN_CLAUDE_RUNTIME,
      prompt: description,
      planMode: false,
    });
  });

  it('S2 勾选 plan mode 时，发送内容与未勾选时相同，会话以 plan mode 启动', async () => {
    const { server, dispatcher, project } = await setup();

    await startedBy(server, createIssue(server, project.id, { description: '给项目加上登录接口', planMode: true, start: true }));

    await dispatcher.waitForCommand('session.start');
    expect(startPayloadOf(dispatcher).prompt).toBe('给项目加上登录接口');
    expect(startPayloadOf(dispatcher).planMode).toBe(true);
  });

  it('填写额外验收要求时，发送内容仍只有 description，与预览一致', async () => {
    const { server, dispatcher, project } = await setup();
    const fields = { description: '给项目加上登录接口', extraRequirements: '密码错误 5 次后锁定 10 分钟\n有测试' };
    const preview = await server.api.post('/api/issues/preview', fields);

    const issue = await startedBy(server, createIssue(server, project.id, { ...fields, start: true }));

    await dispatcher.waitForCommand('session.start');
    const { prompt } = startPayloadOf(dispatcher);
    expect(prompt).toBe('给项目加上登录接口');
    expect(prompt).toBe(preview.body.text);
    expect((await server.api.get(`/api/issues/${issue.id}/preview`)).body.text).toBe(prompt);
  });

  it('草稿可以稍后启动，发送的是修改后的内容', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await createIssue(server, project.id, { description: '旧内容' });
    await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { description: '新内容' });

    const response = await startedBy(server, server.api.post(`/api/issues/${issue.id}/start`));

    expect(response.status).toBe(200);
    expect(response.body.startError).toBeNull();
    expect(response.body.issue.run.status).toBe('running');
    await dispatcher.waitForCommand('session.start');
    expect(startPayloadOf(dispatcher).prompt).toBe('新内容');
  });

  it('工作区选 worktree 的 Issue 在新建的 worktree 里启动（详见 worktree-start.test.ts）', async () => {
    const { server, dispatcher, project } = await setup();

    await startedBy(server, createIssue(server, project.id, { workspace: 'worktree', start: true }));

    const created = loadFixture<{ payload: { path: string } }>('result.worktree.create.ok').payload;
    expect((await dispatcher.waitForCommand('session.start')).payload.cwd).toBe(created.path);
    expect(dispatcher.commandsNamed('worktree.create')).toHaveLength(1);
  });

  it('已经在运行的 Issue 不能再次启动', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await startedBy(server, createIssue(server, project.id, { start: true }));

    const response = await server.api.post(`/api/issues/${issue.id}/start`);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('issue_not_startable');
    expect(dispatcher.commandsNamed('session.start')).toHaveLength(1);
  });

  it('同一个 Issue 正在启动（检查 Agent 配置）时再启动一次：409，只发出一个 session.start', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await createIssue(server, project.id);
    const held = holdFirstPreflight();
    try {
      const first = startedBy(server, server.api.post(`/api/issues/${issue.id}/start`));
      await held.entered;

      const second = await server.api.post(`/api/issues/${issue.id}/start`);

      expect(second.status).toBe(409);
      expect(second.body.error).toMatchObject({ code: 'issue_not_startable', message: '正在启动，请稍后' });
      held.release();
      expect((await first).body.startError).toBeNull();
      expect(dispatcher.commandsNamed('session.start')).toHaveLength(1);
    } finally {
      held.restore();
    }
  });

  it('检查 Agent 配置期间 Issue 被修改：409，不启动，发出的不会是旧内容', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await createIssue(server, project.id);
    const held = holdFirstPreflight();
    try {
      const starting = server.api.post(`/api/issues/${issue.id}/start`);
      await held.entered;
      await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { description: '改过的内容' });
      held.release();

      const response = await starting;

      expect(response.status).toBe(409);
      expect(response.body.error).toMatchObject({ code: 'issue_not_startable', message: 'Issue 已更新，请重新启动' });
      expect(dispatcher.commandsNamed('session.start')).toEqual([]);
      expect((await getIssue(server, issue.id)).run).toMatchObject({ status: 'draft', session: null });
    } finally {
      held.restore();
    }
  });

  it('Dispatcher 不在线时启动失败，Issue 仍是草稿', async () => {
    const { server, dispatcher, project } = await setup();
    await dispatcher.close();

    const response = await server.api.post(`/api/projects/${project.id}/issues`, {
      title: '登录接口',
      description: '给项目加上登录接口',
      workspace: 'main',
      start: true,
    });

    expect(response.status).toBe(201);
    expect(response.body.startError).toMatchObject({ code: 'dispatcher_offline' });
    expect(response.body.issue.run).toMatchObject({ status: 'draft', session: null });
  });
});
