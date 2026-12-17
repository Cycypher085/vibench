import { BASE, worktreePath, makesWorktrees, insertWorktree } from './support/worktrees.ts';
import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import type { Hello } from '@vibench/protocol';
import type { WebEvent } from '../src/bus.ts';
import { issueWorktrees, issueRuns, sessions } from '../src/db/schema.ts';
import { CATALOG, composePlacementNote, systemAppend } from '@vibench/prompts';
import type { FakeDispatcher } from './support/fake-dispatcher.ts';
import { loadFixture } from './support/fixtures.ts';
import { type TestServer, createIssue, createProject, getIssue, startTestServer, waitFor } from './support/harness.ts';
import { emitPlan, planVersionPath } from './support/plans.ts';
import { firstGiven, settles, startPayloadOf, startedBy, startedThere } from './support/engine.ts';

// Behaviour of worktree issues up to their sessions running: the worktree made on the first
// start, the sessions placed in it, the device rule, and looking at the worktree afterwards
// (kb/plans/2026-10-22-worktree-issues.md, 测试与验证 rows 1–6 and 8).

const STATUS = loadFixture<{ payload: Record<string, unknown> }>('result.worktree.status.ok').payload;
function statusReply(c: { name: string }, changes: Record<string, unknown> = {}) {
  return { kind: 'result', name: c.name, ok: true, payload: { ...STATUS, ...changes } };
}

async function setup() {
  const server = await startTestServer();
  const dispatcher = await server.connectDispatcher();
  makesWorktrees(dispatcher);
  const project = await createProject(server);
  const pushes: WebEvent[] = [];
  server.runtime.bus.subscribe((event) => pushes.push(event));
  return { server, dispatcher, project, db: server.runtime.db, pushes };
}

/** A second device, connected after the project was added (adding one with two devices needs a choice). */
async function connectSubDevice(server: TestServer): Promise<FakeDispatcher> {
  const hello = loadFixture<Hello>('hello');
  return server.connectDispatcher({
    hello: { dispatcher: { ...hello.dispatcher, id: 'dsp_sub', home: '/Users/sub' } },
  });
}

async function createWorktreeIssue(server: TestServer, projectId: string, input: Record<string, unknown> = {}) {
  const response = await server.api.post(`/api/projects/${projectId}/issues`, {
    title: '登录接口',
    description: '给项目加上登录接口',
    workspace: 'worktree',
    ...input,
  });
  return response;
}

async function startWorktreeIssue(server: TestServer, projectId: string, input: Record<string, unknown> = {}) {
  const response = await startedBy(server, createWorktreeIssue(server, projectId, { ...input, start: true }));
  expect(response.status).toBe(201);
  expect(response.body.startError).toBeNull();
  return response.body.issue;
}

