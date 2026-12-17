import { composeStory } from '@storybook/react-vite';
import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { userEvent, waitFor, within } from 'storybook/test';
import meta, { Walk } from '@/features/coordinator/CoordinatorWorkPage.stories.tsx';

// The Coordinator work page on a desktop (R10): the window gets narrower or shorter, and back, while
// the Thread is longer than a screen. A user at its end keeps seeing the last entry; a user reading
// further up keeps their place; an unsent draft stays as it is. Resized through the browser provider.
// The Thread keeps its own rules on the shared follower: at the end means within 24 px (the session
// pane's 160 would pull back someone 50 px up), and the user's own message does not pull a reader down.

const WalkStory = composeStory(Walk, meta);

/** Lets layout, ResizeObserver callbacks and the scrolls they cause run: two frames, no timer. */
const frames = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

function scroller(): HTMLElement {
  return document.querySelector<HTMLElement>('main[aria-label="Thread"] .scroll')!;
}

/** How far the Thread's end is below what shows. */
function below(): number {
  const element = scroller();
  return element.scrollHeight - element.clientHeight - element.scrollTop;
}

/** The walk story with its Thread past one screen: one message, the demo played to its end. */
async function longThread() {
  await page.viewport(1440, 900);
  await WalkStory.run();
  const canvas = within(document.body);
  const input = await canvas.findByRole('textbox', { name: '对 Coordinator 说，或用 @名字 对某个 Worker 说' });
  await userEvent.type(input, 'CLI 也要能搜{Enter}');
  const demo = canvas.getByRole('complementary', { name: '演示' });
  for (let step = 0; step < 4; step += 1) await userEvent.click(within(demo).getByRole('button', { name: /^下一步/ }));
  await waitFor(() => expect(scroller().scrollHeight).toBeGreaterThan(scroller().clientHeight + 300));
  await waitFor(() => expect(below()).toBeLessThanOrEqual(2));
  return input;
}

test('贴底时窗口缩窄、变矮再还原：一直看得到最后一条', async () => {
  await longThread();
  for (const [width, height] of [
    [1100, 900],
    [1440, 900],
    [1440, 600],
    [1440, 900],
  ] as const) {
    await page.viewport(width, height);
    await frames();
    await waitFor(() => expect(below(), `${width}×${height}`).toBeLessThanOrEqual(2));
  }
});

test('往上读的人：窗口变矮再还原不被拉回末尾，位置不动；缩窄后也不到末尾', async () => {
  await longThread();
  scroller().scrollBy({ top: -300, behavior: 'instant' });
  await frames();
  const before = scroller().scrollTop;
  await page.viewport(1440, 600);
  await frames();
  await frames();
  expect(Math.abs(scroller().scrollTop - before)).toBeLessThanOrEqual(2);
  expect(below()).toBeGreaterThan(400);
  await page.viewport(1440, 900);
  await frames();
  expect(Math.abs(scroller().scrollTop - before)).toBeLessThanOrEqual(2);
  await page.viewport(1100, 900);
  await frames();
  await frames();
  expect(below()).toBeGreaterThan(300);
  await page.viewport(1440, 900);
});

test('没发出去的草稿：窗口缩窄、变矮再还原，原样留着、焦点还在', async () => {
  const input = await longThread();
  await userEvent.type(input, '还没发的半句，窗口变了也要在');
  for (const [width, height] of [
    [1100, 900],
    [1440, 600],
    [1440, 900],
  ] as const) {
    await page.viewport(width, height);
    await frames();
    expect(input).toHaveValue('还没发的半句，窗口变了也要在');
    expect(input).toHaveFocus();
  }
});

test('离底 50px（大于 24、小于会话页的 160）：窗口变矮再还原都不被拉回末尾', async () => {
  await longThread();
  scroller().scrollBy({ top: -50, behavior: 'instant' });
  await frames();
  const before = scroller().scrollTop;
  expect(below()).toBeGreaterThan(24);
  expect(below()).toBeLessThan(160);
  for (const [width, height] of [
    [1440, 600],
    [1440, 900],
  ] as const) {
    await page.viewport(width, height);
    await frames();
    await frames();
    expect(Math.abs(scroller().scrollTop - before), `${width}×${height}`).toBeLessThanOrEqual(2);
  }
});

test('本人发送：在末尾时跟到自己的话；往上读时（含离底 50px）不跳到末尾', async () => {
  const input = await longThread();
  await userEvent.type(input, '在末尾说一句{Enter}');
  await frames();
  await waitFor(() => expect(below()).toBeLessThanOrEqual(2));
  for (const up of [300, 50]) {
    scroller().scrollBy({ top: -up, behavior: 'instant' });
    await frames();
    const before = scroller().scrollTop;
    await userEvent.type(input, `往上 ${up}px 时说一句{Enter}`);
    await frames();
    await frames();
    expect(Math.abs(scroller().scrollTop - before), `up ${up}`).toBeLessThanOrEqual(2);
    expect(below(), `up ${up}`).toBeGreaterThan(24);
    scroller().scrollTo({ top: scroller().scrollHeight, behavior: 'instant' });
    await frames();
  }
});
