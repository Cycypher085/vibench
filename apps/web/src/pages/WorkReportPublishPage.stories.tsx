import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { paths } from '@/app/paths.ts';
import { DATA_MARK, TEMPLATE_PATH } from '@vibench/work-report/template.ts';
import type { World } from '@/storybook/fake-server.ts';
import { storyRouter } from '@/storybook/route.ts';
import { coordinatorWorld } from '@/storybook/scenes/coordinators.ts';
import { publishScene, workReportScene } from '@/storybook/scenes/work-report.ts';
import { WorkReportPublishPage } from './WorkReportPublishPage.tsx';

// 准备公开 (kb/plans/2026-12-17-work-report「7. 准备公开」) on the one-day record: the four groups, the
// rewrite running, stopped halfway or failed, and coming in starting it. scenes/work-report.ts's publishScene.

const REPORTS = (): World['workReports'] => ({
  'c-groups': publishScene('groups'),
  'c-done': publishScene('done'),
  'c-fresh': publishScene('fresh'),
  'c-running': publishScene('running'),
  'c-failed': publishScene('failed'),
  'c-release': publishScene('groups'),
  'c-confirmed': publishScene('confirmed'),
  'c-changed': publishScene('changed'),
  'c-offline': { ...publishScene('done'), commits: { state: 'unavailable', reason: 'Mac mini 没连上' } },
  'c-search': workReportScene('optimize'),
});
const at = (id: string) => ({
  url: paths.coordinatorReportPublish(id),
  world: coordinatorWorld({ workReports: REPORTS() }),
});

const meta = {
  title: '页面/工作报告/准备公开',
  id: 'page-work-report-publish',
  component: WorkReportPublishPage,
  parameters: at('c-groups'),
  globals: { viewport: { value: 'wide', isRotated: false } },
} satisfies Meta<typeof WorkReportPublishPage>;

export default meta;
type Story = StoryObj<typeof meta>;

const phone = { viewport: { value: 'phone', isRotated: false } };
const fits = () => expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
const list = async (canvasElement: HTMLElement) =>
  within(await within(canvasElement).findByRole('region', { name: '公开标题' }));
const item = (input: HTMLElement) => input.closest<HTMLElement>('.item')!;
/** Source titles that must not reach the public version: hidden (T29), not rewritten (T31), held back (T33). */
const NOT_PUBLIC = ['落地页一处用词单独重发', '落地页回顾一段的文案', '工作报告的讨论和方案'];

export const Groups: Story = {
  name: '四组：要你看一眼挡着导出，放行、改字、隐藏，预览跟着变，没放出的看不到原文',
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const titles = await list(canvasElement);
    await expect(titles.getByRole('heading', { name: '要你看一眼，3 条' })).toBeVisible();
    await expect(titles.getByRole('heading', { name: '没有改写出来，3 条' })).toBeVisible();
    await expect(titles.getByRole('heading', { name: '隐藏了，1 条' })).toBeVisible();
    await expect(titles.getByRole('heading', { name: /^可以放出，\d+ 条$/ })).toBeVisible();
    await expect(titles.getByText('还有 3 条没有改写')).toBeVisible();
    await expect(titles.getByText(/里面有网址/)).toBeVisible();
    await expect(titles.getByText(/^还有 3 条要你看，看完才能导出/)).toBeVisible();
    await expect(titles.getByRole('button', { name: '导出公开版' })).toBeDisabled();

    // 就这样放: the address goes out as it is.
    const t26 = item(titles.getByRole('textbox', { name: 'T26 的公开标题' }));
    await userEvent.click(within(t26).getByRole('button', { name: '就这样放' }));
    await expect(await titles.findByRole('heading', { name: '要你看一眼，2 条' })).toBeVisible();

    // Typing changes the preview; the source of anything not let out is nowhere in it.
    const view = within(canvas.getByRole('region', { name: '预览' }));
    await userEvent.click(await view.findByRole('button', { name: /是怎么过的$/ }));
    await view.findByRole('slider', { name: '时间' });
    const preview = canvas.getByRole('region', { name: '预览' });
    for (const source of NOT_PUBLIC) await expect(preview).not.toHaveTextContent(source);
    const head = titles.getByRole('textbox', { name: '整份报告的公开标题' });
    await userEvent.clear(head);
    await userEvent.type(head, '第一次把 Vibench 交给别人用');
    await waitFor(() => expect(preview).toHaveTextContent('「第一次把 Vibench 交给别人用」'));
    await userEvent.keyboard('{Enter}');

    // 隐藏 moves it down, 恢复 brings it back with its text.
    const t2 = item(titles.getByRole('textbox', { name: 'T2 的公开标题' }));
    await userEvent.click(within(t2).getByRole('button', { name: '隐藏' }));
    await expect(await titles.findByRole('heading', { name: '隐藏了，2 条' })).toBeVisible();
    await expect(titles.getByText('5 条会显示成「未公开的任务」')).toBeVisible();
    const hidden = titles.getByText(/^T2 /).closest<HTMLElement>('.item')!;
    await userEvent.click(within(hidden).getByRole('button', { name: '恢复' }));
    await expect(await titles.findByRole('heading', { name: '隐藏了，1 条' })).toBeVisible();
    await expect(titles.getByRole('textbox', { name: 'T2 的公开标题' })).toHaveValue(
      '以 Coordinator 为中心重新设计落地页',
    );
  },
};