describe('第一次启动建 worktree', () => {
  it('先发 worktree.create，会话在返回的目录里启动，表里记下目标分支', async () => {
    const { server, dispatcher, project, db } = await setup();
    const issue = await startWorktreeIssue(server, project.id);
    const branch = issue.run.taskBranch;

    expect(dispatcher.commandsNamed('worktree.create').map((c) => c.payload)).toEqual([
      { repoPath: project.path, branch, mode: 'new' },
    ]);
    const names = dispatcher.commands.map((c) => c.name);
    expect(names.indexOf('worktree.create')).toBeLessThan(names.indexOf('session.start'));
    const start = dispatcher.commandsNamed('session.start')[0]!;
    expect(start.payload.cwd).toBe(worktreePath(branch));
    expect((await firstGiven(dispatcher, issue.run.session.id)).text).toBe('给项目加上登录接口');

    expect(db.select().from(issueWorktrees).all()).toEqual([
      expect.objectContaining({
        issueId: issue.id,
        deviceId: project.deviceId,
        path: worktreePath(branch),
        branch,
        target: 'main',
        baseCommit: BASE,
        recycledAt: null,
      }),
    ]);
    expect(db.select().from(sessions).get()!.cwd).toBe(worktreePath(branch));
    expect(issue.run.worktree).toMatchObject({
      path: worktreePath(branch),
      branch,
      target: 'main',
      baseCommit: BASE,
      deviceId: project.deviceId,
      state: 'active',
    });
    expect(issue.run.status).toBe('running');
  });

  it('两个 worktree Issue 各自在自己的目录里运行', async () => {
    const { server, dispatcher, project } = await setup();
    const first = await startWorktreeIssue(server, project.id);
    const second = await startWorktreeIssue(server, project.id);

    const cwds = dispatcher.commandsNamed('session.start').map((c) => c.payload.cwd);
    expect(cwds).toEqual([worktreePath(first.run.taskBranch), worktreePath(second.run.taskBranch)]);
    expect(new Set(cwds).size).toBe(2);
    expect(dispatcher.commandsNamed('worktree.create').map((c) => c.payload.branch)).toEqual([
      first.run.taskBranch,
      second.run.taskBranch,
    ]);
  });

  it('worktree 会话带 worktree 的系统说明，用户写的内容原样发送；主分支 Issue 不建 worktree、不带说明', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await startWorktreeIssue(server, project.id, { description: '  保留首尾空白\n ' });
    const branch = issue.run.taskBranch;
    const append = composePlacementNote({
      kind: 'worktree',
      path: worktreePath(branch),
      branch,
      target: 'main',
      projectPath: project.path,
    });

    const start = dispatcher.commandsNamed('session.start')[0]!;
    // The worktree instructions, then the session note (kb/docs/server-api.md, 会话说明).
    expect(start.payload.systemAppend).toBe(systemAppend({ placement: append, note: issue.run.session.sessionNote }));
    expect((await firstGiven(dispatcher, issue.run.session.id)).text).toBe('  保留首尾空白\n ');
    expect(issue.run.session.systemAppend).toBe(append);

    const main = await startedBy(server, createIssue(server, project.id, { start: true }));
    expect(main.run.worktree).toBeNull();
    expect(dispatcher.commandsNamed('worktree.create')).toHaveLength(1);
    expect(main.run.session.systemAppend).toBeNull();
    expect(dispatcher.commandsNamed('session.start')[1]!.payload.systemAppend).toBe(main.run.session.sessionNote);
    expect(dispatcher.commandsNamed('session.start')[1]!.payload.cwd).toBe(project.path);
  });

  it('系统说明逐字固定，路径里的空格和引号不会断开', () => {
    const context = {
      path: '/Users/me/.vibench/worktrees/my app/vibench-iss_test',
      branch: 'vibench/iss_test',
      target: 'main',
      projectPath: '/Users/me/Code/my "app"',
    };
    expect(composePlacementNote({ kind: 'worktree', ...context }) + '\n').toBe(
      readFileSync(new URL('./fixtures/worktree/append.txt', import.meta.url), 'utf8'),
    );
  });

  it('系统说明不许 cd 进项目目录、不许改它，只有合并会话的那一步合并例外，和合并提示词说的一样', () => {
    const append = composePlacementNote({
      kind: 'worktree',
      path: worktreePath('vibench/iss_test'),
      branch: 'vibench/iss_test',
      target: 'main',
      projectPath: '/Users/me/Code/demo',
    });
    expect(append).not.toContain('unless you are told to');
    expect(append).toContain('Do not `cd` into it');
    expect(append).toContain(
      'Do not modify it; the only exception is the merge itself, run by a merge session as its merge prompt says.',
    );
    expect(CATALOG.merge.content).toContain('Never `cd` into the project directory');
    expect(CATALOG.merge.content).toContain('Apart from the merge itself, never modify the project directory.');
  });

  it.each([
    {
      error: { code: 'worktree_no_target', message: 'HEAD is detached' },
      expected: {
        code: 'worktree_no_target',
        message: expect.stringContaining('目标分支'),
        detail: 'HEAD is detached',
      },
    },
    {
      error: { code: 'worktree_branch_exists', message: 'branch already exists: vibench/X' },
      expected: {
        code: 'worktree_branch_exists',
        message: expect.stringMatching(/vibench\/1.*vibench\/1-20.*占用.*终端/s),
        detail: 'branch already exists: vibench/X',
      },
    },
    {
      error: { code: 'worktree_path_exists', message: 'path exists: /Users/me/.vibench/worktrees/demo/x' },
      expected: {
        code: 'worktree_path_exists',
        message: expect.stringContaining('目录已被占用'),
        detail: 'path exists: /Users/me/.vibench/worktrees/demo/x',
      },
    },
    {
      error: { code: 'git_failed', message: 'git worktree add failed', detail: 'fatal: invalid reference: main' },
      expected: { code: 'git_failed', message: 'git worktree add failed', detail: 'fatal: invalid reference: main' },
    },
  ])(
    '建不成 worktree（$error.code）：作为 startError 返回，Issue 不变，处理之后可以再启动',
    async ({ error, expected }) => {
      const { server, dispatcher, project, db } = await setup();
      const draft = (await createWorktreeIssue(server, project.id)).body.issue;
      dispatcher.on('worktree.create', (c) => ({ kind: 'result', name: c.name, ok: false, error }));

      const failed = await server.api.post(`/api/issues/${draft.id}/start`);
      expect(failed.status).toBe(200);
      expect(failed.body.startError).toEqual(expected);
      if (error.code === 'worktree_branch_exists')
        expect(failed.body.startError.message).toContain(draft.run.taskBranch);
      expect(failed.body.issue.run).toMatchObject({ status: 'draft', session: null, worktree: null });
      expect(db.select().from(sessions).all()).toEqual([]);
      expect(db.select().from(issueWorktrees).all()).toEqual([]);
      expect(dispatcher.commandsNamed('session.start')).toHaveLength(0);

      makesWorktrees(dispatcher);
      const started = await startedBy(server, server.api.post(`/api/issues/${draft.id}/start`));
      expect(started.body.startError).toBeNull();
      expect(started.body.issue.run.worktree.path).toBe(worktreePath(draft.run.taskBranch));
    },
  );

  it('Dispatcher 不在线：不建 worktree，返回 dispatcher_offline', async () => {
    const { server, dispatcher, project, db } = await setup();
    const draft = (await createWorktreeIssue(server, project.id)).body.issue;
    await dispatcher.close();
    const response = await server.api.post(`/api/issues/${draft.id}/start`);
    expect(response.body.startError.code).toBe('dispatcher_offline');
    expect(db.select().from(issueWorktrees).all()).toEqual([]);
  });

  it('启动预检失败（模型不可用）时不建 worktree', async () => {
    const { server, dispatcher, project, db } = await setup();
    const draft = (await createWorktreeIssue(server, project.id, { model: 'no-such-model' })).body.issue;
    const response = await server.api.post(`/api/issues/${draft.id}/start`);
    expect(response.body.startError.code).toBe('model_unavailable');
    expect(dispatcher.commandsNamed('worktree.create')).toHaveLength(0);
    expect(db.select().from(issueWorktrees).all()).toEqual([]);
  });
});

