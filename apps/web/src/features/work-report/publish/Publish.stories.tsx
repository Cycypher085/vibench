import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { publishScene } from '@/storybook/scenes/work-report.ts';
import '../work-report.css';
import { Publish } from './Publish.tsx';

// 准备公开 on its own, with the export h hooks up passed in: everything looked at, the button is on.
// The page with the requests is pages/WorkReportPublishPage.stories.tsx.

const done = publishScene('done');

const meta = {
  title: '组件/工作报告/准备公开',
  id: 'component-work-report-publish',
  component: Publish,
  args: {
    data: done.response,
    commits: done.commits,
    starting: false,
    onSave: fn(),
    onRewrite: fn(),
    onExport: fn(),
  },
  decorators: [
    (Story) => (
      <div className="wrp">
        <main className="wrp-body">
          <Story />
        </main>
      </div>
    ),
  ],
  globals: { viewport: { value: 'wide', isRotated: false } },
} satisfies Meta<typeof Publish>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ReadyToExport: Story = {
  name: '都看过了：可以导出',
  play: async ({ canvasElement, args }) => {
    const titles = within(await within(canvasElement).findByRole('region', { name: '公开标题' }));
    await expect(titles.getByText(/^都看过了/)).toBeVisible();
    await expect(titles.queryByRole('heading', { name: /^要你看一眼/ })).toBeNull();
    const button = titles.getByRole('button', { name: '导出公开版' });
    await expect(button).toBeEnabled();
    await userEvent.click(button);
    await expect(args.onExport).toHaveBeenCalledOnce();
  },
};
