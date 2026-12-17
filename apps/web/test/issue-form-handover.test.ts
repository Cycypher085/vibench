import { createElement, useState } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DraftHandle } from '@/features/form-dock/draft-handle.ts';
import type { Issue } from '@/lib/api/types.ts';
import { createReloadDrafts } from '@/lib/connection/reload-drafts.ts';
import { seedDraft } from '@/lib/form-dock.ts';
import { editBlock, saveIssueEdit } from '@/lib/issue-edit.ts';
import { IssueFormPage } from '@/pages/IssueFormPage.tsx';
import { issue, ISSUE_ID } from '@/storybook/fixtures.ts';

// Exercise the page's first two renders in the same React component. The detail becomes
// available on the second pass, so a hook initialized while loading keeps its original state.
let remote: Issue;
let received: DraftHandle | undefined;
let editor: string | undefined;
let storage: string | null;
const drafts = createReloadDrafts({
  getItem: () => storage,
  setItem: (_, text) => {
    storage = text;
  },
  removeItem: () => {
    storage = null;
  },
});
vi.mock('@/app/queries.ts', () => ({
  useIssue() {
    const [ready, setReady] = useState(false);
    if (!ready) setReady(true);
    return { data: ready ? remote : undefined };
  },
}));
vi.mock('react', async (load) => {
  const react = await load<typeof import('react')>();
  return {
    ...react,
    useSyncExternalStore: (subscribe: () => () => void, get: () => unknown) =>
      react.useSyncExternalStore(subscribe, get, get),
  };
});
vi.mock('react-router', () => ({ useParams: () => ({ issueId: ISSUE_ID }), Link: 'a' }));
vi.mock('@/app/runtime.ts', () => ({
  get drafts() {
    return drafts;
  },
  dock: { get: () => ({ entries: [] }), watch: () => () => {} },
}));
vi.mock('@/components/app-header.tsx', () => ({ useIssueCrumbs: () => [], asCurrent: () => [] }));
vi.mock('@/components/panel.tsx', () => ({ TopBar: () => null, Page: 'main', CautionBox: 'aside' }));
vi.mock('@/features/issue-form/IssueForm.tsx', () => ({
  IssueForm: ({ handle }: { handle?: DraftHandle }) => {
    received = handle;
    editor = 'issue';
    return null;
  },
  StartedSettings: ({ handle }: { handle?: DraftHandle }) => {
    received = handle;
    editor = 'settings';
    return null;
  },
}));

const revision = '2026-12-13T00:00:00.000Z';
const later = '2026-12-13T01:00:00.000Z';
const upload = { id: 'upl_1', name: '笔记.txt', size: 3, mime: 'text/plain', width: null, height: null };
beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse(later) });
  storage = null;
  received = undefined;
  editor = undefined;
});
afterEach(() => {
  vi.useRealTimers();
});

function coldLoad(kept: unknown, detail: Issue) {
  remote = detail;
  const release = drafts.keep('issue-form:' + detail.id, () => kept);
  expect(drafts.flush()).toBe(true);
  release();
  renderToString(createElement(IssueFormPage));
  expect(received).toBeDefined();
  return received!;
}

it.each([
  ['issue', 'ended'],
  ['issue', 'conflict'],
  ['settings', 'ended'],
  ['settings', 'conflict'],
] as const)('未钉住的 %s 冷加载后仍持有原编辑起点，%s 禁止写入和启动', async (body, reason) => {
  const original = issue({
    revision,
    run: body === 'issue' ? { status: 'draft', session: null } : { status: 'running' },
  });
  const kept = seedDraft(original);
  kept.input.extraRequirements = ' 原样保留\n';
  if (body === 'issue') {
    kept.input.description = ' 本地说明\n![[笔记.txt]] ';
    kept.input.dependsOn = ['iss_other'];
    kept.attachments = [{
      key: upload.id, name: upload.name, mime: upload.mime, size: upload.size,
      status: 'done', upload, uploadedAt: Date.parse(revision),
    }];
  } else kept.followUps.review.on = !kept.followUps.review.on;
  const detail = { ...original, revision: later, title: '别处修改的标题' };
  if (reason === 'ended') {
    detail.state = 'done';
    detail.endedAt = later;
    if (body === 'settings') detail.run = { ...detail.run, status: 'done', endedAt: later };
  }
  const handle = coldLoad(kept, detail);
  expect(editor).toBe(body);
  expect(handle.get()).toMatchObject({
    input: kept.input,
    opening: kept.opening,
    base: revision,
    followUps: kept.followUps,
    attachments: kept.attachments,
  });
  expect(editBlock(handle.get(), detail)).toBe(reason);
  const api = { updateIssue: vi.fn(), startIssue: vi.fn() };
  const sync = { freshIssue: () => detail, storeIssue: vi.fn() };
  await expect(saveIssueEdit(api, sync, handle, detail, {}, body === 'issue')).rejects.toThrow();
  expect(api.updateIssue).not.toHaveBeenCalled();
  expect(api.startIssue).not.toHaveBeenCalled();
});

it('旧格式在关闭后仍保留原文和上传，不借用详情的新版本', () => {
  const text = { title: '旧标题', description: ' 手稿\n', extraRequirements: null };
  const current = issue({ state: 'done', endedAt: later, revision: later, run: { status: 'draft', session: null } });
  const handle = coldLoad({ ...text, attachments: [upload] }, current);
  expect(handle.get()).toMatchObject({ base: null, input: text, attachments: [{ upload }] });
  expect(editBlock(handle.get(), { ...current, state: 'open', endedAt: null })).toBe('conflict');
});
