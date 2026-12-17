import { composeStory } from '@storybook/react-vite';
import { notifyManager } from '@tanstack/react-query';
import { flushSync } from 'react-dom';
import { afterEach, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { waitFor, within } from 'storybook/test';
import { paths } from '@/app/paths.ts';
import mobileMeta, { OldReply } from '@/pages/CoordinatorMobile.stories.tsx';
import flowMeta, { LongThread } from '@/pages/CoordinatorMobileFlow.stories.tsx';
import pagesMeta from '@/pages/CoordinatorPages.stories.tsx';
import questionsMeta, { History, LongSource } from '@/pages/CoordinatorQuestions.stories.tsx';
import { storyRouter } from '@/storybook/route.ts';
import { queryClient } from '@/storybook/runtime.ts';
import { coordinatorWorld, LONG_ID, longCoordinator } from '@/storybook/scenes/coordinators.ts';

// The page takes the reader somewhere (a group card, a block, a reply) by setting the pane's `scrollTop`; the
// browser tells the scroll a frame later. Something new drawn in between must not put the reader back where they
// came from. Here the scroll is told only after the redraw, at each place the page moves a pane.

const LONG = { timeout: 4000 };
const canvas = () => within(document.body);
const frames = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
const THREAD = 'main[aria-label="Thread"] .th-scroll';
const SESSION = 'aside[aria-label="Workers"] .session-scroll';
const pane = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const button = (name: string | RegExp) => canvas().findByRole('button', { name }, LONG);

const late = (event: Event) => event.stopImmediatePropagation();
const hold = () => window.addEventListener('scroll', late, true);
const release = () => window.removeEventListener('scroll', late, true);
afterEach(release);

/** The reader scrolls: told at once, as a reader's own scroll is. */
async function readAt(element: HTMLElement, top: number) {
  element.scrollTop = top;
  element.dispatchEvent(new Event('scroll'));
  await frames();
}

/** What is loaded comes again, drawn before anything else happens. */
function redraw() {
  // Query puts the old object back for one that is equal: the copies differ, in nothing that is drawn.
  const again = (held?: { entries?: Map<number, unknown>; items?: object[] }) =>
    held && {
      ...held,
      ...(held.entries && { entries: new Map(held.entries) }),
      ...(held.items && { items: held.items.map((item) => ({ ...item, again: {} })) }),
    };
  notifyManager.setScheduler((run) => run());
  flushSync(() => {
    for (const { queryKey } of queryClient.getQueryCache().getAll())
      if (queryKey[0] === 'coordinator-thread' || queryKey[0] === 'timeline') queryClient.setQueryData(queryKey, again);
  });
  notifyManager.setScheduler((run) => void setTimeout(run, 0));
}

const top = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')!;
const { scrollIntoView } = Element.prototype;
afterEach(() => {
  Object.defineProperty(Element.prototype, 'scrollTop', top);
  Element.prototype.scrollIntoView = scrollIntoView;
});

/** Runs `then` once the page itself has moved something and is done with it, before the browser's next frame. */
function onceMoved(then: () => void) {
  const after = () => queueMicrotask(then);
  Object.defineProperty(Element.prototype, 'scrollTop', {
    ...top,
    set(this: Element, value: number) {
      top.set!.call(this, value);
      after();
    },
  });
  Element.prototype.scrollIntoView = function (...args) {
    scrollIntoView.apply(this, args);
    after();
  };
}

/** `go` moves the pane from where the reader is; drawn anew before the scroll is told, it stays there. */
async function stays(selector: string, go: () => unknown, arrived: () => boolean) {
  expect(arrived()).toBe(false);
  hold();
  let drawn: { there: number; after: number; stayed: boolean } | undefined;
  onceMoved(() => {
    if (drawn || !arrived()) return;
    const there = pane(selector).scrollTop;
    drawn = { there, after: there, stayed: true };
    redraw();
    Object.assign(drawn, { after: pane(selector).scrollTop, stayed: arrived() });
  });
  await go();
  await waitFor(() => expect(drawn).toBeDefined(), LONG);
  expect(drawn!.stayed, `drawn anew: from ${drawn!.there} to ${drawn!.after}`).toBe(true);
  release();
  await frames();
  expect(arrived(), `told the scroll: at ${pane(selector).scrollTop}`).toBe(true);
}

/** How far below the pane's top it is. */
const below = (selector: string, inner: string) => {
  const element = pane(selector).querySelector(inner);
  return element ? element.getBoundingClientRect().top - pane(selector).getBoundingClientRect().top : NaN;
};
const near = (distance: number, to: number) => Math.abs(distance - to) < 2;
const atEnd = (selector: string) => {
  const { scrollHeight, scrollTop, clientHeight } = pane(selector);
  return scrollHeight - scrollTop - clientHeight < 2;
};

test('从回答的气泡回到提问的组卡', async () => {
  await page.viewport(1440, 900);
  await composeStory({ ...History, play: undefined }, questionsMeta).run();
  const note = await button('回答 Q1');
  await canvas().findByRole('region', { name: '问题组 Q1' }, LONG);
  await frames();
  await readAt(pane(THREAD), 0);
  await stays(
    THREAD,
    () => note.click(),
    () => near(below(THREAD, '[data-group]'), 24),
  );
});

/** The Router stopped on block 50 of 60, the reader's page open on it; `again` is its row pressed once more. */
async function stoppedRouter() {
  await page.viewport(1440, 500);
  const record = longCoordinator();
  const { work } = record.demo;
  record.demo.work = {
    ...work,
    router: {
      ...work.router,
      state: 'stopped',
      reason: { code: 'session_failed', entry: 100, error: 'terminated', final: true },
    },
    blocks: work.blocks.map((block) => (block.n === 50 ? { ...block, state: 'processing' as const } : block)),
  };
  const url = paths.coordinator(LONG_ID, { target: { kind: 'router' } });
  const world = coordinatorWorld({ coordinators: [record] });
  await composeStory({ parameters: { url, world } }, pagesMeta).run();
  await waitFor(() => expect(pane(THREAD).querySelector('[data-block="50"]')).not.toBeNull(), LONG);
  await frames();
  return {
    again: () => storyRouter.current!.navigate(url, { state: { focus: 'again' } }),
    inView: () => below(THREAD, '[data-block="50"]') >= -1,
  };
}

test('再点一次停下的 Router：回到停下的那一块', async () => {
  const { again, inView } = await stoppedRouter();
  await readAt(pane(THREAD), pane(THREAD).scrollHeight - pane(THREAD).clientHeight - 100);
  await stays(THREAD, again, inView);
});

test('在末尾时再点一次停下的 Router：到了那一块，底下长高也不被拉回末尾', async () => {
  const { again, inView } = await stoppedRouter();
  await readAt(pane(THREAD), pane(THREAD).scrollHeight);
  expect(inView()).toBe(false);
  hold();
  await again();
  await waitFor(() => expect(inView()).toBe(true), LONG);
  const more = document.createElement('div');
  more.style.height = '400px';
  pane(THREAD).querySelector('.th')!.append(more);
  await frames();
  expect(inView(), `at ${pane(THREAD).scrollTop}`).toBe(true);
});

test('手机上往上翻着旧消息时提交：到自己的回答', async () => {
  await page.viewport(390, 700);
  await composeStory({ ...LongThread, play: undefined }, flowMeta).run();
  await userEvent.click(await button(/trigram.*建议/).catch(() => canvas().findByText(/trigram/)));
  await frames();
  await readAt(pane(THREAD), 0);
  const submit = await button('提交');
  await stays(
    THREAD,
    () => submit.click(),
    () => atEnd(THREAD) && !!within(pane(THREAD)).queryByText(/trigram/, { selector: '.ub-line' }),
  );
});

test('手机上去另一条较早的回复', async () => {
  await page.viewport(390, 700);
  await composeStory({ ...OldReply, play: undefined }, mobileMeta).run();
  await canvas().findByText('第 5 个回答', undefined, LONG);
  await frames();
  await readAt(pane(THREAD), pane(THREAD).scrollTop + 60);
  const reply = paths.coordinator(LONG_ID, { target: { kind: 'reply', n: 6 } });
  await stays(
    THREAD,
    () => storyRouter.current!.navigate(reply, { replace: true }),
    () => near(below(THREAD, '[data-anchor="6"]'), 20),
  );
});

test('从答题面板到 Worker 会话里的那条回复', async () => {
  await page.viewport(1440, 330);
  await composeStory({ ...LongSource, play: undefined }, questionsMeta).run();
  await (await button('最大化')).click();
  await (await button('查看完整消息')).click();
  await waitFor(() => expect(pane(SESSION)).not.toBeNull(), LONG);
  await waitFor(() => expect(pane(SESSION).querySelector('.reply')).not.toBeNull(), LONG);
  await frames();
  await frames();
  await readAt(pane(SESSION), 0);
  const source = await button('查看完整消息');
  await stays(
    SESSION,
    () => source.click(),
    () => near(below(SESSION, '.reply'), 16),
  );
});