describe('建好之后不再建', () => {
  it('启动失败后重试：不再建 worktree，沿用原来的目录和系统说明', async () => {
    const { server, dispatcher, project } = await setup();
    dispatcher.replyWith('session.start', 'result.session.start.error');
    const failed = (await createWorktreeIssue(server, project.id, { start: true })).body;
    expect(failed.issue.run.status).toBe('error');

    dispatcher.replyWith('session.start', 'result.session.start.ok');
    const retried = await startedBy(server, server.api.post(`/api/issues/${failed.issue.id}/start`));
    expect(retried.body.startError).toBeNull();
    expect(dispatcher.commandsNamed('worktree.create')).toHaveLength(1);
    const [first, second] = dispatcher.commandsNamed('session.start');
    expect(second!.payload.cwd).toBe(first!.payload.cwd);
    expect(second!.payload.systemAppend).toBe(first!.payload.systemAppend);
  });

  it('已经有 worktree、还没有会话：直接在里面启动', async () => {
    const { server, dispatcher, project } = await setup();
    const draft = (await createWorktreeIssue(server, project.id)).body.issue;
    insertWorktree(server, draft.id, project.deviceId);
    const response = await startedBy(server, server.api.post(`/api/issues/${draft.id}/start`));
    expect(response.body.startError).toBeNull();
    expect(dispatcher.commandsNamed('worktree.create')).toHaveLength(0);
    expect(dispatcher.commandsNamed('session.start')[0]!.payload.cwd).toBe(worktreePath(`vibench/${draft.id}`));
  });

  it.each([
    ['已回收', { recycledAt: '2026-10-22T10:00:00.000Z' }],
    [
      '观测到目录不在',
      {
        observation: {
          ...loadFixture<{ payload: Record<string, unknown> }>('result.worktree.status.missing').payload,
          checkedAt: '2026-10-22T10:00:00.000Z',
        },
      },
    ],
  ])('已经有 worktree 但目录不在（%s）：返回 worktree_missing，不启动', async (_name, changes) => {
    const { server, dispatcher, project, db } = await setup();
    const draft = (await createWorktreeIssue(server, project.id)).body.issue;
    insertWorktree(server, draft.id, project.deviceId, changes);
    const response = await server.api.post(`/api/issues/${draft.id}/start`);
    expect(response.body.startError.code).toBe('worktree_missing');
    expect(response.body.issue.run.status).toBe('draft');
    expect(dispatcher.commandsNamed('session.start')).toHaveLength(0);
    expect(db.select().from(sessions).all()).toEqual([]);
  });
});

