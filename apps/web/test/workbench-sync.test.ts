import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { IssueActivity, WorkbenchList } from '../src/lib/api/types.ts';
import { isPushMaintained, queryKeys } from '../src/lib/query-keys.ts';
import { ServerSync } from '../src/lib/sync.ts';
import { at, issue, session } from './support/items.ts';
import { project } from '../src/storybook/fixtures.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
function setup() {
  const client = new QueryClient();
  const sync = new ServerSync(client, { listItems: async () => ({ items: [], hasMore: false, turnsBefore: 0 }) });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const list: WorkbenchList = { projects: [project({ id: 'prj_1' })], cards: [{ issue: issue(), glance: { category: { name: '进行中', type: 'in_progress' }, dependencies: [] } }] };
  client.setQueryData(queryKeys.workbench, list);
  return { client, sync, invalidate, list, get: () => client.getQueryData<WorkbenchList>(queryKeys.workbench)! };
}
it('Issue 和 session 推送更新卡片，旧 GET 不倒退，保留完整 glance', () => {
  const { sync, list, get } = setup();
  sync.storeIssue(issue({ updatedAt: at(5), run: { attention: { reason: 'error', since: at(5), note: null, reportId: null } } }));
  sync.storeSession(session({ updatedAt: at(6), waitingForUser: 'question' }));
  const merged = sync.freshWorkbench(list);
  expect(merged.cards[0]!.issue.run.attention?.reason).toBe('error');
  expect(merged.cards[0]!.issue.run.session?.waitingForUser).toBe('question');
  expect(get().cards[0]!.glance).toEqual(list.cards[0]!.glance);
});
it('首次 GET 在途前收到的 Issue 也合并，不伪造未读列表或丢掉新卡片', () => {
  const { client, sync, list } = setup();
  client.removeQueries({ queryKey: queryKeys.workbench });
  sync.storeIssue(issue({ id: 'new', updatedAt: at(5) }));
  expect(client.getQueryData(queryKeys.workbench)).toBeUndefined();
  expect(sync.freshWorkbench(list).cards.map(c => c.issue.id)).toEqual(['iss_1', 'new']);
});
it('新卡片先有空摘要，关注/状态/搁置变动一秒节流，普通更新不重读', async () => {
  const { sync, invalidate, get } = setup();
  sync.storeIssue(issue({ updatedAt: at(2), title: 'new title' }));
  await vi.advanceTimersByTimeAsync(1000);
  expect(invalidate).not.toHaveBeenCalled();
  sync.storeIssue(issue({ id: 'new', updatedAt: at(3) }));
  sync.storeIssue(issue({ updatedAt: at(4), run: { attention: { reason: 'turn_end', since: at(4), note: null, reportId: null } } }));
  expect(get().cards[1]!.glance.dependencies).toEqual([]);
  await vi.advanceTimersByTimeAsync(999);
  expect(invalidate.mock.calls.filter(([f]) => f?.queryKey?.[0] === 'workbench')).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(1);
  expect(invalidate.mock.calls.filter(([f]) => f?.queryKey?.[0] === 'workbench')).toHaveLength(1);
});
it('活动推送带完整 subject，旧读取不覆盖；同毫秒活动保持原序', async () => {
  const { sync, client } = setup();
  const a: IssueActivity = { id: 'z', issueId: 'iss_1', sessionId: null, sessionItemId: null, attention: null, kind: 'user_message', data: { excerpt: 'Hi', length: 2 }, subject: { delivery: 'pending' }, createdAt: at(1), updatedAt: at(1) };
  const b = { ...a, id: 'a' };
  client.setQueryData(queryKeys.activities('iss_1'), [a, b]);
  sync.applyPush({ type: 'issue.activity.updated', issueId: 'iss_1', activity: { ...a, updatedAt: at(3), subject: { delivery: 'delivered' } } });
  expect(sync.freshActivities('iss_1', [a, b]).map(a => [a.id, a.subject])).toEqual([['z', { delivery: 'delivered' }], ['a', { delivery: 'pending' }]]);
});
it('首次活动读取之前的推送保留完整对象', () => {
  const { sync } = setup();
  const activity: IssueActivity = { id: 'act', issueId: 'iss_1', sessionId: null, sessionItemId: null, attention: null, kind: 'future', data: {}, subject: { full: true }, createdAt: at(1), updatedAt: at(3) };
  sync.applyPush({ type: 'issue.activity.updated', issueId: 'iss_1', activity });
  expect(sync.freshActivities('iss_1', [])).toEqual([activity]);
});
it('晚到旧卡片摘要不覆盖较新 GET 摘要，旧会话更新不会替换当前会话', () => {
  const { client, sync, list } = setup();
  const planning = session({ id: 'planning', createdAt: at(1), updatedAt: at(2), planMode: true });
  const execution = session({ id: 'execution', createdAt: at(3), updatedAt: at(5), planMode: false });
  client.setQueryData(queryKeys.workbench, { ...list, cards: [{ issue: issue({ updatedAt: at(5), run: { session: execution, sessions: [planning, execution] } }), glance: { category: { name: '新类别', type: 'in_progress' }, dependencies: [] } }] });
  sync.storeSession({ ...planning, updatedAt: at(8), waitingForUser: 'plan' });
  const merged = sync.freshWorkbench(list);
  expect(merged.cards[0]!.glance.category.name).toBe('新类别');
  expect(merged.cards[0]!.issue.run.session?.id).toBe('execution');
});
it('首次 Workbench GET 在途收到的 session 推送不丢失，过期结束卡片移除', () => {
  const { client, sync, list } = setup();
  client.clear();
  sync.storeSession(session({ updatedAt: at(8), waitingForUser: 'question' }));
  expect(sync.freshWorkbench(list).cards[0]!.issue.run.session?.waitingForUser).toBe('question');
  sync.storeIssue(issue({ endedAt: '2020-01-01T00:00:00Z', updatedAt: at(9), run: { status: 'done' } }));
  expect(sync.freshWorkbench(list).cards).toEqual([]);
});
it('同毫秒推送 subject 胜过晚到读取，clear 后节流不污染新查询，dispose 清定时器', async () => {
  const { client, sync, invalidate } = setup();
  const a: IssueActivity = { id: 'a', issueId: 'iss_1', sessionId: null, sessionItemId: null, attention: null, kind: 'future', data: {}, subject: { state: 'new' }, createdAt: at(1), updatedAt: at(2) };
  sync.storeActivity(a);
  expect(sync.freshActivities('iss_1', [{ ...a, subject: { state: 'old' } }])[0]!.subject).toEqual({ state: 'new' });
  sync.storeIssue(issue({ updatedAt: at(5), run: { status: 'error' } }));
  client.clear(); client.setQueryData(queryKeys.workbench, { projects: [], cards: [] });
  await vi.advanceTimersByTimeAsync(1000);
  expect(invalidate).not.toHaveBeenCalled();
  sync.touchActivities('iss_1'); sync.dispose();
  expect(vi.getTimerCount()).toBe(0);
});
it('Issue、item、session 和活动都在 500ms 合并重读该 Issue 活动；重连重读两类查询', async () => {
  const { sync, invalidate, client } = setup();
  client.setQueryData(queryKeys.activities('iss_1'), []);
  sync.storeIssue(issue());
  sync.storeSession(session());
  sync.touchActivities('iss_1');
  await vi.advanceTimersByTimeAsync(500);
  expect(invalidate.mock.calls.filter(([f]) => f?.queryKey?.[0] === 'activities')).toHaveLength(1);
  expect(isPushMaintained(queryKeys.workbench)).toBe(false);
  expect(isPushMaintained(queryKeys.activities('iss_1'))).toBe(false);
  await sync.afterReady([]);
  const predicate = invalidate.mock.calls.at(-1)![0]!.predicate!;
  expect(predicate(client.getQueryCache().find({ queryKey: queryKeys.workbench })!)).toBe(true);
});

