import { expect, it } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import {
  ISSUE_STATUSES,
  ISSUE_STATES,
  issueRuns,
  issues,
  type IssueState,
  type IssueStatus,
} from '../src/db/schema.ts';
import { requireIssue } from '../src/domain/issues/core.ts';
import { runOf } from '../src/domain/issue-sessions/runs.ts';
import { listWorkbench } from '../src/domain/issue-views/workbench.ts';
import { firstCategoryOfType } from '../src/domain/kanban/categories.ts';
import { caughtUp } from './support/engine.ts';
import { getIssue } from './support/harness.ts';
import { changeState, history } from './support/issue-state.ts';
import { bench, create, holding, turnEnds, verdict, PROJECT_PATH, type Bench } from './support/queue.ts';

const day = 86400000;
const column = (b: Bench, type: 'done' | 'backlog' | 'in_review') => firstCategoryOfType(b.db, b.project.id, type).id;

it('U1 关闭草稿进 Done，旧页面重开只打开 Issue', async () => {
  const b = await bench();
  b.server.clock.freeze();
  const { id, run } = (await create(b)).body.issue;
  expect(changeState(b.server, id, 'done')).toMatchObject({ run, board: { categoryId: column(b, 'done') } });
  b.server.clock.advance(14 * day);
  expect(listWorkbench(b.db, b.server.clock.now()).cards).toHaveLength(1);
  b.server.clock.advance(1);
  expect(listWorkbench(b.db, b.server.clock.now()).cards).toHaveLength(0);
  const reopened = await b.server.api.post('/api/issues/' + id + '/reopen');
  expect(reopened.body.issue).toMatchObject({
    state: 'open',
    endedAt: null,
    board: { categoryId: column(b, 'backlog') },
  });
  expect(reopened.body.issue.run).toEqual(run);
  expect(history(b.server, id).own.map((a) => a.kind)).toEqual(['created', 'state_changed', 'reopened']);
});

it('U7 待验收被放弃后确认通过，只在执行记 accepted', async () => {
  const b = await bench();
  const { id, run: { session } } = await holding(b);
  await turnEnds(b.dispatcher, session.id);
  verdict(b, session.id, PROJECT_PATH, 'pass');
  const closed = changeState(b.server, id, 'dropped');
  expect(closed).toMatchObject({
    run: { status: 'pending_acceptance', attention: { reason: 'verification_passed' } },
    board: { categoryId: column(b, 'in_review') },
  });
  const before = requireIssue(b.db, id);
  b.server.clock.advance(1000);
  const result = await b.server.api.post('/api/issues/' + id + '/accept');
  expect(result.body.issue).toMatchObject({
    state: 'dropped',
    run: { status: 'done', attention: null },
    board: { categoryId: column(b, 'done') },
  });
  expect(result.body.issue.run.endedAt > closed.endedAt!).toBe(true);
  expect(requireIssue(b.db, id)).toEqual(before);
  expect(history(b.server, id).run.at(-1)).toMatchObject({ kind: 'accepted', data: {} });
});

async function reopenExternally(b: Bench) {
  const { id, run: { session } } = await holding(b);
  const accepted = (await b.server.api.post('/api/issues/' + id + '/accept', { interrupt: true })).body.issue;
  expect(accepted.run.status).toBe('done');
  // The device hears of the end after the answer; taking it in moves the session's updatedAt, and nothing else.
  await caughtUp(b.server, b.dispatcher, session.id);
  const ended = await getIssue(b.server, id);
  const { updatedAt } = ended.run.session;
  expect(ended.run).toEqual({
    ...accepted.run,
    session: { ...accepted.run.session, updatedAt },
    sessions: accepted.run.sessions.map((s: object) => ({ ...s, updatedAt })),
  });
  b.server.clock.advance(15 * day);
  const reopened = changeState(b.server, id, 'open');
  return { id, ended, reopened };
}

it('U10 外部重开回第一个 Backlog，已结束的执行仍只读', async () => {
  const b = await bench();
  const { id, ended, reopened } = await reopenExternally(b);
  expect(reopened.run).toEqual(ended.run);
  expect(reopened.run.attention).toBeNull();
  expect(reopened.board.categoryId).toBe(column(b, 'backlog'));
  expect(listWorkbench(b.db, b.server.clock.now()).cards.map((c) => c.issue.id)).toEqual([id]);
  const sent = await b.server.api.post('/api/sessions/' + ended.run.session.id + '/messages', { text: '继续' });
  expect(sent.body.error.code).toBe('issue_ended');
});

