import { appliedReport } from './support/applied-report.ts';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { claudeRuntimeSettings, sessions } from '../src/db/schema.ts';
import type { FakeDispatcher } from './support/fake-dispatcher.ts';
import {
  type IssueInput,
  type TestServer,
  agentEnvOf,
  createIssue,
  createProject,
  getIssue,
  startSession,
  startTestServer,
  waitFor,
} from './support/harness.ts';
import { given, issueService, runEngine, startedBy } from './support/engine.ts';
import { killDispatcher } from './support/restart.ts';
import { emitPlan, planVersionPath } from './support/plans.ts';

// Claude 运行方式 (kb/plans/2026-11-03-claude-runtime-settings.md): the account's default on the
// Agents page, an issue's override of some items, and the full snapshot each new Claude session keeps
// and sends to the dispatcher in session.start (protocol v11) on every start, retry and resume.

const PATH = '/api/claude-runtime-settings';

/** PRD 1: as lean as the user's terminal tuning note (4.1 for the list). */
const BUILT_IN = {
  artifact: 'off',
  claudeAiSkills: false,
  claudeAiPlugins: false,
  gitInstructions: false,
  manualOnlySkills: [
    'code-review',
    'simplify',
    'security-review',
    'init',
    'fewer-permission-prompts',
    'loop',
    'schedule',
    'keybindings-help',
    'run',
    'plugin-authoring',
    'herdr',
    'herdr-coordinator',
  ],
};
const ARTIFACT_ON = { ...BUILT_IN, artifact: 'on' };
const CODEX = { agent: 'codex', model: 'gpt-6.1-sol' } as const;
const NEXT = {
  name: 'rework',
  goal: '返工',
  templateId: 'blank',
  prompt: '再改一遍。',
  agent: 'claude',
  model: 'claude-opus-5-5',
  interrupt: true,
};

type Input = IssueInput & { claudeRuntimeOverride?: unknown; autoReview?: boolean };

function stopsSessions(dispatcher: FakeDispatcher): void {
  dispatcher.on('session.stop', (c) => {
    dispatcher.emit('event.session.ended.stopped', { sessionId: c.payload.sessionId });
    return { kind: 'result', name: c.name, ok: true, payload: {} };
  });
}

async function running(input: Input = {}) {
  const server = await startTestServer();
  const dispatcher = await server.connectDispatcher();
  stopsSessions(dispatcher);
  return { server, ...(await startSession(server, input as IssueInput, dispatcher)) };
}

/** The newest session.start the dispatcher was sent for the session. */
function lastStart(dispatcher: FakeDispatcher, sessionId: string) {
  return dispatcher.commandsNamed('session.start').findLast((c) => c.payload.sessionId === sessionId)!;
}

async function sessionOf(server: TestServer, sessionId: string): Promise<any> {
  return (await server.api.get(`/api/sessions/${sessionId}`)).body.session;
}

function row(server: TestServer, sessionId: string) {
  return server.runtime.db.select().from(sessions).where(eq(sessions.id, sessionId)).get()!;
}

async function emit(
  dispatcher: FakeDispatcher,
  name: string,
  sessionId: string,
  overrides: Record<string, unknown> = {},
) {
  const event = dispatcher.emit(name, { sessionId, ...overrides } as never);
  await dispatcher.waitForAck(sessionId, event.seq);
}

/** Changes what new sessions run with, either on the account or on the issue: Artifact all on. */
const change = {
  issue: (server: TestServer, issueId: string, override: Record<string, unknown> = { artifact: 'on' }) =>
    server.api.patchCurrentIssue(`/api/issues/${issueId}`, { claudeRuntimeOverride: override }),
  account: (server: TestServer, _issueId: string, override: Record<string, unknown> = { artifact: 'on' }) =>
    server.api.put(PATH, { settings: { ...BUILT_IN, ...override } }),
};

