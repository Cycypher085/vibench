import { composeStory } from '@storybook/react-vite';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { within } from 'storybook/test';
import meta, { CloseNext } from '@/pages/CoordinatorMobile.stories.tsx';
import { NEXT_DISMISS_MS, NEXT_UNDO_MS } from '@/lib/next-dismissal.ts';

// The phone's line to the next item, closed (kb/plans/2026-12-21-next-item/index.md): the line saying so
// goes after a few seconds, and the hour is kept until it has passed, when the line comes back without a
// reload, on the page's own clock. The timers and the clock are fake ones that also run with the real
// clock (shouldAdvanceTime), so the story's steps and findBy work; the seconds and the hour are not waited.

/** How often the page's `now` moves on (useNow). */
const TICK = 30_000;
const canvas = () => within(document.body);
const frames = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

afterEach(() => {
  vi.useRealTimers();
});

async function advance(ms: number) {
  await frames();
  await vi.advanceTimersByTimeAsync(ms);
  await frames();
}

test('关闭后提示行几秒后消失，这一行一小时内不回来，过了一小时自己回来', async () => {
  await page.viewport(375, 812);
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    shouldAdvanceTime: true,
  });
  await composeStory(CloseNext, meta).run();
  const next = () => canvas().queryByRole('button', { name: /^前往下一件：/ });

  await advance(NEXT_UNDO_MS);
  expect(canvas().queryByText(/已关闭/)).toBeNull();
  expect(next()).toBeNull();
  expect(document.querySelector('.mob-next-line')).toBeNull();

  // The clock jumps without firing every timer of the hour on the way; the page's next tick (30 s) reads it.
  vi.setSystemTime(Date.now() + NEXT_DISMISS_MS - NEXT_UNDO_MS - 60_000);
  await advance(TICK);
  expect(next()).toBeNull();

  vi.setSystemTime(Date.now() + 60_000);
  await advance(TICK);
  expect(next()).not.toBeNull();
});
