import { z } from 'zod';
import type { DraftAttachment } from '../features/attachments/use-attachment-draft.ts';
import { ApiError, OutcomeUnknownError } from './api/client.ts';
import type { DeckIssueDetail, DeckUpdateIssueInput } from './api/types.ts';
import { isBlank } from './forms.ts';
import { matchesIssue } from './issue-numbers.ts';

interface Submission {
  pending?: boolean;
  unknown?: boolean;
  conflict?: boolean;
  problem?: string;
}

export interface IssueComment extends Submission {
  text: string;
}

export interface IssueEdit extends Submission {
  base: Pick<DeckIssueDetail, 'updatedAt' | 'title' | 'description'> & { attachments: string[] };
  title: string;
  description: string;
  attachments: DraftAttachment[];
  missing?: boolean;
}

export function beginEdit(issue: DeckIssueDetail): IssueEdit {
  const { title, description, updatedAt, attachments } = issue;
  return {
    base: { title, description, updatedAt, attachments: attachments.map((a) => a.id) },
    title,
    description,
    attachments: attachments.map((saved) => ({
      key: saved.id,
      status: 'saved',
      saved,
      name: saved.name,
      mime: saved.mime,
      size: saved.size,
    })),
  };
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

/** Only a deliberate choice can move the baseline, and only if none of these fields changed. */
export function canKeepInput({ base, attachments }: IssueEdit, issue: DeckIssueDetail) {
  return (
    !attachments.some((item) => item.status === 'uploading') &&
    base.title === issue.title &&
    base.description === issue.description &&
    same(
      base.attachments,
      issue.attachments.map((a) => a.id),
    )
  );
}

// Only our own acknowledged dependency write can advance a live text draft automatically.
export function afterDependencySave(draft: IssueEdit, expected: string, updatedAt: string): IssueEdit {
  if (draft.base.updatedAt !== expected || draft.conflict || draft.unknown || draft.pending) return draft;
  return { ...draft, base: { ...draft.base, updatedAt } };
}

export function dependencyChoices<T extends Pick<DeckIssueDetail, 'projectId' | 'id' | 'title' | 'number'>>(
  rows: readonly T[],
  issue: DeckIssueDetail,
  ids: string[],
  search = '',
) {
  return rows.filter(
    (r) => r.projectId === issue.projectId && r.id !== issue.id && !ids.includes(r.id) && matchesIssue(r, search),
  );
}

export function dependencyEmptyText(issue: DeckIssueDetail, search: string) {
  if (!search.trim()) return '本项目没有可添加的 Issue';
  if (matchesIssue(issue, search)) return '不能依赖当前 Issue';
  if (issue.dependencies.some((row) => matchesIssue(row, search))) return '已添加为依赖';
  return '没有匹配的 Issue，试试其他标题或编号';
}

const conflict = 'Issue 已更新，请核对最新内容。你的修改还在。';
const missing = '部分附件还没上传成功，请重新选择，或确认不再添加。';
const unknown = '提交结果未知，请先核对最新内容和动态。不会自动重发。';

export function editRequest(
  draft: IssueEdit,
  updatedAt: string,
  now: number,
): { input?: DeckUpdateIssueInput; problem?: string } {
  const { base, title, description } = draft;
  if (draft.conflict || base.updatedAt !== updatedAt) return { problem: conflict };
  if (draft.unknown || draft.pending) return {};
  if (draft.missing) return { problem: missing };
  if (isBlank(title)) return { problem: '标题不能为空。' };
  const attachments = [];
  for (const item of draft.attachments) {
    if (item.saved) attachments.push(item.saved.id);
    else if (item.status === 'uploading') return { problem: '附件上传中，传完才能保存。' };
    else if (item.status !== 'done' || !item.upload) return { problem: '附件上传失败，请重试或移除。' };
    else if (item.uploadedAt === undefined || now - item.uploadedAt >= 86400000)
      return { problem: item.name + ' 已过期，请移除后重新选择。' };
    else attachments.push(item.upload.id);
  }
  const changes = {
    ...(base.title !== title && { title }),
    ...(base.description !== description && { description }),
    ...(!same(base.attachments, attachments) && { attachments }),
  };
  if (!Object.keys(changes).length) return {};
  return { input: { expectedUpdatedAt: base.updatedAt, ...changes } as DeckUpdateIssueInput };
}

export function writeProblem(error: unknown): string {
  if (error instanceof OutcomeUnknownError) return unknown;
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'offline':
        return '连接不可用，未发送。';
      case 'issue_edit_conflict':
        return 'Issue 已更新，请先核对最新内容。';
      case 'issue_admission_in_progress':
        return '排队的任务正在准入，请稍后重新读取。';
      case 'attachments_invalid':
        return '附件已失效或不可用，请核对后重新选择。';
      case 'dependency_cycle':
        return '会形成循环依赖，未保存。请选其他 Issue。';
      case 'invalid_dependency':
        return '依赖不存在或不属于这个项目，请重新选择。';
    }
  }
  return error instanceof Error ? error.message : '提交失败，请稍后再试。';
}