describe('账号默认：GET / PUT /api/claude-runtime-settings', () => {
  it('从没保存过：返回内置默认，标明不是自己改的', async () => {
    const server = await startTestServer();
    const response = await server.api.get(PATH);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ settings: BUILT_IN, builtIn: BUILT_IN, customized: false, updatedAt: null });
    expect((await server.anonymous().get(PATH)).status).toBe(401);
  });

  it('保存后读回一样，带修改时间；null 删掉那一行，回到内置默认', async () => {
    const server = await startTestServer();
    const mine = {
      artifact: 'design_skills',
      claudeAiSkills: true,
      claudeAiPlugins: false,
      gitInstructions: true,
      manualOnlySkills: ['dataviz', 'anthropic-skills:docx', 'loop'],
    };
    const saved = await server.api.put(PATH, { settings: mine });
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({ settings: mine, builtIn: BUILT_IN, customized: true, updatedAt: expect.any(String) });
    expect((await server.api.get(PATH)).body).toEqual(saved.body);

    server.clock.advance(1000);
    const again = await server.api.put(PATH, { settings: { ...mine, manualOnlySkills: [] } });
    expect(again.body.settings.manualOnlySkills).toEqual([]);
    expect(again.body.updatedAt > saved.body.updatedAt).toBe(true);

    const reset = await server.api.put(PATH, { settings: null });
    expect(reset.body).toEqual({ settings: BUILT_IN, builtIn: BUILT_IN, customized: false, updatedAt: null });
    expect(server.runtime.db.select().from(claudeRuntimeSettings).all()).toEqual([]);
  });

  it.each([
    ['名字不合法', { manualOnlySkills: ['bad name'] }],
    ['名字以符号开头', { manualOnlySkills: ['-loop'] }],
    ['两个插件前缀', { manualOnlySkills: ['a:b:c'] }],
    ['名字为空', { manualOnlySkills: [''] }],
    ['名字超过 128 个字符', { manualOnlySkills: ['a'.repeat(129)] }],
    ['超过 100 个', { manualOnlySkills: Array.from({ length: 101 }, (_, i) => `skill-${i}`) }],
    ['名字重复', { manualOnlySkills: ['loop', 'dataviz', 'loop'] }],
    ['Artifact 的取值未知', { artifact: 'half' }],
    ['开关不是布尔值', { gitInstructions: 'yes' }],
    ['多了一项', { compactAt: 0.8 }],
  ])('%s：400，什么都不保存', async (_, change) => {
    const server = await startTestServer();
    const response = await server.api.put(PATH, { settings: { ...BUILT_IN, ...change } });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('invalid_request');
    expect((await server.api.get(PATH)).body.customized).toBe(false);
  });

  it('少一项也是 400：保存的总是完整的五项', async () => {
    const server = await startTestServer();
    const { gitInstructions: _, ...partial } = BUILT_IN;
    expect((await server.api.put(PATH, { settings: partial })).status).toBe(400);
    expect((await server.api.put(PATH, {})).status).toBe(400);
  });

  it('名字可以带插件前缀，128 个字符、100 个都可以', async () => {
    const server = await startTestServer();
    const names = Array.from({ length: 99 }, (_, i) => `plugin-${i}:skill.v${i}_x`);
    const response = await server.api.put(PATH, {
      settings: { ...BUILT_IN, manualOnlySkills: [...names, 'a'.repeat(128)] },
    });
    expect(response.status).toBe(200);
    expect(response.body.settings.manualOnlySkills).toHaveLength(100);
  });
});

