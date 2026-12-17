import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor, within } from 'storybook/test';
import { v1 } from '@/app/paths.ts';
import * as scenes from '@/storybook/scenes.ts';

// The plan review: a real plan (src/storybook/data/exit-plan-mode.json) and annotations written by
// hand (kb/docs/web/workbench.md). On a phone only the plan, the annotations in a sheet; from 1024px
// the annotations beside it. Each story only checks that the page opens with its main content.

const { issueId, itemId, version } = scenes.PLAN_VERSION;

const meta = {
  title: '会话/Plan 审阅',
  id: 'session-plan-review',
  parameters: { url: v1.planReview(issueId, itemId, version), world: scenes.planReview() },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** The rendered plan, once the annotation library is set up on it. */
async function planReady(canvasElement: HTMLElement, heading = /看板：可定制的 Issue 状态/): Promise<HTMLElement> {
  const plan = await waitFor(
    () => {
      const element = canvasElement.ownerDocument.querySelector<HTMLElement>('.plan-doc.r6o-annotatable');
      expect(element).not.toBeNull();
      return element!;
    },
    { timeout: 4000 },
  );
  await within(plan).findByRole('heading', { level: 1, name: heading });
  return plan;
}

/** The whole page, sheets included. */
const onPage = (canvasElement: HTMLElement) => within(canvasElement.ownerDocument.body);

export const Waiting: Story = {
  name: '手机：等你审阅，还没有批注',
  play: async ({ canvasElement }) => {
    const plan = await planReady(canvasElement);
    await expect(within(plan).getByRole('table')).toBeVisible();
    await expect(onPage(canvasElement).getByRole('button', { name: '发送给 Agent' })).toBeDisabled();
  },
};

export const WithAnnotations: Story = {
  name: '手机：一版有批注和整体意见的 plan',
  parameters: {
    world: scenes.planReview({ review: { annotations: scenes.ANNOTATIONS, comment: scenes.PLAN_COMMENT } }),
  },
  play: async ({ canvasElement }) => {
    const plan = await planReady(canvasElement);
    const page = onPage(canvasElement);
    await expect(page.getByRole('button', { name: `批注 ${scenes.ANNOTATIONS.length}` })).toBeVisible();
    await waitFor(() => expect(plan.querySelectorAll('.r6o-annotation').length).toBeGreaterThan(0));
  },
};

export const Wide: Story = {
  name: '桌面：正文在左，整体意见和批注在右',
  parameters: {
    world: scenes.planReview({ review: { annotations: scenes.ANNOTATIONS, comment: scenes.PLAN_COMMENT } }),
  },
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvasElement }) => {
    await planReady(canvasElement);
    const side = within(onPage(canvasElement).getByRole('complementary', { name: '批注和整体意见' }));
    await expect(side.getByRole('textbox', { name: /整体意见/ })).toHaveValue(scenes.PLAN_COMMENT);
    await expect(side.getAllByRole('listitem')).toHaveLength(scenes.ANNOTATIONS.length);
  },
};
