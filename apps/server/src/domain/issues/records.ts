import type { IssueCreator, IssueEditChange, IssueInput } from '@vibench/http';
import type { WebEvent } from '../../bus.ts';
import type { Tx } from '../../db/client.ts';
import { AppError, invalidRequest } from '../../errors.ts';
import { newId } from '../../ids.ts';
import { isBlank } from '../text.ts';
import { createdBySession, recordOwnActivity } from './activities.ts';
import { bindAttachments, type UploadAccess } from './attachments.ts';
import { createIssue, dependenciesOf, dependencySnapshots, nextIssueNumber, replaceDependencies, type requireIssue, updateIssueText } from './core.ts';

type TextFields = Pick<IssueInput, 'title' | 'description' | 'attachments'>;

/** Shared by the lightweight and configured paths. The caller completes the write before publishing. */
export function createRecord(
  tx: Tx, projectId: string, input: TextFields, now: Date,
  options: UploadAccess & { by?: IssueCreator; activityId?: string; extraRequirements?: string | null },
) {
  const { title, description } = input;
  const { by, activityId, extraRequirements = null } = options;
  if (isBlank(title)) throw invalidRequest('标题不能为空');
  if ((by?.type === 'agent' || by?.type === 'coordinator') && createdBySession(tx, by.sessionId) >= 10)
    throw new AppError(429, 'issue_limit', '这条会话已建满 10 个 Issue');
  const id = newId('iss');
  const number = nextIssueNumber(tx, projectId);
  const timestamp = now.toISOString();
  const events: WebEvent[] = createIssue(tx, {
    id, projectId, number, title, description, createdAt: timestamp, updatedAt: timestamp,
  });
  if (input.attachments?.length) bindAttachments(tx, id, input.attachments, now, options);
  const activity = recordOwnActivity(tx, {
    issueId: id, kind: 'created', data: { title, description, extraRequirements, ...(by && { by }) },
  }, timestamp, activityId);
  events.push(...activity.webEvents);
  return { id, number, events };
}

export function editRecord(
  tx: Tx, issue: ReturnType<typeof requireIssue>, input: Partial<TextFields & Pick<IssueInput, 'dependsOn'>>,
  ownerId: string, now: Date,
) {
  const { id, projectId } = issue;
  const { title, description, dependsOn, attachments } = input;
  if (title !== undefined && isBlank(title)) throw invalidRequest('标题不能为空');
  if (title === undefined && description === undefined && dependsOn === undefined && attachments === undefined)
    throw invalidRequest('请选择要修改的字段');
  const changes: IssueEditChange[] = [];
  if (title !== undefined && title !== issue.title) changes.push({ field: 'title', before: issue.title, after: title });
  if (description !== undefined && description !== issue.description)
    changes.push({ field: 'description', before: issue.description, after: description });
  if (changes.length) updateIssueText(tx, id, title, description);
  if (dependsOn !== undefined) {
    const previous = dependenciesOf(tx, id);
    const selected = new Set(dependsOn);
    if (selected.size !== dependsOn.length || selected.has(id))
      throw new AppError(400, 'invalid_dependency', '请选择同一项目中的其它 Issue，每个只能选一次');
    if (selected.size !== previous.length || previous.some(dep => !selected.has(dep))) {
      const before = dependencySnapshots(tx, previous);
      replaceDependencies(tx, id, projectId, dependsOn);
      changes.push({ field: 'dependsOn', before, after: dependencySnapshots(tx, dependsOn) });
    }
  }
  if (attachments !== undefined) {
    const { before, after, changed } = bindAttachments(tx, id, attachments, now, { ownerId });
    if (changed) changes.push({ field: 'attachments', before, after });
  }
  return changes;
}