describe('Issue 的覆盖', () => {
  it('不带覆盖就是 null；和当时账号默认相同的项不记，全都相同存 null', async () => {
    const server = await startTestServer();
    await server.connectDispatcher();
    const project = await createProject(server);
    expect((await createIssue(server, project.id)).run.claudeRuntimeOverride).toBeNull();
    const same = await createIssue(server, project.id, {
      claudeRuntimeOverride: { artifact: 'off', gitInstructions: false },
    } as Input);
    expect(same.run.claudeRuntimeOverride).toBeNull();
    const empty = await createIssue(server, project.id, { claudeRuntimeOverride: {} } as Input);
    expect(empty.run.claudeRuntimeOverride).toBeNull();
    const mixed = await createIssue(server, project.id, {
      claudeRuntimeOverride: { artifact: 'on', claudeAiSkills: false, gitInstructions: true },
    } as Input);
    expect(mixed.run.claudeRuntimeOverride).toEqual({ artifact: 'on', gitInstructions: true });
  });

  it('按保存时的账号默认比较；之后账号默认变了，没记下的项跟着变', async () => {
    const server = await running();
    expect((await change.account(server.server, '', { artifact: 'on' })).status).toBe(200);
    // Planning: it starts beside the running issue, which holds the main branch.
    const issue = await createIssue(server.server, server.project.id, {
      claudeRuntimeOverride: { artifact: 'on', gitInstructions: true },
      planMode: true,
    } as Input);
    expect(issue.run.claudeRuntimeOverride).toEqual({ gitInstructions: true });

    expect((await server.server.api.put(PATH, { settings: null })).status).toBe(200);
    const started = await startedBy(server.server, server.server.api.post(`/api/issues/${issue.id}/start`, {}));
    expect(started.body.startError).toBeNull();
    const sessionId = started.body.issue.run.session.id;
    expect(lastStart(server.dispatcher, sessionId).payload.claudeRuntime).toEqual({
      ...BUILT_IN,
      gitInstructions: true,
    });
  });

  it('清单在 Issue 上只能整体关掉：只接受 []；账号清单本来就空时 [] 不算覆盖', async () => {
    const server = await startTestServer();
    await server.connectDispatcher();
    const project = await createProject(server);
    const off = await createIssue(server, project.id, { claudeRuntimeOverride: { manualOnlySkills: [] } } as Input);
    expect(off.run.claudeRuntimeOverride).toEqual({ manualOnlySkills: [] });
    const refused = await server.api.post(`/api/projects/${project.id}/issues`, {
      title: '清单',
      description: '只隐藏一个',
      workspace: 'main',
      claudeRuntimeOverride: { manualOnlySkills: ['loop'] },
    });
    expect(refused.status).toBe(400);
    expect(
      (await server.api.patchCurrentIssue(`/api/issues/${off.id}`, { claudeRuntimeOverride: { manualOnlySkills: ['loop'] } }))
        .status,
    ).toBe(400);

    expect((await server.api.put(PATH, { settings: { ...BUILT_IN, manualOnlySkills: [] } })).status).toBe(200);
    const same = await createIssue(server, project.id, { claudeRuntimeOverride: { manualOnlySkills: [] } } as Input);
    expect(same.run.claudeRuntimeOverride).toBeNull();
  });

  it.each([
    ['未知的项', { compactAt: 0.8 }],
    ['Artifact 取值未知', { artifact: 'half' }],
    ['开关不是布尔值', { claudeAiSkills: 'on' }],
    ['不是对象', 'on'],
  ])('%s：创建和修改都是 400', async (_, override) => {
    const server = await startTestServer();
    await server.connectDispatcher();
    const project = await createProject(server);
    const created = await server.api.post(`/api/projects/${project.id}/issues`, {
      title: '覆盖',
      description: '不合法',
      workspace: 'main',
      claudeRuntimeOverride: override,
    });
    expect(created.status).toBe(400);
    const issue = await createIssue(server, project.id);
    expect((await server.api.patchCurrentIssue(`/api/issues/${issue.id}`, { claudeRuntimeOverride: override })).status).toBe(400);
  });

  it('草稿和已启动的 Issue 都能改覆盖，只记差异；null 清空；不记 edited 活动', async () => {
    const { server, issue } = await running();
    const path = `/api/issues/${issue.id}`;
    const patched = await server.api.patchCurrentIssue(path, {
      claudeRuntimeOverride: { artifact: 'design_skills', claudeAiPlugins: false },
    });
    expect(patched.status).toBe(200);
    expect(patched.body.issue.run.claudeRuntimeOverride).toEqual({ artifact: 'design_skills' });
    expect(
      (await server.api.patchCurrentIssue(path, { claudeRuntimeOverride: { artifact: 'off' } })).body.issue.run.claudeRuntimeOverride,
    ).toBeNull();
    expect(
      (await server.api.patchCurrentIssue(path, { claudeRuntimeOverride: { gitInstructions: true } })).body.issue
        .run.claudeRuntimeOverride,
    ).toEqual({ gitInstructions: true });
    // Saving other settings leaves the override as it is.
    expect((await server.api.patchCurrentIssue(path, { autoReview: true })).body.issue.run.claudeRuntimeOverride).toEqual({
      gitInstructions: true,
    });
    expect((await server.api.patchCurrentIssue(path, { claudeRuntimeOverride: null })).body.issue.run.claudeRuntimeOverride).toBeNull();
    const activities = (await server.api.get(`${path}/activities`)).body.activities as any[];
    expect(activities.filter((activity) => activity.kind === 'edited')).toEqual([]);

    const project = await createProject(server, '/Users/me/Code/other');
    const draft = await createIssue(server, project.id);
    const drafted = await server.api.patchCurrentIssue(`/api/issues/${draft.id}`, {
      claudeRuntimeOverride: { claudeAiSkills: true },
    });
    expect(drafted.body.issue.run.claudeRuntimeOverride).toEqual({ claudeAiSkills: true });
    expect((await getIssue(server, draft.id)).run.claudeRuntimeOverride).toEqual({ claudeAiSkills: true });
  });
});

