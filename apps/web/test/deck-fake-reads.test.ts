import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { deckExample } from '../../../packages/http/test/fixtures/deck.ts';
import { userSays } from '../src/storybook/coordinator/build.ts';
import { freshCoordinator } from '../src/storybook/coordinator/home-demo.ts';
import { FakeServer } from '../src/storybook/fake-server.ts';
import { record } from '../src/storybook/fake-server/activities.ts';
import {
  coordinatorList,
  issueDetail,
  issueList,
  projectList,
  stats,
} from '../src/storybook/fake-server/deck-views.ts';
import { DEVICE_ID, issue, project, PROJECT_ID, world } from '../src/storybook/fixtures.ts';

const now = '2026-12-13T03:00:00.000Z';
const earlier = '2026-12-13T02:00:00.000Z';
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(now));
});
afterEach(() => {
  vi.useRealTimers();
});

it('同毫秒的项目活动逐项累加，低于最大时间的编辑也推进，执行设置和重复读取不推进', () => {
  const at = '2026-01-01T00:00:00.000Z';
  vi.setSystemTime(new Date(at));
  const issues = ['a', 'b'].map((id) => issue({ id, createdAt: at, updatedAt: at, revision: at }));
  const stage = new FakeServer(world({ issues, coordinators: [] }));
  // Each Issue independently advances past its own previous revision.
  vi.spyOn(stage, 'now').mockImplementation((after) =>
    new Date(Math.max(Date.now(), after ? Date.parse(after) + 1 : 0)).toISOString(),
  );
  const mark = () => projectList(stage).rows[0]!.watermark;
  expect(mark().activityTotal).toBe('3534451200002');
  stage.setIssue(stage.issue('a'), { title: '一' });
  stage.setIssue(stage.issue('a'), { title: '二' });
  const before = mark();
  expect(before.activityTotal).toBe('3534451200004');
  stage.setIssue(stage.issue('b'), { title: '三' });
  expect(mark()).toEqual({ ...before, activityTotal: '3534451200005' });
  const b = stage.issue('b');
  stage.setIssue(b, { run: { autoReview: !b.run.autoReview } });
  expect(mark()).toEqual({ ...before, activityTotal: '3534451200005' });
  for (const [id, total] of [
    ['c', '3534451200006'],
    ['d', '3534451200007'],
  ] as const) {
    const c = freshCoordinator(id, PROJECT_ID, DEVICE_ID, { project: 'p', device: 'd', cwd: '/' }, new Date(at));
    stage.world.coordinators!.push(c);
    expect(mark().activityTotal).toBe(total);
    c.demo.work.title = '改名';
    expect(mark().activityTotal).toBe(total);
  }
});

it('Web 假数据按 HTTP 样例累加 Issue、Coordinator、Thread 和最后一条评论位置', () => {
  const { projects } = deckExample(PROJECT_ID);
  const at = projects.asOf;
  const item = issue({ createdAt: at, updatedAt: at });
  const c = freshCoordinator('crd_a', PROJECT_ID, DEVICE_ID, { project: 'p', device: 'd', cwd: '/' }, new Date(at));
  c.demo.work.entries = [userSays(1, earlier, '开工'), userSays(2, at, '补充')];
  const stage = new FakeServer(world({ issues: [item], coordinators: [c] }));
  record(stage, item.id, 'queued', { kind: 'start' });
  record(stage, item.id, 'dequeued', { kind: 'start', outcome: 'dropped' });
  record(stage, item.id, 'comment', { text: '说明', author: { type: 'user' } });
  record(stage, item.id, 'queued', { kind: 'start' });
  expect(projectList(stage).rows[0]!.watermark).toEqual(projects.rows[0]!.watermark);
});

it('B6 撤队和纯执行取消都不占页，评论保留 action，创建者来自全部历史', () => {
  const item = issue({ state: 'dropped' });
  const { id, title, description } = item;
  const stage = new FakeServer(world({ issues: [item] }));
  record(stage, id, 'created', { title, description, extraRequirements: null });
  record(stage, id, 'queued', { kind: 'start' });
  record(stage, id, 'state_changed', { from: 'open', to: 'dropped', by: { type: 'user' } });
  record(stage, id, 'dequeued', { kind: 'start', outcome: 'dropped' });
  const end = record(stage, id, 'cancelled', {});
  const action = { activityId: end.id, kind: 'cancelled' } as const;
  record(stage, id, 'comment', { text: '说明', author: { type: 'user' }, action });
  const page = issueDetail(stage, id, { limit: 2 });
  expect(page.activities.map((a) => a.position)).toEqual([3, 6]);
  expect(page.activities[1]?.data).toMatchObject({ action });
  expect(page.issue.creator).toEqual({ type: 'user' });
  expect(page.nextBefore).toBe(3);
  const older = issueDetail(stage, id, { limit: 2, before: page.nextBefore! });
  expect(older.activities.map((a) => a.position)).toEqual([1]);
  expect(older.nextBefore).toBeNull();
});

