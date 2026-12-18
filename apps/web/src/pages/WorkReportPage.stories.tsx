import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { paths } from '@/app/paths.ts';
import type { World } from '@/storybook/fake-server.ts';
import { storyRouter } from '@/storybook/route.ts';
import { coordinatorWorld } from '@/storybook/scenes/coordinators.ts';
import { emptyReportScene, readyCommits, workReportScene } from '@/storybook/scenes/work-report.ts';
import { WorkReportPage } from './WorkReportPage.tsx';

// The work report page (kb/plans/2026-12-17-work-report): the chart, the replay, a Task's course, and the
// commits' states. c-search is the long record (three days, 150 Workers), c-release the one-day one.

const REPORTS: World['workReports'] = {
  'c-search': workReportScene('optimize'),
  'c-release': workReportScene('release'),
  'c-empty': emptyReportScene(),
  'c-none': workReportScene('release', { state: 'none' }),
  'c-offline': workReportScene('release', { state: 'unavailable', reason: 'Mac mini 没连上' }, [
    readyCommits('release'),
  ]),
};
const at = (id: string) => ({
  url: paths.coordinatorReport(id),
  world: coordinatorWorld({ workReports: structuredClone(REPORTS) }),
});

const meta = {
  title: '页面/工作报告',
  id: 'page-work-report',
  component: WorkReportPage,
  parameters: at('c-release'),
  globals: { viewport: { value: 'wide', isRotated: false } },
} satisfies Meta<typeof WorkReportPage>;

export default meta;
type Story = StoryObj<typeof meta>;

const phone = { viewport: { value: 'phone', isRotated: false } };
/** The page never scrolls sideways. */
const fits = () => expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
const replay = async (canvas: ReturnType<typeof within>) => {
  await userEvent.click(await canvas.findByRole('button', { name: /是怎么过的$/ }));
  return canvas.findByRole('slider', { name: '时间' });
};

export const OneDay: Story = {
  name: '一天：先是图，进回放停在结尾，数字和图一样；点开一个 Task 看经过',
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const chart = await canvas.findByRole('img', { name: /Coordinator 工作报告/ });
    await expect(chart).toHaveAccessibleName(/31 个 Worker 一共工作 15\.2 小时/);
    await expect(chart).toHaveAccessibleName(/留下 81 次提交，55 次改了代码/);
    await replay(canvas);
    await expect(canvas.getByText('15.2')).toBeVisible();
    await expect(canvas.getByText(/55 次改了代码，另有 8 次认不出是谁交的/)).toBeVisible();
    await expect(canvas.getByRole('region', { name: '关键时刻' })).toBeVisible();
    const row = canvas.getAllByRole('button', { expanded: false }).find((b) => b.dataset.task)!;
    await userEvent.click(row);
    await expect(await canvas.findByText(/^一共工作/)).toBeVisible();
    fits();
  },
};

export const ThreeDays: Story = {
  name: '跨三天、150 个 Worker：先概要和每天一张卡片，一天里只列最久的 12 个',
  parameters: at('c-search'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const chart = await canvas.findByRole('img', { name: /Coordinator 工作报告/ });
    await expect(chart).toHaveAccessibleName(
      /150 个 Worker 一共工作 48\.9 小时，最多 10 个同时在工作，111 个 Task 做完 99 个，留下 230 次提交，179 次改了代码/,
    );
    await expect(chart).toHaveAccessibleName(/介入 192 次：发了 99 次消息，分 93 次答了 168 个问题/);
    await replay(canvas);
    const days = within(canvas.getByRole('navigation', { name: '按天看' }));
    await expect(days.getAllByRole('button')).toHaveLength(3);
    await expect(canvas.getByRole('button', { name: /^另外 \d+ 个 Task/ })).toBeVisible();
    await userEvent.click(days.getAllByRole('button')[0]!);
    await expect(days.getAllByRole('button')[0]).toHaveAttribute('aria-current', 'date');
  },
};

export const Phone: Story = {
  name: '手机：封面是竖版的图，回放和 Task 的经过都不横向滚动',
  globals: phone,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('img', { name: /Coordinator 工作报告/ });
    fits();
    await replay(canvas);
    const row = canvas.getAllByRole('button', { expanded: false }).find((b) => b.dataset.task)!;
    await userEvent.click(row);
    await canvas.findByText(/^一共工作/);
    fits();
  },
};

export const NoCommits: Story = {
  name: '没有提交：图和列表里都没有这一块',
  parameters: at('c-none'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const chart = await canvas.findByRole('img', { name: /Coordinator 工作报告/ });
    await expect(chart).not.toHaveAccessibleName(/次提交/);
    await replay(canvas);
    await expect(canvas.queryByText('提交', { selector: 'b' })).toBeNull();
    await expect(canvas.queryByText(/次提交$/)).toBeNull();
  },
};

export const CommitsUnavailable: Story = {
  name: '提交读不到：写明原因，别的照常；再读一次就补上',
  parameters: at('c-offline'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(/提交现在读不到：Mac mini 没连上/)).toBeVisible();
    await replay(canvas);
    const row = await canvas.findByText(/^现在读不到：Mac mini 没连上/);
    await userEvent.click(within(row).getByRole('button', { name: '再读一次' }));
    await waitFor(() => expect(canvas.getByText(/55 次改了代码，另有 8 次认不出是谁交的/)).toBeVisible());
  },
};

export const Empty: Story = {
  name: '还没有工作',
  parameters: at('c-empty'),
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText('还没有可以回放的工作')).toBeVisible();
  },
};

export const FromTitleMenu: Story = {
  name: '从 Coordinator 的标题菜单进来',
  parameters: { ...at('c-search'), url: paths.coordinator('c-search') },
  play: async ({ canvasElement }) => {
    const column = within(await within(canvasElement).findByRole('main', { name: 'Thread' }));
    await userEvent.click(column.getByRole('button', { expanded: false, name: /全文搜索|发布|Coordinator/ }));
    const menu = within(await column.findByRole('dialog', { name: 'Coordinator 的菜单' }));
    await userEvent.click(menu.getByRole('link', { name: '工作报告' }));
    await waitFor(() => expect(storyRouter.current?.state.location.pathname).toBe(paths.coordinatorReport('c-search')));
    await within(canvasElement).findByRole('img', { name: /Coordinator 工作报告/ });
  },
};