describe('会话的快照', () => {
  it('默认新 Claude 会话把 herdr 两项存入快照并发给 Dispatcher', async () => {
    const { server, dispatcher, sessionId } = await running();
    const expected = expect.arrayContaining(['herdr', 'herdr-coordinator']);
    expect(row(server, sessionId).claudeRuntime?.manualOnlySkills).toEqual(expected);
    expect(lastStart(dispatcher, sessionId).payload.claudeRuntime?.manualOnlySkills).toEqual(expected);
  });

  it('覆盖为全开的 Issue：会话快照和 session.start 都是 on；同时另一个 Issue 的会话是 off', async () => {
    const { server, dispatcher, issue, sessionId, project } = await running({
      claudeRuntimeOverride: { artifact: 'on' },
    } as Input);
    expect(issue.run.claudeRuntimeOverride).toEqual({ artifact: 'on' });
    expect(lastStart(dispatcher, sessionId).payload.claudeRuntime).toEqual(ARTIFACT_ON);
    expect((await sessionOf(server, sessionId)).claudeRuntime).toEqual(ARTIFACT_ON);
    expect((await getIssue(server, issue.id)).run.session.claudeRuntime).toEqual(ARTIFACT_ON);

    // Planning: it starts beside the first, which holds the main branch.
    const other = await startedBy(server, createIssue(server, project.id, { start: true, planMode: true }));
    expect(lastStart(dispatcher, other.run.session.id).payload.claudeRuntime).toEqual(BUILT_IN);
    expect(other.run.session.claudeRuntime).toEqual(BUILT_IN);
  });

  it('清单覆盖为不隐藏：会话的清单是空的，其余照账号默认', async () => {
    const { dispatcher, sessionId } = await running({ claudeRuntimeOverride: { manualOnlySkills: [] } } as Input);
    expect(lastStart(dispatcher, sessionId).payload.claudeRuntime).toEqual({ ...BUILT_IN, manualOnlySkills: [] });
  });

  it.each(['issue', 'account'] as const)(
    '启动后改%s：执行 plan 的会话按当时的设置重新合成，不沿用规划会话的',
    async (where) => {
      const { server, dispatcher, issue, sessionId } = await running({ planMode: true });
      expect(lastStart(dispatcher, sessionId).payload.claudeRuntime).toEqual(BUILT_IN);
      emitPlan(dispatcher, sessionId);
      await dispatcher.waitForAck(sessionId, 2);
      expect((await change[where](server, issue.id)).status).toBe(200);

      const executed = await startedBy(server, server.api.post(`${await planVersionPath(server, issue.id)}/execute`, {}));
      expect(executed.status).toBe(200);
      const execution = executed.body.issue.run.session;
      expect(execution.id).not.toBe(sessionId);
      expect(lastStart(dispatcher, execution.id).payload.claudeRuntime).toEqual(ARTIFACT_ON);
      expect(execution.claudeRuntime).toEqual(ARTIFACT_ON);
      expect((await sessionOf(server, sessionId)).claudeRuntime).toEqual(BUILT_IN);
    },
  );

  it.each(['issue', 'account'] as const)('启动后改%s：新建的会话用新值，旧会话恢复时仍用原快照', async (where) => {
    const { server, dispatcher, issue, sessionId } = await running();
    expect((await change[where](server, issue.id)).status).toBe(200);

    const created = await startedBy(server, server.api.post(`/api/issues/${issue.id}/sessions`, NEXT));
    expect(created.body.startError).toBeNull();
    const next = created.body.issue.run.session.id;
    expect(lastStart(dispatcher, next).payload.claudeRuntime).toEqual(ARTIFACT_ON);

    // The older session, stopped when the new one took over, goes on with what it was made with.
    await waitFor(async () => (await sessionOf(server, sessionId)).canResume, 'old session resumable');
    const resumed = await startedBy(server, server.api.post(`/api/sessions/${sessionId}/resume`, { text: '接着改。' }));
    expect(resumed.body.startError).toBeNull();
    const start = lastStart(dispatcher, sessionId);
    expect(start.payload.resume).toBeDefined();
    expect(start.payload.claudeRuntime).toEqual(BUILT_IN);
  });

  it.each(['issue', 'account'] as const)('启动失败后改%s：重试发出原快照', async (where) => {
    const server = await startTestServer();
    const dispatcher = await server.connectDispatcher();
    dispatcher.replyWith('session.start', 'result.session.start.error');
    const project = await createProject(server);
    const issue = await createIssue(server, project.id, { start: true });
    expect(issue.run.status).toBe('error');
    const sessionId = issue.run.session.id;
    expect((await change[where](server, issue.id)).status).toBe(200);

    dispatcher.replyWith('session.start', 'result.session.start.ok');
    const retried = await startedBy(server, server.api.post(`/api/issues/${issue.id}/start`, {}));
    expect(retried.body.startError).toBeNull();
    expect(retried.body.issue.run.session.id).toBe(sessionId);
    expect(dispatcher.commandsNamed('session.start').map((c) => c.payload.claudeRuntime)).toEqual([BUILT_IN, BUILT_IN]);
    expect(row(server, sessionId).claudeRuntime).toEqual(BUILT_IN);
  });

  it.each(['issue', 'account'] as const)('改%s之后 Dispatcher 重启：自动恢复的会话仍用原快照', async (where) => {
    const { server, dispatcher, issue, sessionId } = await running();
    dispatcher.emitMessage(sessionId, {
      type: 'assistant',
      parent_tool_use_id: null,
      message: {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 'toolu_bash', name: 'Bash', input: { command: 'pnpm test' } }],
      },
    });
    await dispatcher.waitForAck(sessionId, 2);
    expect((await change[where](server, issue.id)).status).toBe(200);

    const reconnected = await killDispatcher(server, dispatcher, sessionId, 3);

    const start = await reconnected.waitForCommand('session.start');
    expect(start.payload).toMatchObject({ sessionId, resume: { agent: 'claude' } });
    expect(start.payload.claudeRuntime).toEqual(BUILT_IN);
    // The words it goes on with: in the start on the old way, given once it started on the device.
    reconnected.emit('event.session.started', { sessionId });
    await waitFor(() => reconnected.commandsNamed('session.send').some((c) => c.payload.sessionId === sessionId) || undefined, 'the words');
    expect(given(reconnected, sessionId).at(-1)?.text).toBe('Continue.');
  });


  it('执行用 Codex、验证用 Claude：Codex 会话没有快照、不发；验证会话按 Issue 的覆盖合成', async () => {
    const server = await startTestServer();
    const dispatcher = await server.connectDispatcher();
    stopsSessions(dispatcher);
    const project = await createProject(server);
    const issue = await startedBy(server, createIssue(server, project.id, {
      ...CODEX,
      verificationMode: 'auto' as const,
      verificationAgent: 'claude',
      verificationModel: 'claude-opus-5-5',
      claudeRuntimeOverride: { artifact: 'design_skills', gitInstructions: true },
      start: true,
    } as Input), dispatcher, { agentSessionId: 'root', cwd: project.path });
    const sessionId = issue.run.session.id;
    expect(issue.run.claudeRuntimeOverride).toEqual({ artifact: 'design_skills', gitInstructions: true });
    expect(lastStart(dispatcher, sessionId).payload).toMatchObject({ agent: 'codex' });
    expect(lastStart(dispatcher, sessionId).payload).not.toHaveProperty('claudeRuntime');
    expect(issue.run.session.claudeRuntime).toBeNull();
    expect(row(server, sessionId).claudeRuntime).toBeNull();

    for (const [method, params] of [
      ['turn/started', { turn: { id: 't1' } }],
      ['turn/completed', { turn: { id: 't1', status: 'completed' } }],
    ] as const) {
      const event = dispatcher.emitMessage(sessionId, { method, params: { threadId: 'root', ...params } });
      await dispatcher.waitForAck(sessionId, event.seq);
    }

    const { report } = appliedReport(server, sessionId, { development: 'done', verification: 'none', conclusion: '完成' });
    await startedBy(server, issueService(server).startFollowUp(sessionId, 'verification', report.id), dispatcher);
    const verification = await dispatcher.waitForCommand('session.start', 1);
    expect(verification.payload).toMatchObject({ agent: 'claude', model: 'claude-opus-5-5' });
    expect(verification.payload.claudeRuntime).toEqual({ ...BUILT_IN, artifact: 'design_skills', gitInstructions: true });
    expect(row(server, verification.payload.sessionId)).toMatchObject({
      source: 'verification',
      claudeRuntime: verification.payload.claudeRuntime,
    });
  });
});