describe('plan mode 与执行 plan', () => {
  const plan = '  # Exact plan\n\nKeep whitespace.\n ';

  async function planned() {
    const context = await setup();
    const { server, dispatcher, project } = context;
    const issue = await startWorktreeIssue(server, project.id, { planMode: true });
    const sessionId = issue.run.session.id;
    await startedThere(dispatcher, sessionId);
    emitPlan(dispatcher, sessionId, { input: { plan, planFilePath: '/plan.md' } });
    await dispatcher.waitForAck(sessionId, 2);
    dispatcher.on('session.stop', (c) => {
      dispatcher.emit('event.session.ended.stopped', { sessionId });
      return { kind: 'result', name: c.name, ok: true, payload: {} };
    });
    return { ...context, issue, sessionId, path: await planVersionPath(server, issue.id) };
  }

  it('规划和执行在同一个 worktree 里，执行会话也带 worktree 的说明，不再建 worktree', async () => {
    const { server, dispatcher, project, issue, path } = await planned();
    const branch = issue.run.taskBranch;
    const result = await startedBy(server, server.api.post(`${path}/execute`));
    expect(result.status).toBe(200);
    expect(result.body.startError).toBeNull();

    const [planning] = dispatcher.commandsNamed('session.start');
    const execution = { payload: startPayloadOf(dispatcher) };
    expect(planning!.payload.planMode).toBe(true);
    expect(execution!.payload.cwd).toBe(planning!.payload.cwd);
    expect(execution!.payload.cwd).toBe(worktreePath(branch));
    expect(execution!.payload.systemAppend).toBe(
      systemAppend({
        placement: composePlacementNote({
          kind: 'worktree',
          path: worktreePath(branch),
          branch,
          target: 'main',
          projectPath: project.path,
        }),
        note: result.body.issue.run.session.sessionNote,
      }),
    );
    expect(execution!.payload.prompt).toMatch(/^Implement the following plan:\n\n {2}# Exact plan/);
    expect(dispatcher.commandsNamed('worktree.create')).toHaveLength(1);
  });

  it('被接替的规划会话进程已停：发消息的提示是先恢复，不提 plan', async () => {
    const { server, sessionId, path } = await planned();
    expect((await startedBy(server, server.api.post(`${path}/execute`))).body.startError).toBeNull();
    const response = await server.api.post(`/api/sessions/${sessionId}/messages`, { text: 'hi' });
    expect(response.status).toBe(409);
    expect(response.body.error).toEqual({
      code: 'session_not_running',
      message: '会话不在运行，请先恢复',
    });
  });

  it('执行 plan 不能换到子设备：409 issue_device_locked，什么都不动', async () => {
    const { server, dispatcher, db, sessionId, path } = await planned();
    const sub = await connectSubDevice(server);
    const response = await server.api.post(`${path}/execute`, { deviceId: 'dsp_sub' });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('issue_device_locked');
    expect((await server.api.get(path)).body.version).toMatchObject({ state: 'pending', executionSessionId: null });
    expect((await server.api.get(`/api/sessions/${sessionId}`)).body.session).toMatchObject({ status: 'running' });
    expect(dispatcher.commandsNamed('session.stop')).toHaveLength(0);
    expect(sub.commandsNamed('session.start')).toHaveLength(0);
    expect(db.select().from(sessions).all()).toHaveLength(1);
  });
});

describe('建了 worktree 的草稿不能改成主分支', () => {
  it('建 worktree 的时候改成主分支：409，启动照常完成，Issue 仍是 worktree', async () => {
    const { server, dispatcher, project, db } = await setup();
    const draft = (await createWorktreeIssue(server, project.id)).body.issue;
    const held: { id: string; payload: { branch: string } }[] = [];
    dispatcher.on('worktree.create', (c) => {
      held.push(c);
      return undefined;
    });
    const starting = startedBy(server, server.api.post(`/api/issues/${draft.id}/start`));
    await waitFor(() => held.length === 1, 'worktree.create');

    const during = await server.api.patchCurrentIssue(`/api/issues/${draft.id}`, { workspace: 'main' });
    expect(during.status).toBe(409);
    expect(during.body.error.code).toBe('issue_not_editable');

    const branch = held[0]!.payload.branch;
    dispatcher.send({
      kind: 'result',
      name: 'worktree.create',
      id: held[0]!.id,
      ok: true,
      payload: { path: worktreePath(branch), branch, target: 'main', baseCommit: BASE, createdBranch: true },
    });
    const started = await starting;
    expect(started.status).toBe(200);
    expect(started.body.startError).toBeNull();
    expect(started.body.issue.run).toMatchObject({ workspace: 'worktree', worktree: { path: worktreePath(branch) } });
    expect(db.select().from(issueRuns).where(eq(issueRuns.issueId, draft.id)).get()!.workspace).toBe('worktree');
  });

  it('已经建好 worktree、还没有会话：改成主分支 409，别的字段照常能改', async () => {
    const { server, project } = await setup();
    const draft = (await createWorktreeIssue(server, project.id)).body.issue;
    insertWorktree(server, draft.id, project.deviceId);

    const refused = await server.api.patchCurrentIssue(`/api/issues/${draft.id}`, { workspace: 'main' });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('issue_not_editable');
    expect(
      (await server.api.patchCurrentIssue(`/api/issues/${draft.id}`, { title: '改个标题', workspace: 'worktree' }))
        .status,
    ).toBe(200);
    expect(await getIssue(server, draft.id)).toMatchObject({ title: '改个标题', run: { workspace: 'worktree' } });
  });

  it('还没建 worktree 的草稿照常能在 worktree 和主分支之间切换', async () => {
    const { server, project } = await setup();
    const draft = (await createWorktreeIssue(server, project.id)).body.issue;
    expect((await server.api.patchCurrentIssue(`/api/issues/${draft.id}`, { workspace: 'main' })).status).toBe(200);
    expect((await server.api.patchCurrentIssue(`/api/issues/${draft.id}`, { workspace: 'worktree' })).status).toBe(200);
  });
});

describe('worktree Issue 只在主设备上运行', () => {
  it('草稿里 worktree 不能和子设备一起选：创建和修改返回 400', async () => {
    const { server, project } = await setup();
    await connectSubDevice(server);

    const refused = await createWorktreeIssue(server, project.id, { deviceId: 'dsp_sub' });
    expect(refused.status).toBe(400);
    expect(refused.body.error.code).toBe('invalid_request');

    const onMaster = await createWorktreeIssue(server, project.id, { deviceId: project.deviceId });
    expect(onMaster.status).toBe(201);
    const id = onMaster.body.issue.id;
    expect((await server.api.patchCurrentIssue(`/api/issues/${id}`, { deviceId: 'dsp_sub' })).status).toBe(400);
    expect(
      (await server.api.patchCurrentIssue(`/api/issues/${id}`, { workspace: 'main', deviceId: 'dsp_sub' })).status,
    ).toBe(400);
    expect(
      (await server.api.patchCurrentIssue(`/api/issues/${id}`, { workspace: 'worktree', deviceId: null })).status,
    ).toBe(200);
  });

  it('旧草稿指向子设备：照常能改别的字段，启动返回 issue_device_locked，什么都不发', async () => {
    const { server, dispatcher, project, db } = await setup();
    const sub = await connectSubDevice(server);
    const draft = (await createWorktreeIssue(server, project.id)).body.issue;
    db.update(issueRuns).set({ deviceId: 'dsp_sub' }).where(eq(issueRuns.issueId, draft.id)).run();

    expect((await server.api.patchCurrentIssue(`/api/issues/${draft.id}`, { title: '改个标题' })).status).toBe(200);
    const sent = [dispatcher.commands.length, sub.commands.length];
    const response = await server.api.post(`/api/issues/${draft.id}/start`);
    expect(response.body.startError.code).toBe('issue_device_locked');
    expect(response.body.issue.run.status).toBe('draft');
    expect([dispatcher.commands.slice(sent[0]), sub.commands.slice(sent[1])]).toEqual([[], []]);
  });
});

describe('查看 worktree', () => {
  it('建好之后查看一次，结果和查看时间写进 Issue 并推送', async () => {
    const { server, dispatcher, project, pushes } = await setup();
    const issue = await startWorktreeIssue(server, project.id);
    const branch = issue.run.taskBranch;

    const status = await dispatcher.waitForCommand('worktree.status');
    expect(status.payload).toEqual({ repoPath: project.path, path: worktreePath(branch), branch, target: 'main' });
    await waitFor(
      () => pushes.some((e) => e.type === 'issue.updated' && e.issue.run.worktree?.observation?.ahead === 3),
      'observation push',
    );
    const observation = (await getIssue(server, issue.id)).run.worktree.observation;
    expect(observation).toEqual({ ...STATUS, checkedAt: expect.any(String) });
    expect(Date.parse(observation.checkedAt)).not.toBeNaN();
  });

  it('回合结束后再查看一次；不查主设备上的交付分支', async () => {
    const { server, dispatcher, project, pushes } = await setup();
    const issue = await startWorktreeIssue(server, project.id);
    const sessionId = issue.run.session.id;
    await dispatcher.waitForCommand('worktree.status');
    await waitFor(
      async () => (await getIssue(server, issue.id)).run.worktree.observation !== null,
      'first observation',
    );
    const first = (await getIssue(server, issue.id)).run.worktree.observation;

    server.clock.advance(60_000);
    dispatcher.on('worktree.status', (c) => statusReply(c, { ahead: 5, dirty: 0 }));
    await startedThere(dispatcher, sessionId);
    const end = dispatcher.emit('event.session.message.result', { sessionId });
    await dispatcher.waitForAck(sessionId, end.seq);
    settles(server, dispatcher);
    await dispatcher.waitForCommand('worktree.status', 1);
    await waitFor(
      () => pushes.some((e) => e.type === 'issue.updated' && e.issue.run.worktree?.observation?.ahead === 5),
      'turn end observation push',
    );
    const after = (await getIssue(server, issue.id)).run.worktree.observation;
    expect(after).toMatchObject({ ahead: 5, dirty: 0 });
    expect(after.checkedAt > first.checkedAt).toBe(true);
    // The device engine's own look at git in the session's directory goes as repo.status too: none at the project.
    expect(dispatcher.commandsNamed('repo.status').filter((c) => c.payload.path === project.path)).toHaveLength(0);
  });

  it('主分支 Issue 回合结束不查看 worktree', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await startedBy(server, createIssue(server, project.id, { start: true }));
    const sessionId = issue.run.session.id;
    await startedThere(dispatcher, sessionId);
    const end = dispatcher.emit('event.session.message.result', { sessionId });
    await dispatcher.waitForAck(sessionId, end.seq);
    settles(server, dispatcher);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(dispatcher.commandsNamed('worktree.status')).toHaveLength(0);
  });

  it('查看失败写进 problem，旧的结果留着；下一次成功后清掉', async () => {
    const { server, dispatcher, project } = await setup();
    const issue = await startWorktreeIssue(server, project.id);
    await waitFor(
      async () => (await getIssue(server, issue.id)).run.worktree.observation !== null,
      'first observation',
    );
    const before = (await getIssue(server, issue.id)).run.worktree.observation;

    dispatcher.on('worktree.status', (c) => ({
      kind: 'result',
      name: c.name,
      ok: false,
      error: { code: 'git_failed', message: 'git status failed', detail: 'fatal: bad object' },
    }));
    const failed = await server.api.post(`/api/issues/${issue.id}/worktree/refresh`);
    expect(failed.status).toBe(200);
    expect(failed.body.issue.run.worktree).toMatchObject({
      observation: before,
      problem: {
        action: 'observe',
        code: 'git_failed',
        message: 'git status failed',
        detail: 'fatal: bad object',
        at: expect.any(String),
      },
      state: 'active',
    });

    dispatcher.on('worktree.status', (c) => statusReply(c, { ahead: 7 }));
    const fixed = await server.api.post(`/api/issues/${issue.id}/worktree/refresh`);
    expect(fixed.body.issue.run.worktree).toMatchObject({ observation: { ahead: 7 }, problem: null });
  });

  it('刷新：立即查看并返回最新的 Issue', async () => {
    const { server, dispatcher, project, pushes } = await setup();
    const issue = await startWorktreeIssue(server, project.id);
    await dispatcher.waitForCommand('worktree.status');
    dispatcher.on('worktree.status', (c) => statusReply(c, { ahead: 0, behind: 2, integrated: true }));
    server.clock.advance(60_000);
    await dispatcher.heartbeat();

    const response = await server.api.post(`/api/issues/${issue.id}/worktree/refresh`);
    expect(response.status).toBe(200);
    expect(response.body.issue.id).toBe(issue.id);
    expect(response.body.issue.run.worktree.observation).toMatchObject({ ahead: 0, behind: 2, integrated: true });
    expect(pushes.some((e) => e.type === 'issue.updated' && e.issue.run.worktree?.observation?.behind === 2)).toBe(
      true,
    );
  });

  it('刷新：没有 worktree 的 Issue 返回 409 no_worktree，设备离线返回 dispatcher_offline 且不写', async () => {
    const { server, dispatcher, project } = await setup();
    const main = await createIssue(server, project.id);
    const draft = (await createWorktreeIssue(server, project.id)).body.issue;
    for (const id of [main.id, draft.id]) {
      const response = await server.api.post(`/api/issues/${id}/worktree/refresh`);
      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('no_worktree');
    }
    expect((await server.api.post('/api/issues/iss_missing/worktree/refresh')).status).toBe(404);

    const issue = await startWorktreeIssue(server, project.id);
    await waitFor(
      async () => (await getIssue(server, issue.id)).run.worktree.observation !== null,
      'first observation',
    );
    const before = (await getIssue(server, issue.id)).run.worktree;
    await dispatcher.close();
    const offline = await server.api.post(`/api/issues/${issue.id}/worktree/refresh`);
    expect(offline.status).toBe(503);
    expect(offline.body.error.code).toBe('dispatcher_offline');
    const after = (await getIssue(server, issue.id)).run.worktree;
    expect(after.observation).toEqual(before.observation);
    expect(after.problem).toBeNull();
  });

  it('同一个 Issue 的查看依次进行，晚到的答复盖不掉后来的结果', async () => {
    const { server, dispatcher, project } = await setup();
    const held: { id: string; name: string }[] = [];
    dispatcher.on('worktree.status', (c) => {
      held.push(c);
      return undefined;
    });
    const issue = await startWorktreeIssue(server, project.id);
    await waitFor(() => held.length === 1, 'first status');

    const refreshing = server.api.post(`/api/issues/${issue.id}/worktree/refresh`);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(held).toHaveLength(1);

    dispatcher.send({ ...statusReply(held[0]!, { ahead: 1 }), id: held[0]!.id });
    await waitFor(() => held.length === 2, 'second status');
    dispatcher.send({ ...statusReply(held[1]!, { ahead: 2 }), id: held[1]!.id });
    const refreshed = await refreshing;
    expect(refreshed.body.issue.run.worktree.observation.ahead).toBe(2);
    expect((await getIssue(server, issue.id)).run.worktree.observation.ahead).toBe(2);
  });
});

