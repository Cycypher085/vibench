import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { InfiniteQueryObserver, QueryClient } from '@tanstack/react-query';
import { deckExample } from '../../../packages/http/test/fixtures/deck.ts';
import { createApiClient } from '../src/lib/api/client.ts';
import type { DeckIssuesQuery, DeckIssuesResponse } from '../src/lib/api/types.ts';
import { DeckDrafts } from '../src/lib/deck-draft.ts';
import { FILTER_DELAY, type IssueFilter, settleFilter, typeFilter } from '../src/lib/deck-issue-filter.ts';
import { deckQueries } from '../src/lib/deck-queries.ts';

const s = deckExample();
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** What the input does: every change replaces the timer of the one before. */
function input(drafts = new DeckDrafts(), scope: string | null = null) {
  const slot = drafts.slot<IssueFilter>('filter', scope);
  let cancel: (() => void) | undefined;
  return {
    slot,
    q: () => slot.get()?.q ?? '',
    type(text: string) {
      cancel?.();
      typeFilter(slot, text);
      cancel = settleFilter(slot);
    },
    leave: () => cancel?.(),
  };
}

it('停下 200 毫秒才换筛选词，输入原样保留，首尾空格不算', () => {
  const box = input();
  box.type(' Is');
  vi.advanceTimersByTime(FILTER_DELAY - 1);
  box.type(' Issue ');
  vi.advanceTimersByTime(FILTER_DELAY - 1);
  expect(box.slot.get()).toEqual({ text: ' Issue ', q: '' });
  vi.advanceTimersByTime(1);
  expect(box.slot.get()).toEqual({ text: ' Issue ', q: 'Issue' });
  box.type(' Issue');
  expect(vi.getTimerCount()).toBe(0);
  expect(box.slot.get()).toEqual({ text: ' Issue', q: 'Issue' });
});

it('清空立即生效，接着再输入不会闪回旧的筛选词', () => {
  for (const blank of ['', '  ']) {
    const box = input();
    box.type('旧');
    vi.advanceTimersByTime(FILTER_DELAY);
    box.type(blank);
    expect(box.q()).toBe('');
    box.type('新');
    expect(box.q()).toBe('');
    vi.advanceTimersByTime(FILTER_DELAY);
    expect(box.q()).toBe('新');
  }
});

it('各范围各自保留，离开时没停稳的词回来后接着算，换登录就没有了', () => {
  const drafts = new DeckDrafts();
  const all = input(drafts);
  const one = input(drafts, 'p');
  all.type('全部的');
  vi.advanceTimersByTime(FILTER_DELAY);
  one.type('项目的');
  one.leave();
  vi.advanceTimersByTime(FILTER_DELAY);
  expect([all.q(), one.q()]).toEqual(['全部的', '']);
  settleFilter(one.slot);
  vi.advanceTimersByTime(FILTER_DELAY);
  expect([all.q(), one.q()]).toEqual(['全部的', '项目的']);
  drafts.clear();
  expect(input(drafts).slot.get()).toBeUndefined();
});

it('请求带筛选词，读取期间保留上一次的结果并说明它是哪个词的，翻页带同一个词', async () => {
  const api = createApiClient({ fetch: async (path) => Promise.reject(Error(path)) });
  const replies = new Map<string, PromiseWithResolvers<DeckIssuesResponse>>();
  const asked: DeckIssuesQuery[] = [];
  vi.spyOn(api, 'listDeckIssues').mockImplementation((query) => {
    asked.push(query);
    const reply = Promise.withResolvers<DeckIssuesResponse>();
    replies.set((query.q ?? '') + (query.cursor ?? ''), reply);
    return reply.promise;
  });
  const answer = async (key: string, id: string, nextCursor: string | null = null) => {
    replies.get(key)!.resolve({ ...s.issues, nextCursor, rows: [{ ...s.issues.rows[0]!, id }] });
    await vi.advanceTimersByTimeAsync(0);
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const read = deckQueries(api);
  const list = new InfiniteQueryObserver(client, read.issues(null, 'open'));
  const off = list.subscribe(() => {});
  const shown = () => {
    const { data } = list.getCurrentResult();
    return data && [data.q, ...data.rows.map((row) => row.id)];
  };

  await answer('', 'all');
  list.setOptions(read.issues(null, 'open', { q: 'a' }));
  expect(shown()).toEqual(['', 'all']);
  await answer('a', 'first', 'next');
  expect(shown()).toEqual(['a', 'first']);
  void list.fetchNextPage();
  await vi.advanceTimersByTimeAsync(0);
  await answer('anext', 'second');
  expect(shown()).toEqual(['a', 'first', 'second']);

  list.setOptions(read.issues(null, 'open', { q: 'ab' }));
  expect(shown()).toEqual(['a', 'first', 'second']);
  list.setOptions(read.issues(null, 'open'));
  expect(shown()).toEqual(['', 'all']);
  // Another project's rows are never a stand-in for this one's.
  list.setOptions(read.issues('p', 'open', { q: 'a' }));
  expect(shown()).toBeUndefined();
  expect(asked.slice(0, 5)).toEqual([
    { group: 'open' },
    { group: 'open', q: 'a' },
    { group: 'open', q: 'a', cursor: 'next' },
    { group: 'open', q: 'ab' },
    { group: 'open' },
  ]);
  off();
  client.clear();
});
