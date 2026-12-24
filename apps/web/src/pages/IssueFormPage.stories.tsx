import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { v1 } from '@/app/paths.ts';
import type { AgentSelection } from '@/lib/api/types.ts';
import type { World } from '@/storybook/fake-server/world.ts';
import { agentPresets, ISSUE_ID, PROJECT_ID, world } from '@/storybook/fixtures.ts';
import * as scenes from '@/storybook/scenes.ts';
import { IssueFormPage } from './IssueFormPage.tsx';

// 新建 Issue and its settings: the title, the description, the initial and the follow-up sessions
// (kb/docs/web/follow-ups.md). Each story only checks that the form opens with its main content.
// The account has no preset but in Presets, where ten used at different times leave some of the
// model picker's row to 更多 (kb/docs/web/agent-config.md), and in PresetsLastFurtherDown.

const meta = {
  title: '页面/新建和修改 Issue',
  id: 'page-issue-form',
  component: IssueFormPage,
  parameters: { url: v1.newIssue(PROJECT_ID), world: world() },
} satisfies Meta<typeof IssueFormPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  name: '空表单：还不能保存，还没有 preset；只有一个项目，项目只写名字',
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('填了标题就能保存，写了描述才能启动。')).toBeVisible();
    // Until the projects are read the picker is a disabled button; then, one project, its name alone.
    await waitFor(() => expect(canvas.queryByRole('button', { name: /^项目：/ })).toBeNull());
    await expect(canvas.getByLabelText('项目：shop-api')).toBeVisible();
    await expect(await canvas.findByText(/^还没有 preset。/)).toBeVisible();
    await expect(canvas.getByRole('button', { name: '创建并启动' })).toBeDisabled();
    await expect(await canvas.findByRole('region', { name: '后续会话' })).toBeVisible();
  },
};

export const Presets: Story = {
  name: '模型配置：先是「跟随最新的 Opus」，再是最近用过的 preset，两列两行，下面一整条打开全部清单',
  parameters: { world: world({ agentPresets: agentPresets() }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const row = await canvas.findByRole('radiogroup', { name: '模型配置' });
    // After the card that follows, the preset used last comes first, and a new issue starts from it.
    await waitFor(() =>
      expect(within(row).getAllByRole('radio')[1]).toHaveAccessibleName('Codex · gpt-6.1-sol · high'),
    );
    await expect(within(row).getAllByRole('radio')[1]).toBeChecked();
    // Following the newest Opus says which one that is on the device now; its Opus has no xhigh.
    const follow = within(row).getAllByRole('radio')[0]!;
    await expect(follow).toHaveAccessibleName('跟随最新的 Opus');
    await userEvent.click(follow);
    await expect(follow).toBeChecked();
    await expect(canvas.getByText('当前：Claude 订阅 · Opus 5.5 · max')).toBeVisible();
    // On a phone 更多 is the bar under the cards (全部 preset 10 · 还有 7 个), and the list's title.
    await userEvent.click(canvas.getByRole('button', { name: '全部 preset 10 还有 7 个' }));
    const list = await canvas.findByRole('region', { name: '全部 preset 10' });
    await expect(within(list).getByText('设备没有')).toBeVisible();
    await expect(within(list).getAllByRole('button', { name: /^移除 preset / })).toHaveLength(10);
    // Esc folds it, focus back on the bar.
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(canvas.queryByRole('region', { name: '全部 preset 10' })).not.toBeInTheDocument());
    await expect(canvas.getByRole('button', { name: /^全部 preset 10/ })).toHaveFocus();
  },
};

/** 上次新建 Issue 的选择: a plain one, its initial session as given. */
function lastChoices(initial: AgentSelection): World['issueChoices'] {
  return {
    choices: {
      initialKind: 'planning',
      planMode: true,
      designSkills: false,
      ...initial,
      effort: initial.effort ?? null,
      provider: initial.agent === 'codex' ? null : 'subscription',
      executeAgent: null,
      executeProvider: null,
      executeModel: null,
      executeEffort: null,
      autoReview: false,
      reviewAgent: null,
      reviewProvider: null,
      reviewModel: null,
      reviewEffort: null,
      verificationMode: 'auto',
      verificationAgent: null,
      verificationProvider: null,
      verificationModel: null,
      verificationEffort: null,
      mergeAgent: null,
      mergeProvider: null,
      mergeModel: null,
      mergeEffort: null,
    },
    updatedAt: '2026-11-16T10:00:00.000Z',
  };
}

export const PresetsLastFurtherDown: Story = {
  name: '模型配置：上次的选择排得靠后，顶替最后一张',
  // Sonnet 5.5 with no effort, which the device's default makes the medium preset: fifth in the order,
  // so the row does not have it until it takes the last card's place (live, 2026-11-16).
  parameters: {
    world: world({
      agentPresets: agentPresets(),
      issueChoices: lastChoices({ agent: 'claude', model: 'claude-sonnet-5-5', effort: null }),
    }),
  },
  play: async ({ canvasElement }) => {
    const row = await within(canvasElement).findByRole('radiogroup', { name: '模型配置' });
    const last = () => within(row).getAllByRole('radio').at(-1);
    await waitFor(() => expect(last()).toHaveAccessibleName('Claude 订阅 · claude-sonnet-5-5 · medium'));
    await expect(last()).toBeChecked();
  },
};

export const DraftReady: Story = {
  name: '填好的草稿：可以保存并启动',
  parameters: { url: v1.editIssue(ISSUE_ID), world: scenes.draft() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByLabelText('标题')).toHaveValue('登录接口');
    await waitFor(() => expect(canvas.getByRole('button', { name: '保存并启动' })).toBeEnabled());
    // Its project where a new issue's picker is, behind a lock: a draft stays in its project.
    await expect(canvas.getByLabelText('项目：shop-api，草稿建好后不能换项目')).toBeVisible();
    await expect(canvas.queryByRole('button', { name: /^项目：/ })).toBeNull();
  },
};