it.each(['worktree_branch_exists', 'worktree_path_exists'])(
  '冲突 %s 时依次换分支，保存实际任务分支并推送',
  async (code) => {
    const { server, dispatcher, project, pushes } = await setup();
    const draft = (await createWorktreeIssue(server, project.id)).body.issue;
    dispatcher.on('worktree.create', (c) =>
      c.payload.branch === draft.run.taskBranch
        ? { kind: 'result', name: c.name, ok: false, error: { code, message: 'occupied' } }
        : {
            kind: 'result',
            name: c.name,
            ok: true,
            payload: {
              path: worktreePath(c.payload.branch),
              branch: c.payload.branch,
              target: 'main',
              baseCommit: BASE,
              createdBranch: true,
            },
          },
    );
    const result = await startedBy(server, server.api.post(`/api/issues/${draft.id}/start`));
    expect(result.body.startError).toBeNull();
    expect(dispatcher.commandsNamed('worktree.create').map((c) => c.payload.branch)).toEqual([
      'vibench/1',
      'vibench/1-2',
    ]);
    expect(result.body.issue).toMatchObject({
      number: 1,
      run: { taskBranch: 'vibench/1-2', worktree: { branch: 'vibench/1-2' } },
    });
    expect(pushes.some((e) => e.type === 'issue.updated' && e.issue.run.taskBranch === 'vibench/1-2')).toBe(true);
  },
);

