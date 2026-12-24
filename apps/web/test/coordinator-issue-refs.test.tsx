import { composeStory } from '@storybook/react-vite';
import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { userEvent, waitFor, within } from 'storybook/test';
import meta, { Cards } from '@/pages/CoordinatorIssues.stories.tsx';
import { userSays } from '@/storybook/coordinator/build.ts';
import { issue } from '@/storybook/fixtures.ts';
import { queryClient, server } from '@/storybook/runtime.ts';
import { issuesWorld } from '@/storybook/scenes/coordinator-issues.ts';

// The work page names Issues by the light list (GET …/issues/refs). The full one is a megabyte of
// sessions nobody sees here: its answer would be held, and none may be.

const LONG = { timeout: 4000 };
const at = '2026-12-03T08:00:00.000Z';

async function open() {
  await page.viewport(1440, 900);
  queryClient.clear();
  const world = issuesWorld();
  world.answers.listIssues = { holdResponse: true };
  const work = world.coordinators![0]!.demo.work;
  work.entries = [...work.entries, userSays(20, at, '接着看 #131 和 #132')];
  const Work = composeStory({ ...Cards, play: undefined, parameters: { ...Cards.parameters, world } }, meta);
  await Work.run();
  const thread = await within(document.body).findByRole('main', { name: 'Thread' }, LONG);
  await waitFor(() => expect(thread.querySelector('button.th-issue')).not.toBeNull(), LONG);
  const card = (words: string) => within(thread).getAllByText(words, { exact: false })[0]!.closest('.th-issue')!;
  return { thread, card };
}

test('卡片和 #编号 只读轻的列表，新建、改标题、删除之后照常更新', async () => {
  const { thread, card } = await open();
  const held = server.world.issues.find(({ number }) => number === 131)!;
  expect(card('建了 #131').textContent).toContain('搜索结果的高亮');
  expect(within(thread).queryByRole('button', { name: '查看 #132' })).toBeNull();

  // Renamed: a push of the Issue. The card and the preview of `#131` both follow.
  const later = new Date(Date.parse(held.revision) + 1000).toISOString();
  const renamed = { ...held, title: '高亮改名了', description: '新的描述', updatedAt: later, revision: later };
  server.push({ type: 'issue.updated', issue: renamed });
  await waitFor(() => expect(card('建了 #131').textContent).toContain('高亮改名了'));
  const refs = () => within(thread).getAllByRole('button', { name: '查看 #131' });
  await userEvent.hover(refs().at(-1)!);
  const tip = await within(document.body).findByRole('tooltip', undefined, LONG);
  expect(tip.textContent).toContain('高亮改名了');
  expect(tip.textContent).toContain('新的描述');
  await userEvent.unhover(refs().at(-1)!);

  // Made: its number in the text becomes a link.
  const made = issue({
    id: 'iss_132',
    projectId: held.projectId,
    number: 132,
    title: '新建的',
    run: { session: null },
  });
  server.push({ type: 'issue.updated', issue: made });
  expect(await within(thread).findByRole('button', { name: '查看 #132' })).toBeInTheDocument();

  // Deleted: the list read again does not have it.
  server.world.issues = server.world.issues.filter(({ id }) => id !== held.id);
  server.push({ type: 'deck.changed', projectId: held.projectId });
  await waitFor(() => expect(card('建了 #131').textContent).toContain('这个 Issue 已删除'), LONG);

  expect(server.responseHeld('listIssues')).toBe(false);
});
