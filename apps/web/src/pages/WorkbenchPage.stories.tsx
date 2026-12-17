import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { v1 } from '@/app/paths.ts';
import * as scenes from '@/storybook/scenes.ts';
import { server } from '@/storybook/runtime.ts';
import { WorkbenchPage } from './WorkbenchPage.tsx';

// The Workbench on a desktop: the sidebar of issues, the issue column and the session pane
// (kb/docs/web/workbench.md). Each story only checks that the page opens with its main content.

const meta = {
  title: 'Workbench/布局',
  id: 'workbench-layout',
  component: WorkbenchPage,
  parameters: { url: v1.workbench('iss_turn'), world: scenes.workbenchOverview() },
  globals: { viewport: { value: 'wide', isRotated: false } },
} satisfies Meta<typeof WorkbenchPage>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The sidebar, once its issues are read. */
async function findSidebar(canvasElement: HTMLElement) {
  const sidebar = await within(canvasElement).findByRole('navigation', { name: 'Issue 列表' });
  await waitFor(() => expect(sidebar).toHaveTextContent(/#[0-9]+/), { timeout: 4000 });
  return sidebar;
}

export const ThreePanes: Story = {
  name: '宽屏：打开一个 Issue，侧栏、Issue 栏、会话栏三栏',
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await findSidebar(canvasElement);
    const column = within(await canvas.findByRole('region', { name: 'Issue' }, { timeout: 4000 }));
    // No breadcrumbs here: the header's first line names the issue.
    const title = await column.findByRole('heading', { level: 2, name: /#[0-9]+ 更新 README/ });
    await expect(title).toBeVisible();
    await expect(title.closest('[data-issue-header]')).not.toBeNull();
    const pane = within(await canvas.findByRole('region', { name: '会话' }, { timeout: 4000 }));
    await expect(await pane.findByText(/README 的安装步骤已经改成 pnpm 10/)).toBeVisible();
  },
};

export const NoIssueSelected: Story = {
  name: '没有选中 Issue：提示从左侧选一个',
  parameters: { url: v1.workbench() },
  play: async ({ canvasElement }) => {
    await findSidebar(canvasElement);
    await expect(await within(canvasElement).findByText('从左侧选一个 Issue')).toBeVisible();
  },
};

/** The issue column, once it is there. */
async function findColumn(canvasElement: HTMLElement) {
  return within(await within(canvasElement).findByRole('region', { name: 'Issue' }, { timeout: 4000 }));
}

export const WriteIssueComment: Story = {
  name: '宽屏：从动态写评论，头部沿用草稿，发表失败后重试',
  play: async ({ canvasElement }) => {
    const column = await findColumn(canvasElement);
    const activity = within(await column.findByRole('region', { name: '动态' }));
    await userEvent.click(activity.getByRole('button', { name: '写评论' }));
    const input = await activity.findByRole('textbox', { name: '评论' });
    const text = '  这条记录供下次核对\n第二行  ';
    await userEvent.type(input, text);
    await userEvent.click(activity.getByRole('button', { name: '收起' }));
    await userEvent.click(column.getByRole('button', { name: '更多操作' }));
    await userEvent.click(await within(document.body).findByRole('menuitem', { name: '写评论' }));
    const restored = await activity.findByRole('textbox', { name: '评论' });
    await expect(restored).toHaveValue(text);

    server.world.answers.addIssueComment = { fail: { status: 503, code: 'unavailable', message: '暂时无法发表评论' } };
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    await expect(await activity.findByText('评论发表失败')).toBeVisible();
    await expect(restored).toHaveValue(text);

    delete server.world.answers.addIssueComment;
    await userEvent.click(await activity.findByRole('button', { name: '隐藏细节' }));
    await userEvent.click(activity.getByRole('button', { name: '发表评论' }));
    const list = within(await activity.findByRole('list', { name: 'Issue 的动态，新的在上' }));
    await expect(await list.findByText(text, { normalizer: (value) => value })).toBeVisible();
    await expect(list.getByText('写了评论')).toBeVisible();
    await expect(activity.queryByRole('textbox', { name: '评论' })).toBeNull();
  },
};