it('混合编辑保留整条，执行配置、待合并和重复结束排除，状态按当时的历史判断', () => {
  const item = issue();
  const { id } = item;
  const stage = new FakeServer(world({ issues: [item, issue({ id: 'other' })] }));
  const model = { field: 'model', before: 'a', after: 'b' } as const;
  record(stage, id, 'edited', { changes: [model] });
  record(stage, 'other', 'cancelled', {});
  record(stage, id, 'edited', { changes: [model, { field: 'title', before: '旧', after: '新' }] });
  record(stage, id, 'accepted', { stage: 'to_merge' });
  record(stage, id, 'accepted', { stage: 'merged' });
  record(stage, id, 'accepted', {});
  record(stage, id, 'reopened', {});
  record(stage, id, 'cancelled', {});
  record(stage, id, 'state_changed', { from: 'dropped', to: 'open', by: { type: 'user' } });
  const page = issueDetail(stage, id);
  expect(page.activities.map((a) => a.position)).toEqual([3, 5, 7, 8, 9]);
  expect(page.activities[0]?.data).toMatchObject({ changes: [model, { field: 'title' }] });
  expect(page.issue.creator).toBeNull();
});

it('无结束时间的旧 Issue 放在 closed 最后，空时间游标可翻页，不计入最近和本周', () => {
  const issues = ['z', 'a', 'b'].map((id) =>
    issue({ id, state: 'done', createdAt: now, updatedAt: earlier, endedAt: id === 'z' ? earlier : null }),
  );
  const stage = new FakeServer(world({ issues }));
  expect
    .soft(projectList(stage).rows[0])
    .toMatchObject({ lastActivityAt: now, watermark: { issueUpdatedAt: earlier } });
  const first = issueList(stage, { group: 'closed', limit: 2 });
  expect(first.rows.map((r) => r.id)).toEqual(['z', 'a']);
  expect(JSON.parse(decodeURIComponent(first.nextCursor!))).toEqual([null, 'closed', 0, '', 'a', '']);
  const last = issueList(stage, { group: 'closed', cursor: first.nextCursor! });
  expect(last.rows.map((r) => r.id)).toEqual(['b']);
  expect(last.nextCursor).toBeNull();
  expect(last.counts).toEqual({ open: 0, recent: 1, closed: 3 });
  expect(stats(stage).totals.doneThisWeekCount).toBe(1);
});

it('同一毫秒的 ID 按 SQLite 二进制顺序翻页', () => {
  const stage = new FakeServer(world({ issues: ['a', 'B'].map((id) => issue({ id, createdAt: now })) }));
  const first = issueList(stage, { group: 'open', limit: 1 });
  expect(first.rows[0]?.id).toBe('B');
  expect(issueList(stage, { group: 'open', cursor: first.nextCursor! }).rows[0]?.id).toBe('a');
});

it('游标校验范围、组、排序段、时间与非空 ID', () => {
  const stage = new FakeServer(world());
  for (const [group, rank, time, id] of [
    ['closed', 1, now, 'a'],
    ['open', -1, now, 'a'],
    ['open', 3, now, 'a'],
    ['open', 0, '', 'a'],
    ['recent', 0, '', 'a'],
    ['closed', 0, 'bad', 'a'],
    ['open', 0, now, ''],
  ] as const) {
    const cursor = encodeURIComponent(JSON.stringify([null, group, rank, time, id]));
    expect
      .soft(() => issueList(stage, { group, cursor }))
      .toThrow(expect.objectContaining({ status: 400, code: 'invalid_request' }));
  }
  const cursor = encodeURIComponent(JSON.stringify([null, 'closed', 0, now, 'a']));
  expect(() => issueList(stage, { group: 'recent', cursor })).toThrow();
  expect(() => issueList(stage, { group: 'closed', projectId: PROJECT_ID, cursor })).toThrow();
});

it('关联只看同项目，Coordinator 按创建时间和 ID，标签按带入顺序，依赖按 ID', () => {
  const other = project({ id: 'other' });
  const item = issue({ id: 'main', dependsOn: ['z', 'foreign', 'a'] });
  const issues = [item, issue({ id: 'a' }), issue({ id: 'z' }), issue({ id: 'foreign', projectId: other.id })];
  const coordinators = ['b', 'a', 'z', 'outside'].map((id) => {
    const projectId = id === 'outside' ? other.id : PROJECT_ID;
    const c = freshCoordinator(
      id,
      projectId,
      DEVICE_ID,
      { project: 'p', device: 'd', cwd: '/' },
      new Date(id === 'z' ? earlier : now),
    );
    c.issueIds = ['main', 'z', 'foreign', 'a'];
    c.demo.work.entries = [userSays(1, now, '开工')];
    return c;
  });
  const stage = new FakeServer(world({ projects: [project(), other], issues, coordinators }));
  const main = issueList(stage, { group: 'open' }).rows.find((r) => r.id === item.id)!;
  const detail = issueDetail(stage, item.id).issue;
  expect.soft(main.openCoordinators.map((c) => c.id)).toEqual(['z', 'a', 'b']);
  expect.soft(detail.coordinators.map((c) => c.id)).toEqual(['z', 'a', 'b']);
  expect.soft(detail.dependsOn).toEqual(['a', 'z']);
  expect.soft(detail.dependencies.map((r) => r.id)).toEqual(['a', 'z']);
  const rows = coordinatorList(stage).rows;
  expect.soft(rows.find((r) => r.id === 'a')!.issues.map((r) => r.id)).toEqual(['main', 'z', 'a']);
  expect.soft(rows.find((r) => r.id === 'outside')!.issues.map((r) => r.id)).toEqual(['foreign']);
  expect(projectList(stage).rows.find((r) => r.id === PROJECT_ID)?.watermark.entryKey).toBe('a:1,b:1,z:1');
});