export const LookedAtAll: Story = {
  name: '都看过了：放行一条、隐藏两条之后不再挡着导出',
  play: async ({ canvasElement }) => {
    const titles = await list(canvasElement);
    await userEvent.click(
      within(item(titles.getByRole('textbox', { name: 'T26 的公开标题' }))).getByRole('button', { name: '就这样放' }),
    );
    for (const n of [33, 34]) {
      const row = item(await titles.findByRole('textbox', { name: `T${n} 的公开标题` }));
      await userEvent.click(within(row).getByRole('button', { name: '隐藏' }));
    }
    await expect(await titles.findByText(/^都看过了/)).toBeVisible();
    await expect(titles.queryByRole('heading', { name: /^要你看一眼/ })).toBeNull();
  },
};

export const Phone: Story = {
  name: '手机：标题和预览分两页',
  globals: phone,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await list(canvasElement);
    await expect(canvas.queryByRole('region', { name: '预览' })).toBeNull();
    fits();
    await userEvent.click(canvas.getByRole('tab', { name: '预览' }));
    await expect(await canvas.findByRole('img', { name: /Coordinator 工作报告/ })).toBeVisible();
    await expect(canvas.queryByRole('region', { name: '公开标题' })).toBeNull();
    fits();
  },
};

export const Running: Story = {
  name: '正在改写：写好几条了，可以先离开',
  parameters: at('c-running'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('正在改写标题，已经写好 20 条，共 44 条')).toBeVisible();
    await expect(canvas.getByText('可以先离开，写好了这里会直接显示预览。')).toBeVisible();
    await expect(canvas.queryByRole('region', { name: '公开标题' })).toBeNull();
  },
};

export const ComingIn: Story = {
  name: '第一次进来：还没有公开标题的，先改写',
  parameters: at('c-fresh'),
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText(/^正在改写标题/)).toBeVisible();
  },
};

export const Failed: Story = {
  name: '一条都没改写出来：写明原因，自己写或者再试一次',
  parameters: at('c-failed'),
  play: async ({ canvasElement }) => {
    const titles = await list(canvasElement);
    await expect(titles.getByText('标题没有改写成：Claude 的额度用完了，15:20 恢复')).toBeVisible();
    await expect(titles.getByRole('heading', { name: '没有改写出来，44 条' })).toBeVisible();
    await userEvent.click(titles.getByRole('button', { name: '自己写标题' }));
    await expect(titles.getByRole('textbox', { name: '整份报告的公开标题' })).toHaveFocus();
    await userEvent.click(titles.getByRole('button', { name: '再试一次' }));
    await expect(await within(canvasElement).findByText(/^正在改写标题/)).toBeVisible();
  },
};

export const CommitsUnavailable: Story = {
  name: '提交读不到：导出前提醒',
  parameters: at('c-offline'),
  play: async ({ canvasElement }) => {
    const titles = await list(canvasElement);
    await expect(await titles.findByText('提交还没读到，导出的图和网页里不会有提交')).toBeVisible();
  },
};

export const FromReport: Story = {
  name: '从报告页点「准备公开」进来，「回到报告」回去',
  parameters: { ...at('c-release'), url: paths.coordinatorReport('c-release') },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('link', { name: '准备公开' }));
    await waitFor(() =>
      expect(storyRouter.current?.state.location.pathname).toBe(paths.coordinatorReportPublish('c-release')),
    );
    await list(canvasElement);
    await userEvent.click(canvas.getByRole('link', { name: '回到报告' }));
    await canvas.findByRole('img', { name: /Coordinator 工作报告/ });
  },
};

// 命令行导出 (kb/plans/2026-12-18-work-report-cli「3. 公开版只放出确认过的标题」): none confirmed, all
// confirmed, and three new or changed since.
const cli = async (canvasElement: HTMLElement) =>
  within(await within(canvasElement).findByRole('region', { name: '命令行导出' }));
const readyCount = async (canvasElement: HTMLElement) =>
  Number(
    (await list(canvasElement)).getByRole('heading', { name: /^可以放出，\d+ 条$/ }).textContent!.match(/\d+/)![0],
  );
