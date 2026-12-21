import { expect, it, vi } from 'vitest';
import { deckExample } from '../../../packages/http/test/fixtures/deck.ts';
import { ApiError, OutcomeUnknownError } from '../src/lib/api/client.ts';
import type { DeckIssueDetail } from '../src/lib/api/types.ts';
import { DeckDrafts } from '../src/lib/deck-draft.ts';
import {
  beginEdit,
  editRequest,
  keepEdit,
  restoreEdit,
  type IssueComment,
  type IssueEdit,
  commentEnter,
  submitDraft,
  writeProblem,
  canKeepInput,
  dependencyChoices,
  afterDependencySave,
} from '../src/lib/deck-issue-edit.ts';

const issue: DeckIssueDetail = deckExample().detail.issue;
const now = Date.parse(issue.createdAt);
const file = { id: 'upl_f', name: 'same', mime: 'text/plain', size: 2, width: null, height: null };
const own = { ...file, id: 'ii_a', fileId: 'fil_a', createdAt: issue.createdAt };
const uploaded = { ...file, key: 'k', status: 'done' as const, upload: file, uploadedAt: now };

it('只提交变化的字段，空描述可清空，同名替换按 ID 和完整集合，首尾原文不变', () => {
  const draft = beginEdit({ ...issue, description: 'old', attachments: [own], dependsOn: ['a'] });
  expect(editRequest(draft, issue.updatedAt, now).input).toBeUndefined();
  const expectedUpdatedAt = issue.updatedAt;
  expect(editRequest({ ...draft, description: '' }, expectedUpdatedAt, now).input).toEqual({
    expectedUpdatedAt,
    description: '',
  });
  const edited = { ...draft, title: '  标题🚀 ', description: '  x\n', attachments: [uploaded], dependsOn: ['a', 'b'] };
  expect(editRequest(edited, expectedUpdatedAt, now).input).toEqual({
    expectedUpdatedAt,
    title: edited.title,
    description: edited.description,
    attachments: [file.id],
  });
  expect(editRequest({ ...draft, title: '  ' }, expectedUpdatedAt, now).input).toBeUndefined();
});

it('依赖确认保存后只推进同一版本的正文草稿，保留上传、原文，外部更新仍需核对', () => {
  const draft = { ...beginEdit(issue), title: '  草稿 ', attachments: [uploaded] };
  const next = afterDependencySave(draft, issue.updatedAt, 'v2');
  expect(next.base.attachments).toBe(draft.base.attachments);
  expect(editRequest(next, 'v2', now).input).toEqual({
    title: draft.title,
    attachments: [file.id],
    expectedUpdatedAt: 'v2',
  });
  expect(afterDependencySave(draft, 'other', 'v3')).toBe(draft);
  expect(editRequest(next, 'v3', now).problem).toContain('已更新');
});

it('只有正文、附件未变化才可主动保留输入，依赖由独立区域保存', () => {
  const draft = { ...beginEdit(issue), description: '  我写的\n' };
  const newer = { ...issue, updatedAt: 'v2', planned: !issue.planned };
  expect(editRequest(draft, newer.updatedAt, now).problem).toContain('已更新');
  expect(canKeepInput(draft, newer)).toBe(true);
  expect(canKeepInput({ ...draft, attachments: [{ ...uploaded, status: 'uploading' }] }, newer)).toBe(false);
  expect(canKeepInput(draft, { ...newer, dependsOn: ['B'] })).toBe(true);
  for (const changes of [{ title: 'new' }, { attachments: [own] }, { description: 'their' }]) {
    expect(canKeepInput(draft, { ...newer, ...changes })).toBe(false);
  }
  expect(draft.base.updatedAt).toBe(issue.updatedAt);
  expect(draft.description).toBe('  我写的\n');
});

it('依赖来自同项目，去掉自身、已选，允许已关；去掉后可重新选择', () => {
  const rows = [
    issue,
    { ...issue, id: 'b' },
    { ...issue, id: 'c', state: 'done', number: 238, title: 'Web 断线' },
    { ...issue, projectId: 'other', id: 'd' },
  ];
  expect(dependencyChoices(rows, issue, ['b']).map((i) => i.id)).toEqual(['c']);
  expect(dependencyChoices(rows, issue, []).map((i) => i.id)).toEqual(['b', 'c']);
  for (const q of ['#238', '238', ' web ']) {
    expect(dependencyChoices(rows, issue, [], q).map((i) => i.id)).toEqual(['c']);
  }
});

