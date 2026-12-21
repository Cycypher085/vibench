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

/** The button at the Thread's bottom right, by its name; null when it is not there. */
const latest = (name: string) => within(document.body).queryByRole('button', { name });

test('回到最新：往上翻过半屏才出现；自己发的不算新内容，来了回复变「有新内容」；点了到底，之后接着跟随', async () => {
  const input = await longThread();
  expect(latest('回到最新')).toBeNull();
  scroller().scrollBy({ top: -scroller().clientHeight, behavior: 'instant' });
  await frames();
  await waitFor(() => expect(latest('回到最新')).not.toBeNull());
  await userEvent.type(input, '往上读时说一句{Enter}');
  await frames();
  expect(latest('回到最新')).not.toBeNull();
  expect(latest('有新内容，读到最新')).toBeNull();
  const demo = within(document.body).getByRole('complementary', { name: '演示' });
  await userEvent.click(within(demo).getByRole('button', { name: /^下一步/ }));
  const news = await within(document.body).findByRole('button', { name: '有新内容，读到最新' });
  expect(below()).toBeGreaterThan(24);
  await userEvent.click(news);
  await waitFor(() => expect(below()).toBeLessThanOrEqual(2));
  expect(latest('回到最新')).toBeNull();
  expect(latest('有新内容，读到最新')).toBeNull();
  await userEvent.type(input, '到底以后再说一句{Enter}');
  await userEvent.click(within(demo).getByRole('button', { name: /^下一步/ }));
  await frames();
  await waitFor(() => expect(below()).toBeLessThanOrEqual(2));
});

test('从「我的消息」跳到最早的一句：落在那句、描圈、放开跟随，「回到最新」出现', async () => {
  await longThread();
  await userEvent.click(within(document.body).getByRole('button', { name: '我的消息' }));
  const list = await within(document.body).findByRole('listbox', { name: '我的消息' });
  const [first] = within(list).getAllByRole('option');
  await userEvent.click(first!);
  await waitFor(() => expect(document.querySelector('.th [data-lit]')).not.toBeNull());
  await frames();
  const lit = document.querySelector<HTMLElement>('.th [data-lit]')!;
  const top = lit.getBoundingClientRect().top - scroller().getBoundingClientRect().top;
  expect(Math.abs(top - 24)).toBeLessThanOrEqual(2);
  expect(below()).toBeGreaterThan(24);
  await waitFor(() => expect(latest('回到最新')).not.toBeNull());
});
