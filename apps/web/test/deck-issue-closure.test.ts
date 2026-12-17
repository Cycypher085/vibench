import { InfiniteQueryObserver, QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { deckExample } from '../../../packages/http/test/fixtures/deck.ts';
import type { DeckActivity, IssueActivity } from '../src/lib/api/types.ts';
import { closure, closurePage } from '../src/lib/deck-issues.ts';
import { deckQueries } from '../src/lib/deck-queries.ts';
import { FakeServer } from '../src/storybook/fake-server.ts';
import { issue, world } from '../src/storybook/fixtures.ts';

const { detail, changes } = deckExample();
const { id } = detail.issue;
const endedAt = detail.asOf;
const close = { ...detail.activities[0]!, kind: 'state_changed', data: changes.state_changed } as const;
const by = close.data.by;
const comments = (n: number) => Array.from({ length: n }, (_, i) => ({ ...detail.activities[2]!, id: 'comment-' + i }));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function drawer(activities: IssueActivity[], end: string | null = endedAt) {
  const item = issue({ id, state: 'dropped', endedAt: end, run: { status: 'running', endedAt: null } });
  const { api } = new FakeServer(world({ issues: [item], activities }));
  const reads = vi.spyOn(api, 'getDeckIssue');
  const client = new QueryClient();
  const observer = new InfiniteQueryObserver(client, deckQueries(api).issue(id));
  const stop = observer.subscribe(() => {});
  const current = () => observer.getCurrentResult();
  const author = () => {
    const data = current().data!;
    return closure(data.issue, data.activities)?.by;
  };
  const dispose = () => {
    stop();
    client.clear();
  };
  return { current, author, reads, dispose };
}

it.each([
  [49, []],
  [50, [62]],
  [100, [112, 62]],
] as const)('外部关闭后有 %i 条评论，只补到关闭人所在页，保留更早的手动分页', async (count, cursors) => {
  const { current, author, reads, dispose } = drawer([
    ...comments(60).map((a) => ({ ...a, id: 'old-' + a.id })),
    close,
    ...comments(count),
  ]);
  await vi.runAllTimersAsync();
  for (const before of cursors) {
    expect(author()).toBeUndefined();
    expect(closurePage(current())).toBe(before);
    const fetch = current().fetchNextPage;
    void fetch({ cancelRefetch: false });
    // The effect's dependencies stay put while fetching. Even a repeated effect joins the read.
    expect(closurePage(current())).toBe(before);
    expect(current().fetchNextPage).toBe(fetch);
    void current().fetchNextPage({ cancelRefetch: false });
    await vi.runAllTimersAsync();
  }
  expect(author()).toEqual(by);
  expect(current().hasNextPage).toBe(true);
  expect(closurePage(current())).toBeNull();
  expect(reads.mock.calls.map(([, q]) => q?.before)).toEqual([undefined, ...cursors]);
  dispose();
});

it('补读失败保留评论和关闭时间，停止自动补读，重试成功后可以继续', async () => {
  const { current, author, reads, dispose } = drawer([close, ...comments(50)]);
  await vi.runAllTimersAsync();
  expect(closurePage(current())).toBe(2);
  reads.mockRejectedValueOnce(new Error('断线'));
  await current().fetchNextPage();
  expect(current().isFetchNextPageError).toBe(true);
  expect(current().data?.activities).toHaveLength(50);
  expect(current().data?.issue.endedAt).toBe(endedAt);
  expect(closurePage(current())).toBeNull();
  expect(reads).toHaveBeenCalledTimes(2);
  void current().refetch();
  expect(closurePage(current())).toBeNull();
  await vi.runAllTimersAsync();
  expect(closurePage(current())).toBe(2);
  void current().fetchNextPage();
  await vi.runAllTimersAsync();
  expect(author()).toEqual(by);
  expect(closurePage(current())).toBeNull();
  expect(reads).toHaveBeenCalledTimes(4);
  dispose();
});

it('没有历史、没有关闭时间、已重开或断线时不追页，也不猜作者', async () => {
  for (const [history, end] of [
    [[], endedAt],
    [comments(51), null],
  ] as const) {
    const { current, author, reads, dispose } = drawer([...history], end);
    await vi.runAllTimersAsync();
    expect(author()).toBeUndefined();
    expect(closurePage(current())).toBeNull();
    expect(reads).toHaveBeenCalledTimes(1);
    dispose();
  }
  const { current, dispose } = drawer(comments(51));
  await vi.runAllTimersAsync();
  const data = current().data!;
  expect(closurePage({ ...current(), isPaused: true })).toBeNull();
  expect(closurePage({ ...current(), data: { ...data, issue: { ...data.issue, state: 'open' } } })).toBeNull();
  void current().fetchNextPage();
  await vi.runAllTimersAsync();
  expect(closurePage(current())).toBeNull();
  dispose();
});

it('同毫秒重开再关以最后一次为准，旧页收尾不沿用上次关闭人', () => {
  const closed = { ...detail.issue, state: 'dropped', endedAt };
  const reopen: DeckActivity = {
    ...close,
    id: 'reopen',
    position: 2,
    data: { from: 'dropped', to: 'open', by: { type: 'user' } },
  };
  const again: DeckActivity = { ...close, id: 'again', position: 3, data: { ...close.data, by: { type: 'user' } } };
  expect(closure(closed, [close, reopen, again])?.by).toEqual({ type: 'user' });
  expect(closure(closed, [close, reopen, { ...again, kind: 'cancelled', data: {} }])).toBeUndefined();
});
