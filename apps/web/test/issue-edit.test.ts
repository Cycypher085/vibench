import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createFormDock } from '../src/features/form-dock/dock-store.ts';
import { createDraftHandle } from '../src/features/form-dock/draft-handle.ts';
import { followUpRequestBody } from '../src/lib/follow-ups.ts';
import { readEditor, seedDraft } from '../src/lib/form-dock.ts';
import { issuePatch, editBlock, refreshIssueViews, saveIssueEdit } from '../src/lib/issue-edit.ts';
import { executionNotice } from '../src/lib/issue-brief.ts';
import { queryKeys } from '../src/lib/query-keys.ts';
import { issueRequest } from '../src/lib/forms.ts';
import { FakeServer } from '../src/storybook/fake-server.ts';
import { device, issue, world } from '../src/storybook/fixtures.ts';
import { sub, SUB_ID } from '../src/storybook/scenes/devices.ts';
import type { Issue, IssueActivity } from '../src/lib/api/types.ts';

const base = issue({ revision: '2026-12-13T01:00:00.000Z', run: { status: 'draft', session: null, planMode: true } });
const revision = '2026-12-13T02:00:00.000Z';
beforeEach(() => { vi.useFakeTimers({ now: Date.parse(revision) }); });
afterEach(() => { vi.useRealTimers(); });

const closed = { ...base, state: 'done', revision, endedAt: revision };
const upload = { id: 'upl_1', name: 'a.txt', size: 1, mime: 'text/plain', width: null, height: null };

it('U1 已钉住的本地文件、依赖、原文和起点跨最小化、关闭和恢复保留，详情禁止重进表单', () => {
  let value: string | null = null;
  const storage = {
    getItem: () => value,
    setItem: (_: string, v: string) => {
      value = v;
    },
    removeItem: () => {
      value = null;
    },
  };
  const dock = createFormDock(() => storage, false);
  const handle = createDraftHandle(seedDraft(base));
  const id = dock.pin({ projectId: base.projectId, issueId: base.id, handle });
  handle.set((d) => ({
    ...d,
    input: { ...d.input, description: ' 原文 ', dependsOn: ['b'] },
    attachments: [{ ...upload, key: upload.id, status: 'done', upload, uploadedAt: Date.now() }],
  }));
  const restoredPage = readEditor(JSON.parse(JSON.stringify(handle.get())))!;
  expect(restoredPage).toMatchObject({ base: base.revision, opening: handle.get().opening, attachments: [{ upload }] });
  expect(editBlock(restoredPage, closed)).toBe('ended');
  dock.minimize();
  dock.flush();
  const restored = createFormDock(() => storage, false);
  restored.start('local');
  restored.open(id);
  const kept = restored.handle(id)!;
  expect(editBlock(kept.get(), closed)).toBe('ended');
  expect(kept.get()).toMatchObject({
    base: base.revision,
    input: { description: ' 原文 ', dependsOn: ['b'] },
    attachments: [{ upload }],
  });
  expect(editBlock(kept.get(), { ...base, revision })).toBe('conflict');
  restored.toDetail(id);
  restored.toForm(id, closed);
  expect(restored.handle(id)).toBeUndefined();
  dock.clear();
  restored.clear();
});

it('仅改描述不写执行选择，显式换模型按整行写，设置页只发实际变化', () => {
  const original = seedDraft(base);
  const body = {
    ...original.input,
    extraRequirements: null,
    description: '  改\n',
    planMode: false,
    ...followUpRequestBody(original.followUps),
    claudeRuntimeOverride: null,
  };
  expect(issuePatch(base, original, body)).toEqual({ description: '  改\n', expectedRevision: base.revision });
  const changed = { ...original, input: { ...original.input, model: 'other' } };
  expect(issuePatch(base, changed, { ...body, model: 'other' })).toMatchObject({
    model: 'other',
    agent: base.run.agent,
    effort: base.run.effort,
    provider: 'subscription',
  });
  const active = issue({ state: 'done', run: { status: 'running' } });
  const settings = seedDraft(active);
  expect(
    issuePatch(active, settings, {
      ...followUpRequestBody(settings.followUps),
      autoMerge: true,
      extraRequirements: null,
    }),
  ).toEqual({ expectedRevision: active.revision, autoMerge: true });
});

it('409 保存失败不启动、不换基准，重读推送后重试拒绝覆盖', async () => {
  const handle = createDraftHandle(seedDraft(base));
  const api = { updateIssue: vi.fn().mockRejectedValue(new Error('409')), startIssue: vi.fn() };
  const sync = { storeIssue: vi.fn(), freshIssue: vi.fn(() => base) };
  const submit = () => saveIssueEdit(api, sync, handle, base, { description: ' 继续 ' }, true);
  await expect(submit()).rejects.toThrow('409');
  sync.freshIssue.mockReturnValue(closed);
  await expect(submit()).rejects.toThrow();
  expect(api.updateIssue).toHaveBeenCalledTimes(1);
  expect(api.startIssue).not.toHaveBeenCalled();
  expect(handle.get().base).toBe(base.revision);
});

