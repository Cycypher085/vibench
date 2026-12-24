import { composeStory } from '@storybook/react-vite';
import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { waitFor, within } from 'storybook/test';
import { paths } from '@/app/paths.ts';
import { queryKeys } from '@/lib/query-keys.ts';
import { userSays, workerReply } from '@/storybook/coordinator/build.ts';
import meta, { Phone } from '@/pages/CoordinatorIssues.stories.tsx';
import { queryClient, server } from '@/storybook/runtime.ts';
import { ISSUES_ID, issuesWorld } from '@/storybook/scenes/coordinator-issues.ts';

// The phone places the reader once, at the reply it was opened at (use-mobile-reading.ts), and nothing
// moves them again for a change inside the Thread. The project's Issues reach the cards after that, the
// list not cached on a first visit: a card must be as tall before its list as with it (found, deleted)
// or without it (the read failed), or every card above the reply pushes it down.

const LONG = { timeout: 4000 };
const frames = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

async function openAtReply() {
  await page.viewport(375, 812);
  queryClient.removeQueries({ queryKey: queryKeys.issueRefs('p-vibench') });
  const world = issuesWorld();
  world.answers.listIssueRefs = { holdResponse: true };
  const url = paths.coordinator(ISSUES_ID, { target: { kind: 'reply', n: 8 } });
  const Work = composeStory({ ...Phone, play: undefined, parameters: { ...Phone.parameters, url, world } }, meta);
  await Work.run();
  const thread = await within(document.body).findByRole('main', { name: 'Thread' }, LONG);
  const reply = await within(thread).findByText(/手机版的通知记成了 #130/, undefined, LONG);
  await waitFor(() => expect(server.responseHeld('listIssueRefs')).toBe(true), LONG);
  await frames();
  return { thread, reply };
}

const heights = (thread: HTMLElement) =>
  [...thread.querySelectorAll<HTMLElement>('.th-issue')].map((card) => card.getBoundingClientRect().height);

test('列表到了，操作行不变高，定位到的回复不动', async () => {
  const { thread, reply } = await openAtReply();
  const before = { top: reply.getBoundingClientRect().top, heights: heights(thread) };
  expect(before.heights).toHaveLength(7);
  expect(new Set(before.heights)).toEqual(new Set([28]));

  server.releaseResponse('listIssueRefs');
  await waitFor(() => expect(thread.querySelector('button.th-issue')).not.toBeNull(), LONG);
  await frames();

  expect(reply.getBoundingClientRect().top - before.top).toBeCloseTo(0, 0);
  expect(heights(thread)).toEqual(before.heights);
});

test('列表读不到，操作行也不变高', async () => {
  const { thread, reply } = await openAtReply();
  const before = { top: reply.getBoundingClientRect().top, heights: heights(thread) };

  server.releaseResponse('listIssueRefs', { status: 500, code: 'internal', message: '读不到' });
  await waitFor(() => expect(queryClient.getQueryState(queryKeys.issueRefs('p-vibench'))?.status).toBe('error'), LONG);
  await frames();

  expect(reply.getBoundingClientRect().top - before.top).toBeCloseTo(0, 0);
  expect(heights(thread)).toEqual(before.heights);
});

test('手机翻到上一页，补到交回上面的写操作不推走正在看的交回', async () => {
  await page.viewport(375, 812);
  const world = issuesWorld();
  const work = world.coordinators![0]!.demo.work;
  const session = { id: 'as_guide', n: 1, who: 'guide' };
  const at = '2026-12-03T07:10:00.000Z';
  // The last page starts with the reply. All its writes are on the preceding page.
  work.entries = [
    ...work.entries.map((entry) => (entry.from === 'guide' ? { ...entry, session, turn: 1 } : entry)),
    { ...workerReply(14, at, 'guide', '搜索结果已高亮', { inBatch: 2 }), session, turn: 1 },
    ...Array.from({ length: 49 }, (_, i) => userSays(15 + i, at, '后续消息 ' + i)),
  ];
  work.blocks = [...work.blocks, { n: 2, state: 'done' }];
  const Work = composeStory({ ...Phone, play: undefined, parameters: { ...Phone.parameters, world } }, meta);
  await Work.run();
  const thread = await within(document.body).findByRole('main', { name: 'Thread' }, LONG);
  const earlier = await within(thread).findByText('更早的', undefined, LONG);
  const top = () => thread.querySelector('[data-anchor="14"]')!.getBoundingClientRect().top;
  thread.querySelector('.th-scroll')!.scrollTop = 0;
  await frames();
  const before = top();
  expect(thread.querySelector('[data-anchor="10"]')).toBeNull();
  earlier.click();
  await waitFor(() => expect(thread.querySelector('[data-anchor="10"]')).not.toBeNull(), LONG);
  await frames();
  expect(thread.querySelector('[data-block="2"] [data-anchor="10"]')).not.toBeNull();
  // useScrollAnchor corrects moves of 1px and up. WebKit rounds scrollTop to whole pixels.
  expect(Math.abs(top() - before)).toBeLessThan(1);
});