it('U11 完成与放弃互换只改 Issue 和本体动态，留在 Done', async () => {
  const b = await bench();
  const { id } = (await create(b)).body.issue;
  const ended = (await b.server.api.post('/api/issues/' + id + '/accept')).body.issue;
  const before = history(b.server, id);
  for (const state of ['dropped', 'done'] as const) {
    const changed = changeState(b.server, id, state);
    expect(changed.run).toEqual(ended.run);
    expect(changed.board.categoryId).toBe(column(b, 'done'));
  }
  const after = history(b.server, id);
  expect(after.run).toEqual(before.run);
  expect(after.own.slice(-2).map((a) => a.kind)).toEqual(['state_changed', 'state_changed']);
});

it('U12 外部完成后取消执行保留 Issue，评论指向执行的 cancelled', async () => {
  const b = await bench();
  const { id } = await holding(b);
  changeState(b.server, id, 'done');
  const before = requireIssue(b.db, id);
  b.server.clock.advance(1000);
  const result = await b.server.api.post('/api/issues/' + id + '/cancel', { interrupt: true, comment: '已另行完成' });
  expect(result.body.issue).toMatchObject({ state: 'done', run: { status: 'cancelled' } });
  expect(requireIssue(b.db, id)).toEqual(before);
  const { own, run } = history(b.server, id);
  expect(run.at(-1)?.kind).toBe('cancelled');
  expect(own.at(-1)).toMatchObject({
    kind: 'comment',
    data: { action: { kind: 'cancelled', activityId: run.at(-1)!.id } },
  });
  expect(own.some((a) => a.kind === 'cancelled')).toBe(false);
});

it('U13 旧页面只重开执行，不重复记 reopened，关注不挂动态', async () => {
  const b = await bench();
  const { id } = await reopenExternally(b);
  const before = requireIssue(b.db, id);
  const result = await b.server.api.post('/api/issues/' + id + '/reopen');
  expect(result.body.issue.run).toMatchObject({ status: 'running', endedAt: null, attention: { reason: 'reopened' } });
  expect(runOf(b.db, id).attentionActivityId).toBeNull();
  expect(requireIssue(b.db, id)).toEqual(before);
  const { own, run } = history(b.server, id);
  expect([...own, ...run].filter(a => a.kind === 'reopened' || a.kind === 'state_changed')).toMatchObject([
    { kind: 'state_changed', data: { from: 'done', to: 'open', by: { type: 'user' } } },
  ]);
});

// Same table as apps/web/test/workflow-state.test.ts. Check both SQL reads and the unmodified run.
const displayed: Record<IssueStatus, Record<IssueState, IssueStatus>> = {
  draft: { open: 'draft', done: 'done', dropped: 'cancelled' },
  waiting: { open: 'waiting', done: 'waiting', dropped: 'waiting' },
  running: { open: 'running', done: 'running', dropped: 'running' },
  needs_attention: { open: 'needs_attention', done: 'needs_attention', dropped: 'needs_attention' },
  error: { open: 'error', done: 'error', dropped: 'error' },
  usage_limited: { open: 'usage_limited', done: 'usage_limited', dropped: 'usage_limited' },
  pending_acceptance: { open: 'pending_acceptance', done: 'pending_acceptance', dropped: 'pending_acceptance' },
  pending_merge: { open: 'pending_merge', done: 'pending_merge', dropped: 'pending_merge' },
  done: { open: 'draft', done: 'done', dropped: 'cancelled' },
  cancelled: { open: 'draft', done: 'done', dropped: 'cancelled' },
};

it('Workbench 的 30 种状态组合按显示状态筛选和列依赖，保留执行原值', async () => {
  const b = await bench();
  const { id } = (await create(b)).body.issue;
  const parent = (await create(b, { dependsOn: [id] })).body.issue;
  const now = b.server.clock.now();
  const old = new Date(now.getTime() - 15 * day).toISOString();
  for (const status of ISSUE_STATUSES) {
    b.db
      .update(issueRuns)
      .set({ status, endedAt: ['done', 'cancelled'].includes(status) ? old : null })
      .where(eq(issueRuns.issueId, id))
      .run();
    for (const state of ISSUE_STATES) {
      b.db
        .update(issues)
        .set({ state, endedAt: state === 'open' ? null : old })
        .where(eq(issues.id, id))
        .run();
      const cards = listWorkbench(b.db, now).cards;
      const shown = displayed[status][state];
      const dependency = cards.find((c) => c.issue.id === parent.id)!.glance.dependencies[0]!;
      expect({ status, state, shown: dependency.status }).toEqual({ status, state, shown });
      expect(cards.find((c) => c.issue.id === id)?.issue.run.status).toBe(
        ['done', 'cancelled'].includes(shown) ? undefined : status,
      );
    }
  }
});
