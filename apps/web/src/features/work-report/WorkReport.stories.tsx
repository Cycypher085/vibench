import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { publicRelease } from '@/storybook/scenes/work-report.ts';
import { WorkReport } from './WorkReport.tsx';

// The report component on its own, with public data: what the exported page and 准备公开's preview draw.

const pub = publicRelease();

const meta = {
  title: '组件/工作报告',
  id: 'component-work-report',
  component: WorkReport,
  args: { report: pub.report, commits: pub.commits, pub: true, timeZone: 'Asia/Shanghai' },
  globals: { viewport: { value: 'wide', isRotated: false } },
} satisfies Meta<typeof WorkReport>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Public: Story = {
  name: '公开版：Agent、任务、人，没有编号和链接',
  args: { start: { mode: 'replay' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('slider', { name: '时间' });
    await expect(canvas.getByText(/个任务做完了/)).toBeVisible();
    await expect(canvas.queryByText(/^T\d+$/)).toBeNull();
    await expect(canvas.queryAllByRole('link')).toHaveLength(0);
  },
};

export const PublicCover: Story = {
  name: '公开版的封面：只有图，没有页头',
  play: async ({ canvasElement }) => {
    const chart = await within(canvasElement).findByRole('img', { name: /Coordinator 工作报告/ });
    await expect(chart).toHaveAccessibleName(/31 个 AI Agent 一共工作 15\.2 小时/);
    await expect(within(canvasElement).queryByRole('heading', { level: 1 })).toBeNull();
  },
};
