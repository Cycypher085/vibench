import { composeStory } from '@storybook/react-vite';
import { expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { waitFor, within } from 'storybook/test';
import meta from '@/pages/CoordinatorQuota.stories.tsx';
import {
  agyLeft,
  bothAgents,
  claudeLeft,
  claudeOnly,
  codexLeft,
  quotaWorld,
  threeAgents,
} from '@/storybook/scenes/coordinator-quota.ts';

// The work page's head with the quota button, at every width the page gives it (plan 2026-12-16-topbar-quota B):
// one line, nothing past its edge, the title still to be read, and what is on the right whole and pressable.
// The panel stays within the window. Only a browser lays this out.

const canvas = () => within(document.body);
const LONG = { timeout: 4000 };
const frames = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

const AGENTS = [claudeLeft(100, 100), codexLeft(100), agyLeft(91)];
const WORKERS = [claudeOnly, bothAgents, threeAgents];

for (const [index, workers] of WORKERS.entries()) {
  const count = index + 1;
  test(`${count} 种 Agent：1440、1280、1024 和手机 390，顶栏一行放得下，标题看得到开头，面板不出窗口`, async () => {
    await page.viewport(1440, 800);
    const world = quotaWorld({ agents: AGENTS, workers: workers() });
    await composeStory({ parameters: { ...meta.parameters, world } }, meta).run();
    const wrong: string[] = [];
    for (const width of [1440, 1280, 1024, 390]) {
      await page.viewport(width, 800);
      // The phone's page is drawn anew: not the head of the width before.
      await waitFor(() => expect(!!document.querySelector('.crd.mobile')).toBe(width < 768));
      await frames();
      const button = await canvas().findByRole('button', { name: /^剩余额度/ }, LONG);
      const head = button.closest<HTMLElement>('.head')!;
      const edge = head.getBoundingClientRect();
      const title = head.querySelector<HTMLElement>('.title-btn > span')!.getBoundingClientRect();
      if (button.querySelectorAll('.q').length !== count) wrong.push(`${width} 读数不是 ${count} 个`);
      if (head.scrollWidth > head.clientWidth) wrong.push(`${width} 顶栏溢出 ${head.scrollWidth - head.clientWidth}`);
      if (title.width < 48) wrong.push(`${width} 标题只剩 ${title.width}`);
      let end = edge.left;
      for (const item of head.querySelectorAll<HTMLElement>('.title-btn, .rstate, .qt, .head-r > .ib, .mob-icon')) {
        const box = item.getBoundingClientRect();
        if (item.matches('.mob-icon:first-child')) {
          end = box.right;
          continue;
        }
        if (box.left < end - 0.5 || box.right > edge.right + 0.5) wrong.push(`${width} ${item.className} 叠住或出界`);
        end = box.right;
      }
      for (const number of button.querySelectorAll<HTMLElement>('.n'))
        if (number.getClientRects().length > 1) wrong.push(`${width} 数字换行`);

      await userEvent.click(button);
      const panel = await canvas().findByRole('dialog', { name: '剩余额度' }, LONG);
      await Promise.all(panel.getAnimations().map((animation) => animation.finished));
      const box = panel.getBoundingClientRect();
      if (box.left < 0 || box.right > window.innerWidth || box.bottom > window.innerHeight)
        wrong.push(`${width} 面板出窗口`);
      if (panel.scrollWidth > panel.clientWidth) wrong.push(`${width} 面板横向溢出`);
      if (width === 390) {
        const beside = canvas().getByRole('button', { name: '关掉剩余额度' });
        await userEvent.click(beside, { position: { x: 5, y: 700 } });
      } else await userEvent.keyboard('{Escape}');
    }
    expect(wrong).toEqual([]);
  });
}