it('暂存上传在 24 小时边界失效；重载只交接可序列化附件和基准，未传完必须重选', () => {
  const draft = { ...beginEdit({ ...issue, attachments: [own] }), title: '新标题' };
  const ready = { ...draft, attachments: [...draft.attachments, uploaded] };
  const expires = now + 86400000;
  expect(editRequest(ready, issue.updatedAt, expires - 1).input?.attachments).toEqual([own.id, file.id]);
  expect(editRequest(ready, issue.updatedAt, expires).problem).toContain('重新选择');
  for (const status of ['uploading', 'failed'] as const) {
    const partial = {
      ...ready,
      attachments: [...ready.attachments, { ...uploaded, key: 'lost', status, url: 'blob:local' }],
    };
    expect(editRequest(partial, issue.updatedAt, now).input).toBeUndefined();
    const raw = JSON.stringify(keepEdit(partial));
    expect(raw).not.toContain('blob:');
    const restored = restoreEdit(JSON.parse(raw))!;
    expect(restored.attachments.map((a) => a.key)).toEqual([own.id, 'k']);
    expect(restored.base).toEqual(draft.base);
    expect(restored.problem).toContain('重新选择');
    expect(editRequest(restored, issue.updatedAt, now).input).toBeUndefined();
  }
  expect(restoreEdit({ base: null })).toBeUndefined();
});

it('跨范围切回仍在原 Issue，晚到成功不清下一稿，换身份后的失败不写入新用户', async () => {
  const drafts = new DeckDrafts();
  const slot = drafts.slot<IssueEdit>('issue', issue.id);
  const edit = beginEdit(issue);
  slot.set(edit);
  const first = Promise.withResolvers<void>();
  const send = vi.fn(() => first.promise);
  const p = submitDraft(slot, edit, send);
  await submitDraft(slot, edit, send);
  expect(send).toHaveBeenCalledTimes(1);
  expect(drafts.slot<IssueEdit>('issue', issue.id).get()?.pending).toBe(true);
  expect(drafts.slot('issue', 'b').get()).toBeUndefined();
  const newer = { ...edit, description: 'next' };
  slot.set(newer);
  first.resolve();
  await p;
  expect(slot.get()).toBe(newer);
  const second = Promise.withResolvers<void>();
  const late = submitDraft(slot, newer, () => second.promise);
  drafts.clear();
  const fresh = drafts.slot<IssueEdit>('issue', issue.id);
  fresh.set(edit);
  second.reject(new OutcomeUnknownError());
  await late;
  expect(fresh.get()).toBe(edit);
});

it('未知结果不重投评论，原文留待核对，明确成功才清已交的版本', async () => {
  const slot = new DeckDrafts().slot<IssueComment>('comment', issue.id);
  const draft = { text: '  ok\n' };
  slot.set(draft);
  const send = vi.fn(async () => {
    throw new OutcomeUnknownError();
  });
  await submitDraft(slot, draft, send);
  expect(slot.get()).toMatchObject({ text: draft.text, unknown: true, problem: expect.stringContaining('核对') });
  await submitDraft(slot, slot.get()!, send);
  expect(send).toHaveBeenCalledTimes(1);
  slot.set(draft);
  await submitDraft(slot, draft, async () => {});
  expect(slot.get()).toBeUndefined();
  expect(writeProblem(new ApiError(0, 'offline', '未发送'))).toContain('未发送');
  expect(writeProblem(new ApiError(409, 'issue_admission_in_progress', '正在准入'))).toContain('准入');
});

it('只改标题不被轻 Issue 原有的空白描述挡住，描述原文可逐字提交', () => {
  const draft = beginEdit({ ...issue, description: '  ' });
  expect(editRequest({ ...draft, title: 'a' }, issue.updatedAt, now).input?.title).toBe('a');
  expect(editRequest({ ...draft, description: ' \n' }, issue.updatedAt, now).input?.description).toBe(' \n');
});

it('409 重读前也锁住旧稿，保留原文，不能重复保存', async () => {
  const slot = new DeckDrafts().slot<IssueEdit>('issue', issue.id);
  const draft = { ...beginEdit(issue), title: '新标题' };
  slot.set(draft);
  await submitDraft(slot, draft, async () => {
    throw new ApiError(409, 'issue_edit_conflict', '冲突');
  });
  const held = slot.get()!;
  expect(held.title).toBe(draft.title);
  expect(editRequest(held, issue.updatedAt, now).problem).toContain('已更新');
});

it('评论仅普通 Enter 发出，换行、重复、中文组字和 Safari 的 229 不发', () => {
  const enter = {
    key: 'Enter',
    isComposing: false,
    keyCode: 13,
    repeat: false,
    shiftKey: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
  };
  expect(commentEnter(enter)).toBe(true);
  for (const key of ['shiftKey', 'repeat', 'isComposing', 'metaKey', 'ctrlKey', 'altKey'])
    expect(commentEnter({ ...enter, [key]: true })).toBe(false);
  expect(commentEnter({ ...enter, keyCode: 229 })).toBe(false);
});