it('最多尝试 20 个名字，其他错误立即停止', async () => {
  const { server, dispatcher, project } = await setup();
  dispatcher.on('worktree.create', (c) => ({
    kind: 'result',
    name: c.name,
    ok: false,
    error: { code: 'worktree_branch_exists', message: 'occupied' },
  }));
  const result = await createWorktreeIssue(server, project.id, { start: true });
  expect(result.body.startError.code).toBe('worktree_branch_exists');
  expect(dispatcher.commandsNamed('worktree.create').map((c) => c.payload.branch)).toEqual(
    Array.from({ length: 20 }, (_, i) => 'vibench/1' + (i ? `-${i + 1}` : '')),
  );
  expect(result.body.issue.run.taskBranch).toBe('vibench/1');
});

it('冲突后保存实际分支不能掩盖建 worktree 期间的用户修改', async () => {
  const { server, dispatcher, project } = await setup();
  const draft = (await createWorktreeIssue(server, project.id)).body.issue;
  dispatcher.on('worktree.create', (c) =>
    c.payload.branch === draft.run.taskBranch
      ? { kind: 'result', name: c.name, ok: false, error: { code: 'worktree_branch_exists', message: 'occupied' } }
      : undefined,
  );
  const starting = server.api.post(`/api/issues/${draft.id}/start`);
  const command = await dispatcher.waitForCommand('worktree.create', 1);
  expect((await server.api.patchCurrentIssue(`/api/issues/${draft.id}`, { title: '用户的新标题' })).status).toBe(200);
  dispatcher.send({
    id: command.id,
    kind: 'result',
    name: command.name,
    ok: true,
    payload: {
      path: worktreePath(command.payload.branch),
      branch: command.payload.branch,
      target: 'main',
      baseCommit: BASE,
      createdBranch: true,
    },
  });
  const result = await starting;
  expect(result.status).toBe(409);
  expect(result.body.error.code).toBe('issue_not_startable');
  const held = await getIssue(server, draft.id);
  expect(held).toMatchObject({
    title: '用户的新标题',
    run: { taskBranch: 'vibench/1-2', status: 'draft', session: null },
  });
  expect(dispatcher.commandsNamed('session.start')).toHaveLength(0);
});