const allConfirmed = (n: number) => `「可以放出」的 ${n} 条都确认过了，命令行导出时会放出`;

export const CliNoneConfirmed: Story = {
  name: '命令行导出：一条都没确认，确认后每条标出「已确认」，可以收回',
  parameters: at('c-done'),
  play: async ({ canvasElement }) => {
    const titles = await list(canvasElement);
    const block = await cli(canvasElement);
    const n = await readyCount(canvasElement);
    await expect(
      block.getByText('Agent 用命令行导出公开版时，只放出你在这里确认过的标题，别的写成「未公开的任务」。'),
    ).toBeVisible();
    await expect(titles.queryAllByText('已确认')).toHaveLength(0);
    // The web export is not held by it.
    await expect(titles.getByRole('button', { name: '导出公开版' })).toBeEnabled();

    await userEvent.click(block.getByRole('button', { name: `确认这 ${n} 条可以由命令行公开` }));
    await expect(await block.findByText(allConfirmed(n))).toBeVisible();
    await expect(titles.getAllByText('已确认')).toHaveLength(n);

    await userEvent.click(block.getByRole('button', { name: '不再让命令行公开这些标题' }));
    await expect(await block.findByRole('button', { name: `确认这 ${n} 条可以由命令行公开` })).toBeVisible();
    await waitFor(() => expect(titles.queryAllByText('已确认')).toHaveLength(0));
  },
};

export const CliAllConfirmed: Story = {
  name: '命令行导出：全部确认过，改一条的字它就要重新确认',
  parameters: at('c-confirmed'),
  play: async ({ canvasElement }) => {
    const titles = await list(canvasElement);
    const block = await cli(canvasElement);
    const n = await readyCount(canvasElement);
    await expect(block.getByText(allConfirmed(n))).toBeVisible();
    await expect(titles.getAllByText('已确认')).toHaveLength(n);

    const t2 = titles.getByRole('textbox', { name: 'T2 的公开标题' });
    await userEvent.type(t2, '（第二版）{Enter}');
    await expect(await block.findByText('有 1 条是新的或改过的，命令行不会放出')).toBeVisible();
    await expect(within(item(t2)).queryByText('已确认')).toBeNull();
    await expect(block.getByRole('button', { name: '确认这 1 条' })).toBeVisible();
  },
};

export const CliChanged: Story = {
  name: '命令行导出：确认后新增了两条、改了一条，再确认这 3 条',
  parameters: at('c-changed'),
  play: async ({ canvasElement }) => {
    const titles = await list(canvasElement);
    const block = await cli(canvasElement);
    const n = await readyCount(canvasElement);
    await expect(block.getByText('有 3 条是新的或改过的，命令行不会放出')).toBeVisible();
    await expect(titles.getAllByText('已确认')).toHaveLength(n - 3);
    await userEvent.click(block.getByRole('button', { name: '确认这 3 条' }));
    await expect(await block.findByText(allConfirmed(n))).toBeVisible();
    await expect(block.getByRole('button', { name: '不再让命令行公开这些标题' })).toBeVisible();
  },
};

/**
 * The page's template answered by a stand-in (the story's server builds none): the export as a whole, not
 * the template, which test/build/work-report-export.test.ts builds and opens.
 */
function templateStandIn() {
  const real = window.fetch;
  window.fetch = (input, init) =>
    String(input).endsWith(TEMPLATE_PATH)
      ? Promise.resolve(new Response(`<!doctype html><script type="application/json">${DATA_MARK}</script>`))
      : real(input, init);
  // Encoding two real PNGs takes over a second on a loaded test machine; test:build covers the images themselves.
  const toBlob = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = (callback) => callback(new Blob(['png'], { type: 'image/png' }));
  return () => {
    window.fetch = real;
    HTMLCanvasElement.prototype.toBlob = toBlob;
  };
}

export const Export: Story = {
  name: '导出：一次生成三个文件，各自下载',
  parameters: at('c-done'),
  beforeEach: templateStandIn,
  play: async ({ canvasElement }) => {
    const titles = await list(canvasElement);
    await userEvent.click(await titles.findByRole('button', { name: '导出公开版' }));
    await expect(await titles.findByRole('heading', { name: '导出好了，三个文件都在这里' })).toBeVisible();
    for (const name of ['Vibench 第一次小范围发布.html', 'Vibench 第一次小范围发布 横版.png', 'Vibench 第一次小范围发布 竖版.png'])
      await expect(await titles.findByRole('link', { name: `下载 ${name}` })).toHaveAttribute('href', expect.stringMatching(/^blob:/));
    await userEvent.click(titles.getByRole('button', { name: '回去改标题' }));
    await expect(await titles.findByText(/^都看过了/)).toBeVisible();
  },
};
