import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { v1 } from '@/app/paths.ts';
import { world } from '@/storybook/fixtures.ts';
import { ProjectsPage } from './ProjectsPage.tsx';

const meta = {
  title: '页面/项目',
  id: 'page-projects',
  component: ProjectsPage,
  parameters: { url: v1.projects() },
} satisfies Meta<typeof ProjectsPage>;
export default meta;

const dir = '/Users/you/Documents/周报';
export const NonGitAdded: StoryObj<typeof meta> = {
  parameters: { world: world({ projects: [], projectDirectory: { dir, gitRoot: null } }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(await canvas.findByLabelText('文件夹的绝对路径'), dir);
    await userEvent.click(await canvas.findByRole('button', { name: '添加' }));
    await expect(await canvas.findByText(/改坏了 Vibench 没法帮你恢复/)).toBeVisible();
    await expect(canvas.getByRole('button', { name: '好的' })).toBeVisible();
  },
};
