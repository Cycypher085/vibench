import { expect, it } from 'vitest';
import { FakeServer } from '../src/storybook/fake-server.ts';
import { PLAN_VERSION, planReview } from '../src/storybook/scenes/plans.ts';

it('会话说明预览在执行 plan 前显示待审阅，执行后显示执行会话的序号', async () => {
  const { api } = new FakeServer(planReview());
  const { issueId, itemId, version } = PLAN_VERSION;
  const preview = () => api.promptPreview('session_note', { issueId, content: '{{cliUsage}}' });

  expect(await preview()).toContain("version 1, waiting for the user's review");
  await api.executePlan(issueId, itemId, version);
  expect(await preview()).toContain('version 1, and the user approved it for execution in session #2');
});