it('保存后才接续启动，带刚保存的版本，已绑定的附件不再使用上传 ID', async () => {
  const handle = createDraftHandle(seedDraft(base));
  const saved = { ...base, revision, attachments: [{ ...upload, id: 'ii_1', createdAt: revision }] };
  const api = {
    updateIssue: vi.fn().mockResolvedValue(saved),
    startIssue: vi.fn().mockRejectedValue(new Error('409')),
  };
  let remote: Issue = base;
  const sync = {
    storeIssue: (i: Issue) => {
      remote = i;
    },
    freshIssue: () => remote,
  };
  await expect(saveIssueEdit(api, sync, handle, base, { attachments: [upload.id] }, true)).rejects.toThrow('409');
  expect(api.startIssue).toHaveBeenCalledWith(base.id, { expectedRevision: revision });
  expect(handle.get()).toMatchObject({ base: revision, attachments: [{ saved: { id: 'ii_1' } }] });
});

it.each(['uploading', 'failed'] as const)('确认启动时附件仍为 %s，即使删了占位符也保留文件且不发请求', async status => {
  const draft = seedDraft(base);
  const file = new File(['a'], 'a.txt', { type: 'text/plain' });
  draft.attachments = [{ key: 'local', name: file.name, size: file.size, mime: file.type, file, status }];
  const handle = createDraftHandle(draft);
  const api = { updateIssue: vi.fn(), startIssue: vi.fn() };
  const sync = { freshIssue: () => base, storeIssue: vi.fn() };
  await expect(saveIssueEdit(api, sync, handle, base, {}, true)).rejects.toThrow(/附件/);
  expect(api.updateIssue).not.toHaveBeenCalled();
  expect(api.startIssue).not.toHaveBeenCalled();
  expect(handle.get().attachments[0]?.file).toBe(file);
});

it('保存响应晚于关闭推送，停止接续启动', async () => {
  const handle = createDraftHandle(seedDraft(base));
  const api = { updateIssue: vi.fn().mockResolvedValue(base), startIssue: vi.fn() };
  const sync = { storeIssue: vi.fn(), freshIssue: vi.fn().mockReturnValueOnce(base).mockReturnValue(closed) };
  await expect(saveIssueEdit(api, sync, handle, base, {}, true)).rejects.toThrow();
  expect(api.startIssue).not.toHaveBeenCalled();
});

it('U1/U2 迟到移列被拒，重读卡片、列计数、详情和工作台', async () => {
  for (const status of ['draft', 'waiting']) {
    const client = new QueryClient();
    const cached = { ...base, run: { ...base.run, status }, board: { categoryId: 'backlog' } };
    const done = { ...closed, board: { categoryId: 'done' } };
    const reads = [
      [queryKeys.issues(base.projectId), [cached], [done]],
      [queryKeys.issueRefs(base.projectId), [{ state: 'open' }], [{ state: 'done' }]],
      [queryKeys.projects, [{ categoryCounts: [{ categoryId: 'backlog', count: 1 }] }],
        [{ categoryCounts: [{ categoryId: 'done', count: 1 }] }]],
      [queryKeys.issue(base.id), cached, done],
      [queryKeys.workbench, { cards: [{ issue: cached }] }, { cards: [{ issue: done }] }],
    ] as const;
    for (const [key, initial, latest] of reads) {
      await client.fetchQuery<unknown>({ queryKey: key, queryFn: () => latest });
      client.setQueryData<unknown>(key, initial);
    }
    await refreshIssueViews(client, base);
    for (const [key, , latest] of reads) expect(client.getQueryData(key)).toEqual(latest);
    client.clear();
  }
});

it('U3–U9 只用这次关法的作者、时间，仍在等人或等额度', () => {
  const change: IssueActivity = {
    kind: 'state_changed',
    id: 'act',
    issueId: base.id,
    createdAt: revision,
    updatedAt: revision,
    attention: null,
    sessionId: null,
    sessionItemId: null,
    data: {
      from: 'open',
      to: 'done',
      by: { type: 'coordinator', coordinatorId: 'c', title: '联调', worker: null, sessionId: 's' },
    },
  };
  const row = issue({ state: 'done', endedAt: revision, run: { status: 'running', endedAt: null } });
  expect(executionNotice(row, [change])).toMatch(/^Coordinator『联调』在 2026-12-13.*完成.*执行还在进行/);
  const dropped = { ...row, state: 'dropped' };
  expect(executionNotice(dropped, [change])).not.toContain('联调');
  for (const state of ['done', 'dropped'] as const) {
    const data = { ...change.data, to: state };
    const current = { ...row, state };
    const who = executionNotice(current, [{ ...change, data }]);
    expect(who).toContain('联调');
    expect(who).toContain(state === 'done' ? '完成' : '放弃');
    expect(executionNotice(current, [{ ...change, data: { ...data, by: { type: 'user' } } }])).toContain('你在');
    expect(executionNotice(current, [{ ...change, data, createdAt: base.revision }])).not.toContain('联调');
  }
  expect(executionNotice({ ...dropped, run: { ...row.run, status: 'usage_limited' } }, [])).toMatch(/放弃.*额度/);
  expect(executionNotice(closed, [change])).toBeUndefined();
});