// An issue's submissions (verifications, Code Reviews, batches of artifacts) are not pushed as such:
// a submission pushes its artifacts (a batch's) and its activity, and either makes the list held
// read again, once for the burst (every file comes one after the other).
function submissions(client: QueryClient, issueId = 'iss_1') {
  client.setQueryData(queryKeys.submissions(issueId), []);
  return () => client.getQueryState(queryKeys.submissions(issueId))?.isInvalidated;
}
const artifact = (name: string, issueId = 'iss_1') => ({
  id: `ii_${name}`,
  issueId,
  type: 'artifact' as const,
  name,
  createdAt: at(1),
  updatedAt: at(2),
  versions: [],
});
const activity = (kind: string, issueId = 'iss_1', data: Record<string, unknown> = {}): IssueActivity =>
  ({ id: `act_${kind}`, issueId, sessionId: 'ses_4', sessionItemId: null, attention: null, kind, data, createdAt: at(1), updatedAt: at(1) }) as IssueActivity;
it('交上一批产物：产物的推送让提交重新读，一批里的几个产物只读一次', async () => {
  const { client, sync, invalidate } = setup();
  const stale = submissions(client);
  sync.applyPush({ type: 'issue.item.updated', issueId: 'iss_1', item: artifact('report.md') });
  sync.applyPush({ type: 'issue.item.updated', issueId: 'iss_1', item: artifact('login.png') });
  expect(stale()).toBe(false);
  await vi.advanceTimersByTimeAsync(500);
  expect(stale()).toBe(true);
  expect(invalidate.mock.calls.filter(([f]) => f?.queryKey?.[0] === 'submissions')).toHaveLength(1);
});
it.each([
  ['verification_submitted', { number: 1, verdict: 'fail' }],
  ['review_submitted', { number: 1 }],
  ['artifacts_submitted', { submissionId: 'sub_1', title: '调研报告', count: 2 }],
  ['verification_plan_uploaded', {}],
])('%s 的活动推送让提交重新读；plan 的推送、别的活动、别的 Issue 不会', async (kind, data) => {
  const { client, sync } = setup();
  const stale = submissions(client);
  const other = submissions(client, 'iss_2');
  sync.applyPush({ type: 'issue.item.updated', issueId: 'iss_1', item: { ...artifact('plan'), type: 'plan', name: null } });
  sync.applyPush({ type: 'issue.activity.updated', issueId: 'iss_1', activity: activity('agent_reply') });
  await vi.advanceTimersByTimeAsync(500);
  expect(stale()).toBe(false);
  sync.applyPush({ type: 'issue.activity.updated', issueId: 'iss_1', activity: activity(kind, 'iss_1', data) });
  await vi.advanceTimersByTimeAsync(500);
  expect(stale()).toBe(true);
  expect(other()).toBe(false);
});
it('没读过提交的 Issue：推送不凭空造出列表', async () => {
  const { client, sync } = setup();
  sync.applyPush({ type: 'issue.item.updated', issueId: 'iss_1', item: artifact('report.md') });
  sync.applyPush({ type: 'issue.activity.updated', issueId: 'iss_1', activity: activity('review_submitted', 'iss_1', { number: 1 }) });
  await vi.advanceTimersByTimeAsync(500);
  expect(client.getQueryData(queryKeys.submissions('iss_1'))).toBeUndefined();
});
it('会话推送里最近一次验证或 Code Review 变了（一次验证作废，Server 跳过它）：提交重新读；没变、或者手里没有这条会话时不读', async () => {
  const { client, sync } = setup();
  const stale = submissions(client);
  const submitted = { number: 2, verdict: 'pass', submittedAt: at(3) };
  sync.storeSession(session({ updatedAt: at(4), verification: submitted }));
  await vi.advanceTimersByTimeAsync(500);
  // The first copy held of the session: nothing to compare with.
  expect(stale()).toBe(false);
  sync.storeSession(session({ updatedAt: at(5), verification: submitted, busy: true }));
  await vi.advanceTimersByTimeAsync(500);
  expect(stale()).toBe(false);
  // Its latest verification was voided: the session goes back to the one before.
  sync.storeSession(session({ updatedAt: at(6), verification: { number: 1, verdict: 'fail', submittedAt: at(1) } }));
  await vi.advanceTimersByTimeAsync(500);
  expect(stale()).toBe(true);
  // An older copy that arrives late changes nothing.
  const again = submissions(client);
  sync.storeSession(session({ updatedAt: at(5), verification: submitted }));
  await vi.advanceTimersByTimeAsync(500);
  expect(again()).toBe(false);
  // A Code Review submitted: the session says so.
  const review = submissions(client);
  sync.storeSession(session({ updatedAt: at(7), verification: { number: 1, verdict: 'fail', submittedAt: at(1) }, review: { number: 1, submittedAt: at(7) } }));
  await vi.advanceTimersByTimeAsync(500);
  expect(review()).toBe(true);
});