interface Slot<T> {
  get(): T | undefined;
  set(value: T | undefined): void;
  clearIf(snapshot: T): void;
}

/** The slot, including an error after navigation, belongs to this edit and this login. */
export async function submitDraft<T extends IssueComment | IssueEdit>(
  slot: Slot<T>,
  draft: T,
  send: () => Promise<unknown>,
) {
  if (slot.get() !== draft || draft.pending || draft.unknown || draft.conflict) return;
  const pending = { ...draft, pending: true, problem: undefined };
  slot.set(pending);
  try {
    await send();
    slot.clearIf(pending);
  } catch (error) {
    if (slot.get() !== pending) return;
    slot.set({
      ...draft,
      problem: writeProblem(error),
      unknown: error instanceof OutcomeUnknownError,
      conflict: error instanceof ApiError && error.code === 'issue_edit_conflict',
    });
  }
}

export function commentEnter(
  e: Pick<KeyboardEvent, 'key' | 'keyCode' | 'shiftKey' | 'metaKey' | 'ctrlKey' | 'altKey' | 'repeat' | 'isComposing'>,
) {
  return (
    e.key === 'Enter' &&
    e.keyCode !== 229 &&
    !e.shiftKey &&
    !e.metaKey &&
    !e.ctrlKey &&
    !e.altKey &&
    !e.repeat &&
    !e.isComposing
  );
}

const file = z.object({
  id: z.string(),
  name: z.string(),
  size: z.number(),
  mime: z.string(),
  width: z.number().nullable(),
  height: z.number().nullable(),
});
const fields = { title: z.string(), description: z.string() };
const submission = {
  unknown: z.boolean().optional(),
  problem: z.string().optional(),
  conflict: z.boolean().optional(),
};
const held = z.object({
  ...fields,
  ...submission,
  missing: z.boolean().optional(),
  base: z.object({ ...fields, updatedAt: z.string(), attachments: z.array(z.string()) }),
  attachments: z.array(
    z.object({
      key: z.string(),
      name: z.string(),
      mime: z.string(),
      size: z.number(),
      status: z.enum(['saved', 'done']),
      saved: file.extend({ fileId: z.string(), createdAt: z.string() }).optional(),
      upload: file.optional(),
      uploadedAt: z.number().optional(),
    }),
  ),
});

export function keepSubmission<T extends Submission>(draft: T): T {
  return draft.pending ? { ...draft, pending: false, unknown: true, problem: unknown } : draft;
}

export function keepEdit(draft: IssueEdit) {
  const attachments = draft.attachments
    .filter((a) => a.status === 'saved' || a.status === 'done')
    .map(({ file: _file, url: _url, ...kept }) => kept);
  const missed = draft.missing || attachments.length !== draft.attachments.length;
  return keepSubmission({ ...draft, attachments, ...(missed && { missing: true, problem: missing }) });
}

export function restoreEdit(value: unknown): IssueEdit | undefined {
  return held.safeParse(value).data;
}

export function restoreComment(value: unknown): IssueComment | undefined {
  return z.object({ text: z.string(), ...submission }).safeParse(value).data;
}
