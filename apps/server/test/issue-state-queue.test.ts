import { expect, it } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import { issues, type CategoryType, type QueueKind } from '../src/db/schema.ts';
import { entryOf } from '../src/domain/issue-sessions/queue.ts';
import { listActivities } from '../src/domain/issue-views/activities.ts';
import { firstCategoryOfType } from '../src/domain/kanban/categories.ts';
import { changeState, history } from './support/issue-state.ts';
import { getIssue } from './support/harness.ts';
import { loadFixture } from './support/fixtures.ts';
import { bench, create, holding, planned, SELECTION, turnEnds, type Bench } from './support/queue.ts';

function drop(b: Bench, id: string, kind: QueueKind, type: CategoryType) {
  expect(entryOf(b.db, id)).toMatchObject({ kind, failedAt: null });
  const issue = changeState(b.server, id, 'done');
  expect(entryOf(b.db, id)).toBeUndefined();
  expect(issue.run.queue).toBeNull();
  expect(issue.board.categoryId).toBe(firstCategoryOfType(b.db, b.project.id, type).id);
  expect(
    history(b.server, id)
      .run.filter((a) => a.kind === 'dequeued')
      .map((a) => a.data),
  ).toEqual([{ kind, outcome: 'dropped' }]);
  return issue.run;
}

it('U2 start 撤掉排队回草稿，推送已经在 Done，跳过原 To Do', async () => {
  const b = await bench();
  await holding(b);
  const { id } = (await create(b)).body.issue;
  const categoryId = firstCategoryOfType(b.db, b.project.id, 'todo').id;
  await b.server.api.post('/api/issues/' + id + '/move', { categoryId });
  await b.server.api.post('/api/issues/' + id + '/start');
  expect(drop(b, id, 'start', 'done')).toMatchObject({ status: 'draft', session: null, attention: null });
  const pushed = b.pushes.flatMap((event) =>
    event.type === 'issue.activity.updated' && event.issueId === id ? [event.activity.kind] : [],
  );
  const closing = (kind: string) => kind === 'state_changed' || kind === 'dequeued';
  expect(pushed.filter(closing)).toEqual(['state_changed', 'dequeued']);
  expect(pushed.filter(closing)).toEqual(
    listActivities(b.db, id)
      .map((a) => a.kind)
      .filter(closing),
  );
});

it('U2 execute 回运行中，plan 重新等审阅', async () => {
  const b = await bench();
  await holding(b);
  const { issue, path } = await planned(b);
  await b.server.api.post(path + '/execute', { queue: true });
  expect(drop(b, issue.id, 'execute', 'in_progress')).toMatchObject({
    status: 'running',
    attention: { reason: 'plan' },
  });
  expect((await b.server.api.get(path)).body.version.state).toBe('pending');
});

it('U2 session 恢复原状态和关注', async () => {
  const b = await bench();
  await holding(b);
  const { issue } = await planned(b);
  await b.server.api.post('/api/issues/' + issue.id + '/sessions', {
    name: '返工',
    goal: '补测试',
    templateId: 'blank',
    prompt: '补测试',
    ...SELECTION,
    writesCode: true,
    queue: true,
    interrupt: true,
  });
  expect(drop(b, issue.id, 'session', 'in_progress')).toMatchObject({
    status: issue.run.status,
    attention: { reason: issue.run.attention.reason },
    session: { id: issue.run.session.id },
  });
});

it('U2 merge 回待合并，已关后再排的合并保留', async () => {
  const b = await bench();
  const status = loadFixture<{ payload: Record<string, unknown> }>('result.worktree.status.ok').payload;
  b.dispatcher.on('worktree.status', (c) => ({
    kind: 'result',
    name: c.name,
    ok: true,
    payload: { ...status, ahead: 1, integrated: false },
  }));
  await holding(b);
  const { id, run: { session } } = await holding(b, { workspace: 'worktree' });
  await turnEnds(b.dispatcher, session.id);
  await b.server.api.post('/api/issues/' + id + '/accept');
  const queue = () => b.server.api.post('/api/issues/' + id + '/merge', { ...SELECTION, queue: true });
  await queue();
  expect(drop(b, id, 'merge', 'to_merge')).toMatchObject({
    status: 'pending_merge',
    attention: { reason: 'merge_ready' },
  });
  expect((await queue()).body.issue.run.status).toBe('waiting');
  expect(changeState(b.server, id, 'dropped').run).toMatchObject({ status: 'waiting', queue: { kind: 'merge' } });
  expect(changeState(b.server, id, 'open').run.status).toBe('waiting');
  expect(entryOf(b.db, id)?.failedAt).toBeNull();
});

it('U2 已失败的条目和 queue_failed 关注不动', async () => {
  const b = await bench();
  const holder = await holding(b);
  const { id } = (await create(b, { start: true })).body.issue;
  b.db.update(issues).set({ description: '   ' }).where(eq(issues.id, id)).run();
  await turnEnds(b.dispatcher, holder.run.session.id);
  await b.server.api.post('/api/issues/' + holder.id + '/accept');
  await expect.poll(async () => (await getIssue(b.server, id)).run.status).toBe('error');
  const failed = entryOf(b.db, id);
  expect(failed?.failedAt).toBeTruthy();
  expect(changeState(b.server, id, 'done').run).toMatchObject({
    status: 'error',
    attention: { reason: 'queue_failed' },
  });
  expect(entryOf(b.db, id)).toEqual(failed);
});
