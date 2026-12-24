import type { QueryClient } from '@tanstack/react-query';
import type { UpdateIssueInput } from '@vibench/http';
import type { DraftHandle } from '../features/form-dock/draft-handle.ts';
import type { ApiClient } from './api/client.ts';
import type { Issue, IssueInput, StartResult } from './api/types.ts';
import { sameOverride } from './claude-runtime.ts';
import { followUpRequestBody } from './follow-ups.ts';
import { seedDraft, type DraftData } from './form-dock.ts';
import { queryKeys } from './query-keys.ts';
import type { ServerSync } from './sync.ts';
import { editableDraft, needsReopen } from './workflow-state.ts';

/** Browser history survives reload. Only the submitted draft can use its start result. */
export function startState(issue: Issue, startError: StartResult['startError']) {
  return {
    startError: startError && { ...startError, issueId: issue.id, revision: issue.revision },
  };
}

export function editBlock(form: DraftData, issue: Issue) {
  if (needsReopen(issue)) return 'ended';
  if ((form.body === 'issue') !== editableDraft(issue)) return 'changed';
  if (form.base !== issue.revision) return 'conflict';
}

const choices = [
  ['agent', 'provider', 'model', 'effort'],
  ['executeAgent', 'executeProvider', 'executeModel', 'executeEffort'],
  ['reviewAgent', 'reviewProvider', 'reviewModel', 'reviewEffort'],
  ['verificationAgent', 'verificationProvider', 'verificationModel', 'verificationEffort'],
  ['mergeAgent', 'mergeProvider', 'mergeModel', 'mergeEffort'],
] as const;

/** Compare only at the editor's revision. Agent, provider, model and effort change as one choice. */
export function issuePatch(issue: Issue, form: DraftData, request: Partial<IssueInput>): UpdateIssueInput {
  if (!form.base || editBlock(form, issue)) throw new Error('Issue 已变化，请核对最新内容。');
  const initial = seedDraft(issue);
  const saved: IssueInput = {
    ...initial.input,
    extraRequirements: issue.run.extraRequirements,
    ...followUpRequestBody(initial.followUps),
    attachments: issue.attachments.map(a => a.id),
    claudeRuntimeOverride: initial.override,
  };
  const patch: UpdateIssueInput = { expectedRevision: form.base };
  // A directory lookup may have disabled plan mode without the user changing this setting.
  const fields = Object.keys(request) as (keyof IssueInput)[];
  const changed = fields.filter(key => {
    if (key === 'planMode' && form.input.planMode === saved.planMode && form.input.agent === saved.agent &&
        form.input.provider === saved.provider) return false;
    if (key === 'claudeRuntimeOverride') return !sameOverride(request[key] ?? null, initial.override);
    return JSON.stringify(request[key]) !== JSON.stringify(saved[key]);
  });
  const included = new Set(changed);
  for (const row of choices) {
    if (row.some(key => included.has(key))) for (const key of row) included.add(key);
  }
  for (const key of included) if (key in request) Object.assign(patch, { [key]: request[key] });
  return patch;
}

/** A committed save consumes uploads. Even if start fails, retry with the bound IDs and saved revision. */
export async function saveIssueEdit(
  api: Pick<ApiClient, 'updateIssue' | 'startIssue'>,
  sync: Pick<ServerSync, 'freshIssue' | 'storeIssue'>,
  handle: DraftHandle,
  issue: Issue,
  request: Partial<IssueInput>,
  start: boolean,
): Promise<StartResult> {
  const form = handle.get();
  const latest = sync.freshIssue(issue);
  const patch = issuePatch(latest, form, request);
  if (form.attachments.some(file => file.status === 'uploading' || file.status === 'failed'))
    throw new Error('附件尚未上传完成，请重试或删除后再提交。');
  const saved = await api.updateIssue(issue.id, patch);
  sync.storeIssue(saved);
  if (handle.get() !== form) throw new Error('保存期间表单已变化，请核对最新内容。');
  for (const file of form.attachments) if (file.url) URL.revokeObjectURL(file.url);
  handle.set(seedDraft(saved));
  if (!start) return { issue: saved, startError: null };
  const current = sync.freshIssue(saved);
  if (!editableDraft(current) || current.revision !== saved.revision)
    throw new Error('已保存，但 Issue 又有变化，未启动。请核对最新内容。');
  return api.startIssue(issue.id, { expectedRevision: saved.revision });
}

/** Failed edits and drops can precede their push. Re-read the same queries, including cached counts. */
export async function refreshIssueViews(client: QueryClient, issue: Issue) {
  const keys = [
    queryKeys.issue(issue.id),
    queryKeys.issues(issue.projectId),
    queryKeys.issueRefs(issue.projectId),
    queryKeys.projects,
    queryKeys.workbench,
  ];
  await Promise.all(keys.map(queryKey => client.invalidateQueries({ queryKey, exact: true, refetchType: 'all' })));
}

/** Both HTTP refusals and startError can carry a fresher observation than the editor. */
export function refreshRejectedProject(client: QueryClient, id: string, error: unknown) {
  if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'project_not_git') return false;
  void client.invalidateQueries({ queryKey: queryKeys.project(id) });
  void client.invalidateQueries({ queryKey: queryKeys.projects });
  void client.invalidateQueries({ queryKey: queryKeys.workbench });
  return true;
}
