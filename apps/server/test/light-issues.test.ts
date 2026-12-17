import { expect, it } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import { attachmentUploads, files, ISSUE_STATES, ISSUE_STATUSES, issueRuns, issues, users } from '../src/db/schema.ts';
import { IssueService } from '../src/domain/issue-service.ts';
import { queueIssue } from '../src/domain/issue-sessions/guards.ts';
import { WorktreeService } from '../src/domain/issue-sessions/worktrees.ts';
import { findRun, runOf, runStatus, runStatuses, unreleasedRuns } from '../src/domain/issue-sessions/runs.ts';
import { issueChanged } from '../src/domain/issues/changes.ts';
import { agentIssue, agentIssues } from '../src/domain/issue-views/agent-api.ts';
import { issueView, listByProject } from '../src/domain/issue-views/issue.ts';
import { listWorkbench } from '../src/domain/issue-views/workbench.ts';
import { categoryCounts, firstCategoryOfType, placementOf } from '../src/domain/kanban/categories.ts';
import { followRunStatus } from '../src/domain/kanban/follow.ts';
import { consoleLogger } from '../src/logger.ts';
import matrix from './fixtures/deck-issue-matrix.json' with { type: 'json' };
import { startedBy } from './support/engine.ts';
import { changeState, history } from './support/issue-state.ts';
import { bench, create, holding, type Bench } from './support/queue.ts';

const rows = (b: Bench, id: string) => b.db.select().from(issueRuns).where(eq(issueRuns.issueId, id)).all();
const removeRun = (b: Bench, id: string) => b.db.delete(issueRuns).where(eq(issueRuns.issueId, id)).run();
const userId = (b: Bench) => b.db.select().from(users).get()!.id;
const column = (b: Bench, type: 'todo' | 'in_progress' | 'done') => firstCategoryOfType(b.db, b.project.id, type).id;

async function draft(b: Bench, description = '  原文  ') {
  return (
    await b.server.api.post('/api/projects/' + b.project.id + '/issues', {
      title: '一条记录',
      description,
      workspace: 'main',
    })
  ).body.issue;
}

async function light(b: Bench, description?: string) {
  const issue = await draft(b, description);
  removeRun(b, issue.id);
  return issue;
}

function editor(b: Bench) {
  const { gateway, bus } = b.server.runtime;
  const now = () => b.server.clock.now();
  return new IssueService(b.db, bus, now, new WorktreeService(b.db, gateway, bus, now, consoleLogger, issueView));
}

it('同一个默认草稿去掉执行行，快照、列表、工作台、看板、依赖和 Agent 读取都不变，读取不写库', async () => {
  const b = await bench();
  const { id } = await draft(b);
  const parent = (await create(b, { dependsOn: [id] })).body.issue;
  const projectId = b.project.id;
  const read = () => ({
    snapshot: findRun(b.db, id),
    status: runStatus(b.db, id),
    statuses: runStatuses(b.db, [parent.id, id, 'missing']),
    projects: listByProject(b.db, projectId),
    detail: issueView(b.db, id),
    counts: categoryCounts(b.db),
    events: issueChanged(b.db, id, b.server.clock.now().toISOString(), 'refreshed'),
    workbench: listWorkbench(b.db, b.server.clock.now()),
    agent: agentIssue(b.db, id),
    parent: agentIssue(b.db, parent.id),
    list: agentIssues(b.db, { projectId, issueId: parent.id, deviceId: null, sessionId: null }),
  });
  const before = read();
  expect(before.events).toContainEqual(expect.objectContaining({ type: 'issue.updated', issue: before.detail }));
  removeRun(b, id);
  expect(read()).toEqual(before);
  expect(unreleasedRuns(b.db, projectId, []).map((r) => r.id)).not.toContain(id);
  expect(findRun(b.db, 'missing')).toBeUndefined();
  expect(runStatus(b.db, 'missing')).toBeUndefined();
  expect(rows(b, id)).toEqual([]);
});

