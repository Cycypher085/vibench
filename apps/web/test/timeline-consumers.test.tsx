import { QueryClientProvider } from '@tanstack/react-query';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { useTimeline } from '../src/app/queries.ts';
import { api, queryClient, stream, sync } from '../src/app/runtime.ts';
import { queryKeys } from '../src/lib/query-keys.ts';
import { timelineFromPage, type Timeline } from '../src/lib/timeline.ts';
import { assistantText, at } from './support/items.ts';

let root: Root | undefined;
afterEach(() => {
  root?.unmount(); root = undefined;
  stream.stop(); queryClient.clear(); vi.restoreAllMocks();
  document.body.replaceChildren();
});

function Reader() { useTimeline('ses_1'); return null; }
function mount(first: boolean, second: boolean) {
  flushSync(() => root!.render(<QueryClientProvider client={queryClient}>
    {first && <Reader key="pending-action" />}
    {second && <Reader key="session-pane" />}
  </QueryClientProvider>));
}

it('订阅一直不接通：第一页照样读出来', async () => {
  const container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  vi.spyOn(api, 'listItems').mockResolvedValue({ items: [assistantText(50)], hasMore: true, turnsBefore: 0 });
  mount(false, true);
  // Well within the 2.5 seconds the page once waited for the push channel.
  await vi.waitFor(() => expect(queryClient.getQueryData<Timeline>(queryKeys.timeline('ses_1'))?.items).toEqual([assistantText(50)]), { timeout: 1000 });
  expect(stream.isReady('ses_1')).toBe(false);
});

it('待你处理区和 Session 栏共读时间线：一个卸载后范围外推送仍在翻页时合并', async () => {
  const container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  queryClient.setQueryData(queryKeys.timeline('ses_1'), timelineFromPage({ items: [assistantText(50)], hasMore: true, turnsBefore: 0 }));
  mount(true, true);
  const update = { ...assistantText(1), text: '范围外推送的新内容', updatedAt: at(8) };
  sync.storeItem(update);
  mount(false, true);
  vi.spyOn(api, 'listItems').mockResolvedValue({ items: [{ ...update, text: '相同时间的旧 HTTP 副本' }], hasMore: false, turnsBefore: 0 });
  await sync.loadOlder('ses_1');
  expect(queryClient.getQueryData<Timeline>(queryKeys.timeline('ses_1'))!.items[0]).toEqual(update);
});

it('最后一个时间线使用者卸载后释放暂存，重复卸载不影响下次订阅', async () => {
  const container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  queryClient.setQueryData(queryKeys.timeline('ses_1'), timelineFromPage({ items: [assistantText(50)], hasMore: true, turnsBefore: 0 }));
  mount(true, true);
  sync.storeItem({ ...assistantText(1), text: '离开之前的推送', updatedAt: at(8) });
  mount(false, false);
  mount(false, true);
  vi.spyOn(api, 'listItems').mockResolvedValue({ items: [assistantText(1, '重新进入后的 HTTP 副本')], hasMore: false, turnsBefore: 0 });
  await sync.loadOlder('ses_1');
  expect(queryClient.getQueryData<Timeline>(queryKeys.timeline('ses_1'))!.items[0]).toMatchObject({ text: '重新进入后的 HTTP 副本' });
});
