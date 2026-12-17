import { composeStory } from '@storybook/react-vite';
import { userEvent, waitFor, within } from 'storybook/test';
import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { v1 } from '@/app/paths.ts';
import { readEditor, seedDraft } from '@/lib/form-dock.ts';
import meta, { DraftReady } from '@/pages/IssueFormPage.stories.tsx';
import { device, issue, ISSUE_ID, world } from '@/storybook/fixtures.ts';
import { storyRouter } from '@/storybook/route.ts';
import { drafts, server } from '@/storybook/runtime.ts';
import '@/features/form-dock/DockBody.tsx';

const routes = ['普通页', '重载恢复页', '钉住窗口'] as const;
const title = '待启动的任务';
const edit = v1.editIssue(ISSUE_ID);

async function submit(route: (typeof routes)[number]) {
  await page.viewport(route === '钉住窗口' ? 1280 : 390, 844);
  const row = issue({ run: { status: 'draft', session: null } });
  const kept = seedDraft(row);
  kept.input.title = title;
  const stage = world({
    issues: [row],
    devices: [device()],
    answers: { startIssue: { startError: { code: 'dispatcher_offline', message: 'Dispatcher 不在线' } } },
    handedOver: route === '重载恢复页' ? { ['issue-form:' + ISSUE_ID]: kept } : undefined,
  });
  await composeStory({ ...DraftReady, play: undefined, parameters: { url: edit, world: stage } }, meta).run();
  const body = within(document.body);
  const field = await body.findByRole('textbox', { name: '标题' });
  if (route !== '重载恢复页') {
    await userEvent.clear(field);
    await userEvent.type(field, title);
  }
  expect(field).toHaveValue(title);
  if (route === '钉住窗口') await userEvent.click(body.getByRole('button', { name: '钉住' }));
  const form = route === '钉住窗口' ? within(await body.findByRole('dialog')) : body;
  const start = await form.findByRole('button', { name: '保存并启动' });
  await waitFor(() => expect(start).toBeEnabled());
  await userEvent.click(start);
  await form.findByText(/Dispatcher 不在线，没有启动。Issue 已存为草稿/);
  expect(server.receivedIssueWrites).toMatchObject([
    { method: 'updateIssue', id: ISSUE_ID, input: { expectedRevision: row.revision, title } },
  ]);
  const saved = server.issue(ISSUE_ID);
  expect(saved.run.status).toBe('draft');
  expect(saved.revision).not.toBe(row.revision);
  expect(server.starts).toEqual([{ issueId: ISSUE_ID, input: { expectedRevision: saved.revision } }]);
  expect(form.getByRole('textbox', { name: '标题' })).toHaveValue(title);
  if (route !== '钉住窗口') expect(storyRouter.current?.state.location.pathname).toBe(edit);
  return { form, revision: saved.revision };
}

test.each(routes)('%s 保存后启动遇到离线，提示保留草稿，不提供脏目录确认', async (route) => {
  const { form } = await submit(route);
  expect(form.queryByRole('button', { name: '仍然启动' })).toBeNull();
});

// Re-mount the editor with the same history state and the tab's handover, without resetting the fake server.
async function reloadEditor(typed: string) {
  const body = within(document.body);
  await userEvent.type(body.getByRole('textbox', { name: '描述' }), typed);
  const router = storyRouter.current!;
  const state = structuredClone(router.state.location.state);
  expect(drafts.flush()).toBe(true);
  const key = 'issue-form:' + ISSUE_ID;
  const kept = drafts.peek(key, readEditor)!;
  expect(kept.base).toBe(server.issue(ISSUE_ID).revision);
  expect(kept.input.description).toContain(typed);
  await router.navigate(v1.issue(ISSUE_ID), { replace: true });
  await waitFor(() => expect(body.queryByRole('button', { name: '保存并启动' })).toBeNull());
  await router.navigate(edit, { replace: true, state });
  await waitFor(() => expect(body.getByRole('button', { name: '保存并启动' })).toBeEnabled());
  expect(body.getByRole('textbox', { name: '描述' })).toHaveValue(kept.input.description);
  return body;
}

test('载入新版后继续编辑再交接，不沿用旧回执', async () => {
  const { form } = await submit('重载恢复页');
  server.setIssue(server.issue(ISSUE_ID), { title: '另一端的修改', run: { deviceId: null } });
  const reload = await form.findByRole('button', { name: '放弃本地修改，载入最新版' });
  expect(form.queryByRole('button', { name: '仍然启动' })).toBeNull();
  expect(form.getByRole('button', { name: '保存并启动' })).toBeDisabled();
  await userEvent.click(reload);
  expect(form.getByRole('textbox', { name: '标题' })).toHaveValue('另一端的修改');
  expect(form.queryByRole('button', { name: '仍然启动' })).toBeNull();
  const restored = await reloadEditor('新版上的输入');
  expect(restored.getByRole('textbox', { name: '标题' })).toHaveValue('另一端的修改');
  expect(restored.queryByRole('button', { name: '仍然启动' })).toBeNull();
  expect(restored.queryByText(/Dispatcher 不在线，没有启动/)).toBeNull();
  expect(server.starts).toHaveLength(1);
  server.world.answers.startIssue = { startError: { code: 'dispatcher_offline', message: 'Dispatcher 不在线' } };
  await userEvent.click(restored.getByRole('button', { name: '保存并启动' }));
  await restored.findByText(/Dispatcher 不在线，没有启动/);
  expect(server.starts).toHaveLength(2);
  expect(server.starts[1]?.input).toEqual({ expectedRevision: server.issue(ISSUE_ID).revision });
});

test.each(['重试', '删除'] as const)('附件未就绪不能确认启动，%s后才放行', async action => {
  const { form } = await submit('重载恢复页');
  const blocked = () => {
    expect(form.getByRole('button', { name: '保存并启动' })).toBeDisabled();
    expect(form.queryByRole('button', { name: '仍然启动' })).toBeNull();
    expect(server.receivedIssueWrites).toHaveLength(1);
    expect(server.starts).toHaveLength(1);
  };
  server.world.answers.uploadAttachment = { holdResponse: true };
  const file = new File(['a'], 'a.txt', { type: 'text/plain' });
  await userEvent.upload(form.getByLabelText('选择附件'), file);
  await waitFor(() => expect(server.responseHeld('uploadAttachment')).toBe(true));
  blocked();
  server.releaseResponse('uploadAttachment', { status: 500, code: 'internal', message: '上传失败' });
  const strip = within(form.getByRole('region', { name: '附件' }));
  const retry = await strip.findByRole('button', { name: '重试' });
  blocked();
  delete server.world.answers.uploadAttachment;
  if (action === '删除') {
    const description = form.getByRole('textbox', { name: '描述' });
    await userEvent.clear(description);
    await userEvent.type(description, '保留描述，删掉占位符');
    blocked();
    await userEvent.click(form.getByRole('button', { name: '删除附件 a.txt' }));
  } else await userEvent.click(retry);
  delete server.world.answers.startIssue;
  const start = form.getByRole('button', { name: '保存并启动' });
  await waitFor(() => expect(start).toBeEnabled());
  await userEvent.click(start);
  await waitFor(() => expect(server.issue(ISSUE_ID).run.session).not.toBeNull());
  expect(server.receivedIssueWrites).toHaveLength(2);
  expect(server.starts).toHaveLength(2);
  expect(server.issue(ISSUE_ID).attachments.map(file => file.name)).toEqual(action === '删除' ? [] : ['a.txt']);
});