it('三态 × 十种执行及无行，核对显示、依赖、列、14 天边界和执行原值', async () => {
  const b = await bench();
  const { id } = await draft(b);
  const parent = (await create(b, { dependsOn: [id] })).body.issue;
  const now = b.server.clock.now();
  const boundary = new Date(now.getTime() - 14 * 86400000).toISOString();
  expect(matrix).toHaveLength(33);
  for (const status of [...ISSUE_STATUSES, null]) {
    if (status === null) removeRun(b, id);
    else b.db.update(issueRuns).set({ status }).where(eq(issueRuns.issueId, id)).run();
    for (const state of ISSUE_STATES) {
      const expected = matrix.find((r) => r.status === status && r.state === state)!;
      b.db
        .update(issues)
        .set({ state, endedAt: state === 'open' ? null : boundary })
        .where(eq(issues.id, id))
        .run();
      const snapshot = runOf(b.db, id);
      followRunStatus(b.db, snapshot.status, snapshot, boundary);
      const cards = listWorkbench(b.db, now).cards;
      const card = cards.find((c) => c.issue.id === id)!;
      expect(card.issue.run.status).toBe(status ?? 'draft');
      expect(card.glance.category.type).toBe(expected.category);
      expect(cards.find((c) => c.issue.id === parent.id)!.glance.dependencies[0]!.status).toBe(expected.shown);
      const later = listWorkbench(b.db, new Date(now.getTime() + 1), { issueIds: [id] });
      expect(later.cards.length).toBe(expected.tab === 'ended' ? 0 : 1);
    }
  }
  expect(rows(b, id)).toEqual([]);
});

for (const queued of [false, true]) {
  it((queued ? 'U2 撤掉启动排队' : 'U1 关草稿') + '后迟到的 To Do 移列被拒，位置、计数、版本和事件不变', async () => {
    const b = await bench();
    if (queued) await holding(b);
    const { id } = (await create(b)).body.issue;
    const path = '/api/issues/' + id + '/move';
    const target = { categoryId: column(b, 'todo') };
    if (queued) expect((await b.server.api.post('/api/issues/' + id + '/start')).body.issue.run.status).toBe('waiting');
    const closed = changeState(b.server, id, 'done');
    expect(closed).toMatchObject({ run: { status: 'draft', queue: null }, board: { categoryId: column(b, 'done') } });
    const read = () => ({
      position: placementOf(b.db, id),
      counts: categoryCounts(b.db),
      issue: issueView(b.db, id),
      events: b.pushes.filter((e) => e.type === 'issue.updated' && e.issue.id === id),
    });
    const before = read();
    expect((await b.server.api.post(path, closed.board)).status).toBe(200);
    const rejected = await b.server.api.post(path, target);
    expect(rejected.status).toBe(409);
    expect(rejected.body.error.code).toBe('issue_not_movable');
    expect(read()).toEqual(before);
  });
}

it('虚拟草稿评论、外部关、旧页重开、移列和仅补描述都不建行，拖入进行中与真草稿一样启动一次', async () => {
  const b = await bench();
  const { id } = await light(b, '');
  const path = '/api/issues/' + id;
  expect((await b.server.api.post(path + '/start')).body.error.code).toBe('issue_not_startable');
  expect((await b.server.api.post(path + '/comments', { text: '一条评论' })).status).toBeLessThan(300);
  const closed = changeState(b.server, id, 'dropped');
  expect(closed.run.status).toBe('draft');
  expect((await b.server.api.post(path + '/reopen')).body.issue.state).toBe('open');
  expect((await b.server.api.post(path + '/move', { categoryId: column(b, 'todo') })).status).toBe(200);
  const saved = editor(b).update(id, { description: '  原文  ' }, userId(b));
  expect(history(b.server, id).own.at(-1)?.kind).toBe('edited');
  expect(rows(b, id)).toEqual([]);
  const real = await draft(b);
  for (const issue of [saved, real]) {
    const result = await startedBy(
      b.server,
      b.server.api.post('/api/issues/' + issue.id + '/move', { categoryId: column(b, 'in_progress') }),
    );
    expect(result.body.startError).toBeNull();
    expect(result.body.issue.run).toMatchObject({
      status: 'running',
      planMode: true,
      sessions: [{ purpose: 'planning' }],
    });
    expect(rows(b, issue.id)).toHaveLength(1);
  }
  expect(b.dispatcher.commandsNamed('session.start')).toHaveLength(2);
});

it('默认设置和纯核心编辑不落行，后续每种选择和运行方式实变才落一次，出错回滚', async () => {
  const b = await bench();
  const service = editor(b);
  const user = userId(b);
  for (const setting of [
    { executeModel: 'E' },
    { reviewModel: 'R' },
    { verificationModel: 'V' },
    { mergeModel: 'M' },
    { claudeRuntimeOverride: { gitInstructions: true } },
    { initialKind: 'default' as const },
    { autoMerge: true },
  ]) {
    const issue = await light(b);
    const { id } = issue;
    const defaults = {
      agent: 'claude' as const,
      provider: 'subscription' as const,
      model: 'claude-opus-5-5',
      effort: null,
      initialKind: 'planning' as const,
      planMode: true,
      workspace: 'main' as const,
      designSkills: true,
      executeModel: null,
      reviewAgent: null,
      verificationMode: 'auto' as const,
      mergeProvider: null,
      autoMerge: false,
      autoReview: false,
      claudeRuntimeOverride: { gitInstructions: false },
    };
    const saved = service.update(id, { ...defaults, description: '补描述' }, user);
    expect(saved.run).toEqual(issue.run);
    expect(saved.updatedAt > issue.updatedAt).toBe(true);
    expect(() => service.update(id, { ...setting, attachments: ['upl_missing'] }, user)).toThrow();
    expect(rows(b, id)).toEqual([]);
    const changed = service.update(id, setting, user);
    expect(changed.run).toMatchObject(setting);
    expect(changed.updatedAt).toBe(saved.updatedAt);
    expect(changed.revision > saved.revision).toBe(true);
    service.update(id, { title: '继续改' }, user);
    expect(rows(b, id)).toHaveLength(1);
  }
});