// The project list's counts and stir (GET /api/projects) are not pushed: what changes them reads it again.
const projectReads = (invalidate: ReturnType<typeof setup>['invalidate']) =>
  invalidate.mock.calls.filter(([f]) => f?.queryKey?.[0] === 'projects');
it('项目列表的统计跟着 Issue 变：新 Issue、换类别、结束一秒后重读，改标题不重读', async () => {
  const { client, sync, invalidate } = setup();
  client.setQueryData(queryKeys.projects, [project({ id: 'prj_1' })]);
  sync.storeIssue(issue({ updatedAt: at(2), title: 'new title' }));
  await vi.advanceTimersByTimeAsync(1000);
  expect(projectReads(invalidate)).toHaveLength(0);
  sync.storeIssue(issue({ updatedAt: at(3), board: { categoryId: 'cat_review' } }));
  sync.storeIssue(issue({ id: 'new', updatedAt: at(3) }));
  await vi.advanceTimersByTimeAsync(999);
  expect(projectReads(invalidate)).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(1);
  expect(projectReads(invalidate)).toHaveLength(1);
  sync.storeIssue(issue({ updatedAt: at(4), endedAt: at(4), run: { status: 'done' } }));
  await vi.advanceTimersByTimeAsync(1000);
  expect(projectReads(invalidate)).toHaveLength(2);
});
it('没读过 Workbench（在看板上拖动）：按项目的 Issue 列表里的那一份判断换了类别', async () => {
  const { client, sync, invalidate } = setup();
  client.removeQueries({ queryKey: queryKeys.workbench });
  client.setQueryData(queryKeys.projects, [project({ id: 'prj_1' })]);
  client.setQueryData(queryKeys.issues('prj_1'), [issue({ projectId: 'prj_1', updatedAt: at(1) })]);
  sync.storeIssue(issue({ projectId: 'prj_1', updatedAt: at(2), title: '只改了标题' }));
  await vi.advanceTimersByTimeAsync(1000);
  expect(projectReads(invalidate)).toHaveLength(0);
  sync.storeIssue(issue({ projectId: 'prj_1', updatedAt: at(3), board: { categoryId: 'cat_review' } }));
  await vi.advanceTimersByTimeAsync(1000);
  expect(projectReads(invalidate)).toHaveLength(1);
});
