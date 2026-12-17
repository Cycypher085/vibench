import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { v1 } from '@/app/paths.ts';
import { PROJECT_ID, world } from '@/storybook/fixtures.ts';
import * as scenes from '@/storybook/scenes.ts';
import { ProjectPage } from './ProjectPage.tsx';

// 项目页: a project's issues as a list or a board (kb/docs/web/home-and-projects.md).
// Each story only checks that the page opens with its main content.

const meta = {
  title: '页面/项目',
  id: 'page-project',
  component: ProjectPage,
  parameters: { url: v1.project(PROJECT_ID) },
} satisfies Meta<typeof ProjectPage>;

export default meta;
type Story = StoryObj<typeof meta>;

// The list is two columns from 1024px: these stories open it on the wide screen.
const WIDE = { viewport: { value: 'wide', isRotated: false } } as const;

export const Issues: Story = {
  name: '有 Issue 的项目：列表',
  globals: WIDE,
  parameters: { world: scenes.projectOverview() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // 常用 is lit by default: Done and Cancelled are left out, and the toolbar says how many.
    await expect(await canvas.findByText('显示 8 个，共 10 个 Issue')).toBeVisible();
    await expect(canvas.getByRole('radio', { name: '列表' })).toBeChecked();
    await expect(await canvas.findByRole('link', { name: /给订单列表加分页/ })).toBeVisible();
    await expect(canvas.getByRole('button', { name: /^常用/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(canvas.queryByRole('link', { name: /发布 1.0 版本/ })).toBeNull();
    await expect(canvas.queryByRole('link', { name: /放弃的实验/ })).toBeNull();
  },
};

export const Board: Story = {
  name: '看板：Issue 按类别分列',
  parameters: { url: v1.projectBoard(PROJECT_ID), world: scenes.board() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('region', { name: 'In Review' })).toBeInTheDocument();
    await expect(canvas.getByRole('radio', { name: '看板' })).toBeChecked();
  },
};

export const NoIssues: Story = {
  name: '空项目：还没有 Issue',
  parameters: { world: world() },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText(/还没有 Issue。新建一个/)).toBeVisible();
  },
};
