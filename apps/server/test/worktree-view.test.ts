import { eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { issueRuns, issueWorktrees, sessions, type IssueWorktreeRow } from '../src/db/schema.ts';
import {
  createIssue,
  createProject,
  getIssue,
  startSession,
  startTestServer,
  type TestServer,
} from './support/harness.ts';

// What a worktree issue's view says about its worktree, and the phase of a session
// (kb/plans/2026-10-22-worktree-issues.md「数据变动」). The table keeps what vibench decided and the
// last look at git; the state the web shows is worked out from both and the issue, never stored.

const T = '2026-10-22T08:00:00.000Z';
const LATER = '2026-10-22T08:05:00.000Z';

const OBSERVATION = {
  checkedAt: LATER,
  exists: true,
  branchExists: true,
  head: { commit: '9f1c2d3e4b5a69788796a5b4c3d2e1f0a9b8c7d6', subject: '加上登录接口', committedAt: LATER },
  ahead: 2,
  behind: 1,
  mergeBase: '5e4d3c2b1a0f9e8d7c6b5a4f3e2d1c0b9a8f7e6d',
  dirty: 3,
  wouldConflict: false,
  integrated: false,
};

async function project(s: TestServer) {
  await s.connectDispatcher();
  return createProject(s);
}

/** A worktree issue with its row, as the first start will write it; `fields` changes the row. */
async function worktreeIssue(s: TestServer, projectRow: any, fields: Partial<IssueWorktreeRow> = {}) {
  const issue = await createIssue(s, projectRow.id, { workspace: 'worktree' });
  const row = {
    issueId: issue.id,
    deviceId: projectRow.deviceId,
    path: `/Users/me/.vibench/worktrees/demo/vibench-${issue.id}`,
    branch: `vibench/${issue.id}`,
    target: 'main',
    baseCommit: '0a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d',
    createdAt: T,
    updatedAt: T,
    ...fields,
  };
  s.runtime.db.insert(issueWorktrees).values(row).run();
  return { issue, row };
}

function setStatus(s: TestServer, issueId: string, status: 'running' | 'done' | 'cancelled') {
  s.runtime.db
    .update(issueRuns)
    .set({ status, endedAt: status === 'running' ? null : LATER })
    .where(eq(issueRuns.issueId, issueId))
    .run();
}

/** The issue as the three places that list issues give it: its own read, its project's list, the workbench. */
async function everywhere(s: TestServer, projectId: string, issueId: string) {
  const own = await getIssue(s, issueId);
  const listed = (await s.api.get(`/api/projects/${projectId}/issues`)).body.issues.find((i: any) => i.id === issueId);
  const card = (await s.api.get('/api/workbench')).body.cards.find((c: any) => c.issue.id === issueId);
  return { own, listed, workbench: card?.issue };
}

async function stateOf(s: TestServer, issueId: string) {
  return (await getIssue(s, issueId)).run.worktree?.state;
}

describe('Issue 的 worktree 字段', () => {
  it('主分支 Issue、还没启动的 worktree Issue 是 null；详情、项目列表、Workbench 三处一致', async () => {
    const s = await startTestServer();
    const p = await project(s);
    const main = await createIssue(s, p.id);
    const notYet = await createIssue(s, p.id, { workspace: 'worktree' });
    for (const id of [main.id, notYet.id]) {
      const { own, listed, workbench } = await everywhere(s, p.id, id);
      expect(own.run.worktree).toBeNull();
      expect(listed.run.worktree).toBeNull();
      expect(workbench.run.worktree).toBeNull();
    }
  });

  it('输出表里的决定和最近一次观测，原样不改；同一个列表里每个 Issue 拿到自己的，三处一致', async () => {
    const s = await startTestServer();
    const p = await project(s);
    const problem = {
      action: 'observe' as const,
      code: 'command_timeout',
      message: 'Dispatcher 没有按时答复',
      at: LATER,
    };
    const first = await worktreeIssue(s, p, { observation: OBSERVATION, problem, updatedAt: LATER });
    const second = await worktreeIssue(s, p);
    await createIssue(s, p.id);

    const { own, listed, workbench } = await everywhere(s, p.id, first.issue.id);
    const expected = {
      path: first.row.path,
      branch: first.row.branch,
      target: 'main',
      baseCommit: first.row.baseCommit,
      deviceId: p.deviceId,
      createdAt: T,
      recycledAt: null,
      branchDeleted: null,
      preservedPath: null,
      observation: OBSERVATION,
      problem,
      state: 'active',
    };
    expect(own.run.worktree).toEqual(expected);
    expect(listed.run.worktree).toEqual(expected);
    expect(workbench.run.worktree).toEqual(expected);

    const other = await everywhere(s, p.id, second.issue.id);
    for (const view of [other.own, other.listed, other.workbench]) {
      expect(view.run.worktree).toMatchObject({
        path: second.row.path,
        branch: second.row.branch,
        observation: null,
        problem: null,
      });
    }
  });

  it('回收后的记录：分支删没删、tmp/ 复制到了哪里', async () => {
    const s = await startTestServer();
    const p = await project(s);
    const { issue } = await worktreeIssue(s, p, {
      recycledAt: LATER,
      branchDeleted: false,
      preservedPath: '/Users/me/Code/demo/tmp/2026-10-22-vibench-iss_x',
    });
    setStatus(s, issue.id, 'done');
    expect((await getIssue(s, issue.id)).run.worktree).toMatchObject({
      recycledAt: LATER,
      branchDeleted: false,
      preservedPath: '/Users/me/Code/demo/tmp/2026-10-22-vibench-iss_x',
      state: 'recycled',
    });
  });
});

describe('worktree 的 state：由 Server 从 Issue 和表推出，不存', () => {
  it('active：Issue 没结束，目录在，或者还没观测过', async () => {
    const s = await startTestServer();
    const p = await project(s);
    const unseen = await worktreeIssue(s, p);
    const seen = await worktreeIssue(s, p, { observation: OBSERVATION });
    for (const { issue } of [unseen, seen]) setStatus(s, issue.id, 'running');
    expect(await stateOf(s, unseen.issue.id)).toBe('active');
    expect(await stateOf(s, seen.issue.id)).toBe('active');
  });

  it('missing：Issue 没结束但目录已回收（重新打开后没能重建）；或者观测到目录不在', async () => {
    const s = await startTestServer();
    const p = await project(s);
    const notRebuilt = await worktreeIssue(s, p, {
      recycledAt: T,
      branchDeleted: true,
      problem: { action: 'rebuild', code: 'worktree_path_exists', message: '目标路径已被占用', at: LATER },
    });
    const deleted = await worktreeIssue(s, p, {
      observation: { ...OBSERVATION, exists: false, dirty: null },
    });
    for (const { issue } of [notRebuilt, deleted]) setStatus(s, issue.id, 'running');
    expect(await stateOf(s, notRebuilt.issue.id)).toBe('missing');
    expect(await stateOf(s, deleted.issue.id)).toBe('missing');
  });

  it('recycling：Issue 已结束、还没回收、没有回收失败；之前观测失败留下的 problem 不改变它', async () => {
    const s = await startTestServer();
    const p = await project(s);
    const done = await worktreeIssue(s, p, { observation: OBSERVATION });
    const cancelled = await worktreeIssue(s, p, {
      problem: { action: 'observe', code: 'command_timeout', message: 'Dispatcher 没有按时答复', at: T },
    });
    setStatus(s, done.issue.id, 'done');
    setStatus(s, cancelled.issue.id, 'cancelled');
    expect(await stateOf(s, done.issue.id)).toBe('recycling');
    expect(await stateOf(s, cancelled.issue.id)).toBe('recycling');
  });

  it('recycle_failed：Issue 已结束、还没回收，最近一次回收失败了', async () => {
    const s = await startTestServer();
    const p = await project(s);
    const problem = {
      action: 'recycle' as const,
      code: 'worktree_dirty',
      message: '有未提交的改动',
      detail: ' M src/login.ts\n',
      at: LATER,
    };
    const { issue } = await worktreeIssue(s, p, { problem });
    setStatus(s, issue.id, 'cancelled');
    expect((await getIssue(s, issue.id)).run.worktree).toMatchObject({ problem, state: 'recycle_failed' });
  });

  it('recycled：Issue 已结束、已回收；结束之后观测到目录不在也不算目录丢失', async () => {
    const s = await startTestServer();
    const p = await project(s);
    const recycled = await worktreeIssue(s, p, { recycledAt: LATER, branchDeleted: true });
    const goneBeforeRecycle = await worktreeIssue(s, p, {
      observation: { ...OBSERVATION, exists: false, dirty: null },
    });
    setStatus(s, recycled.issue.id, 'done');
    setStatus(s, goneBeforeRecycle.issue.id, 'done');
    expect(await stateOf(s, recycled.issue.id)).toBe('recycled');
    expect(await stateOf(s, goneBeforeRecycle.issue.id)).toBe('recycling');
  });

  it('重新打开后：已回收的变成 missing，等重建；回收失败留下的 problem 不让目录还在的 Issue 显示丢失', async () => {
    const s = await startTestServer();
    const p = await project(s);
    const recycled = await worktreeIssue(s, p, { recycledAt: LATER, branchDeleted: false });
    const failed = await worktreeIssue(s, p, {
      problem: { action: 'recycle', code: 'worktree_dirty', message: '有未提交的改动', at: LATER },
    });
    for (const { issue } of [recycled, failed]) setStatus(s, issue.id, 'done');
    expect(await stateOf(s, recycled.issue.id)).toBe('recycled');
    expect(await stateOf(s, failed.issue.id)).toBe('recycle_failed');
    for (const { issue } of [recycled, failed]) setStatus(s, issue.id, 'running');
    expect(await stateOf(s, recycled.issue.id)).toBe('missing');
    expect(await stateOf(s, failed.issue.id)).toBe('active');
  });
});

describe('Session 的 name 和 source（代替 phase）', () => {
  it('新会话带 name 和 source，不再有 phase；Issue 和会话接口一致', async () => {
    const s = await startTestServer();
    const { issue, sessionId } = await startSession(s, { planMode: true });
    expect(issue.run.session).toMatchObject({ name: 'planning', source: 'start' });
    expect(issue.run.session).not.toHaveProperty('phase');
    const current = await getIssue(s, issue.id);
    expect(current.run.session).toMatchObject({ name: 'planning', source: 'start' });
    expect(current.run.sessions.map((session: any) => session.name)).toEqual(['planning']);
    expect((await s.api.get(`/api/sessions/${sessionId}`)).body.session).toMatchObject({ name: 'planning', source: 'start' });
  });

  it('存下的 name、title、source 原样输出；详情、项目列表、Workbench 和会话接口一致', async () => {
    const s = await startTestServer();
    const { project: p, issue, sessionId } = await startSession(s, { planMode: true });
    const previous = s.runtime.db.select().from(sessions).where(eq(sessions.id, sessionId)).get()!;
    const after = new Date(Date.parse(previous.createdAt) + 60_000).toISOString();
    s.runtime.db
      .insert(sessions)
      .values({
        ...previous,
        id: 'ses_merge',
        previousSessionId: sessionId,
        planMode: false,
        name: 'merge',
        title: '合并 vibench/x 到 main',
        source: 'merge',
        createdAt: after,
        updatedAt: after,
      })
      .run();
    const { own, listed, workbench } = await everywhere(s, p.id, issue.id);
    for (const view of [own, listed, workbench]) {
      expect(view.run.session).toMatchObject({ id: 'ses_merge', name: 'merge', title: '合并 vibench/x 到 main', source: 'merge' });
      expect(view.run.sessions.map((session: any) => [session.id, session.name, session.source])).toEqual([
        [sessionId, 'planning', 'start'],
        ['ses_merge', 'merge', 'merge'],
      ]);
    }
    expect((await s.api.get('/api/sessions/ses_merge')).body.session).toMatchObject({ name: 'merge', source: 'merge' });
    expect((await s.api.get(`/api/sessions/${sessionId}`)).body.session).toMatchObject({ name: 'planning', title: '登录接口' });
  });
});
