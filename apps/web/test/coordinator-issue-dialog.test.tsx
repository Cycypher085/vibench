import { composeStory } from '@storybook/react-vite';
import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { userEvent, waitFor, within } from 'storybook/test';
import meta, { Desktop } from '@/pages/CoordinatorIssueDialog.stories.tsx';

const Issue = composeStory({ ...Desktop, play: async () => {} }, meta);
test('跨 900 和 768 两个断点，右栏常驻，编辑和评论保留在原来的输入框', async () => {
  await page.viewport(1280, 920);
  await Issue.run();
  const modal = await within(document.body).findByRole('dialog', { name: 'Issue #123' });
  const shown = within(modal);
  const comment = await shown.findByRole('textbox', { name: '写评论' });
  const side = shown.getByRole('complementary', { name: '操作和信息' });
  const scroll = modal.querySelector<HTMLElement>('.issue-scroll')!;
  const top = side.getBoundingClientRect().top;
  // Use an integral scroll position. The maximum offset can be fractional for text with 1.65 line height.
  scroll.scrollTop = 300;
  await waitFor(() => expect(modal.querySelector('header .issue-crumb')).toHaveTextContent('Issue 全文搜索'));
  expect(side.getBoundingClientRect().top).toBe(top);
  scroll.scrollTop = 0;
  await userEvent.type(comment, '等回复');
  await userEvent.click(shown.getByRole('button', { name: '编辑标题' }));
  const title = shown.getByRole('textbox', { name: '标题' });
  await userEvent.type(title, '草稿');
  for (const width of [900, 899, 768, 767, 390, 900]) {
    await page.viewport(width, 920);
    await waitFor(() => {
      expect(modal.offsetWidth).toBe(width >= 900 ? width - 48 : width >= 768 ? 720 : width);
      expect(modal.offsetHeight).toBe(width >= 768 ? 856 : 876);
      expect(getComputedStyle(side).position).toBe(width >= 900 ? 'sticky' : 'static');
      expect(side.scrollWidth).toBeLessThanOrEqual(side.clientWidth);
      expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
      expect(comment).toHaveValue('等回复');
      expect(title).toHaveValue('Issue 全文搜索草稿');
      expect(title).toBeInTheDocument();
    });
  }
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(modal).not.toBeInTheDocument());
});