it('版本在旧编辑写事务里核对，保留先存的标题、依赖、附件和设置，冲突无推送、无消耗', async () => {
  const b = await bench();
  const service = editor(b);
  const user = userId(b);
  const issue = await light(b);
  const dependency = await light(b);
  const upload = (name: string) =>
    service.uploadAttachment({ ownerId: user, name, bytes: Buffer.from(name), width: null, height: null }).id;
  const first = service.update(
    issue.id,
    {
      expectedRevision: issue.revision,
      title: '先存',
      dependsOn: [dependency.id],
      attachments: [upload('A.txt')],
    },
    user,
  );
  expect(rows(b, issue.id)).toEqual([]);
  const second = service.update(issue.id, { expectedRevision: first.revision, autoReview: true }, user);
  expect(second.updatedAt).toBe(first.updatedAt);
  const pending = upload('B.txt');
  const read = () => ({
    issue: service.get(issue.id),
    dependency: service.get(dependency.id),
    history: history(b.server, issue.id),
    choices: service.choices(user),
    files: b.db.select().from(files).all(),
    uploads: b.db.select().from(attachmentUploads).all(),
    events: b.pushes.length,
  });
  const before = read();
  for (const expectedRevision of [issue.revision, first.revision]) {
    expect(() =>
      service.update(
        issue.id,
        {
          expectedRevision,
          description: '晚到',
          dependsOn: [],
          attachments: [pending],
          autoReview: false,
        },
        user,
      ),
    ).toThrow(expect.objectContaining({ status: 409, code: 'issue_edit_conflict' }));
    expect(read()).toEqual(before);
  }
});

it('保存后被关，带旧版本的接续启动在预检之前拒绝，不落行也不派发', async () => {
  const b = await bench();
  const { id } = await light(b);
  const saved = editor(b).update(id, { description: '补充' }, userId(b));
  changeState(b.server, id, 'done');
  const commands = b.dispatcher.commands.length;
  await expect(
    b.server.runtime.issueSessions.startIssue(id, userId(b), { expectedRevision: saved.revision }),
  ).rejects.toMatchObject({ status: 409, code: 'issue_edit_conflict' });
  expect(b.dispatcher.commands.length).toBe(commands);
  expect(rows(b, id)).toEqual([]);
});

it('首次排队在同一事务建行，回滚时执行、排队、动态、版本与列一起撤销', async () => {
  const b = await bench();
  const { id } = await light(b);
  const user = userId(b);
  const place = { deviceId: b.project.deviceId, cwd: b.project.path };
  const enqueue = (rollback: boolean) => b.db.transaction(tx => {
    const events = queueIssue(tx, id, place, { kind: 'start' }, user, b.server.clock.now().toISOString());
    expect(runOf(tx, id).status).toBe('waiting');
    if (rollback) throw new Error('撤销排队事务');
    return events;
  });
  const before = { issue: issueView(b.db, id), history: history(b.server, id) };
  expect(() => enqueue(true)).toThrow('撤销排队事务');
  expect(rows(b, id)).toEqual([]);
  expect({ issue: issueView(b.db, id), history: history(b.server, id) }).toEqual(before);
  expect(enqueue(false).at(-1)).toMatchObject({ type: 'issue.updated', issue: { id, run: { status: 'waiting' } } });
  expect(rows(b, id)).toHaveLength(1);
  expect(changeState(b.server, id, 'done').board.categoryId).toBe(column(b, 'done'));
});

it('旧页取消、重开与再完成复用同一条执行，和 Issue 各自结束', async () => {
  const b = await bench();
  const { id } = await light(b);
  for (const [command, status] of [
    ['cancel', 'cancelled'],
    ['reopen', 'draft'],
    ['accept', 'done'],
  ]) {
    const result = await b.server.api.post('/api/issues/' + id + '/' + command);
    expect(result.body.issue.run.status).toBe(status);
    expect(rows(b, id)).toHaveLength(1);
  }
});
