import { composeStory } from '@storybook/react-vite';
import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { within } from 'storybook/test';
import meta, { Work } from '@/pages/CoordinatorOverview.stories.tsx';
// The viewer brings these in on the work page as well: here on purpose, however the page comes to load them.
import '@/features/coordinator/acceptance-page.css';

// The line under the input on the desktop: Autopilot is as wide as its words, the commands follow it, and the
// room left over is before the search. An acceptance page's styles once stretched Autopilot over that room.
// Only a browser lays this out.

test('输入框下面这一行：Autopilot 不被撑宽，Recap、Overview 紧跟着它，空出来的在搜索前面', async () => {
  await page.viewport(1440, 800);
  await composeStory({ ...Work, parameters: { ...meta.parameters, ...Work.parameters } }, meta).run();
  const button = (name: string | RegExp) => within(document.body).findByRole('button', { name }, { timeout: 4000 });
  const recap = await button('Recap');
  const line = recap.closest<HTMLElement>('.under')!;
  const [autopilot, overview, search] = [line.firstElementChild!, await button('Overview'), await button(/搜索/)];
  expect(autopilot).toHaveTextContent('Autopilot');

  const words = document.createRange();
  words.selectNodeContents(autopilot);
  const end = (element: Element) => element.getBoundingClientRect().right;
  const start = (element: Element) => element.getBoundingClientRect().left;
  expect(end(autopilot) - words.getBoundingClientRect().right, 'Autopilot 字后面的空白').toBeLessThan(1);
  expect(start(recap) - end(autopilot), 'Autopilot 到 Recap').toBeCloseTo(14, 0);
  expect(start(overview) - end(recap), 'Recap 到 Overview').toBeCloseTo(8, 0);
  expect(start(search) - end(overview), 'Overview 到搜索').toBeGreaterThan(100);
});
