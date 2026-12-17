import { runOf, type RunSnapshot } from '../issue-sessions/runs.ts';
import { eq } from 'drizzle-orm';
import type { Tx } from '../../db/client.ts';
import { categories, kanbanPlacements, type IssueStatus } from '../../db/schema.ts';
import { requireIssue } from '../issues/core.ts';
import type { IssueChange } from '../issues/changes.ts';
import { firstCategoryOfType, placeCard, placementOf, requireCategory } from './categories.ts';

import { typesAllowedFor } from './allowed.ts';
export { typesAllowedFor } from './allowed.ts';

export function followIssue(tx: Tx, issueId: string, timestamp: string, what: IssueChange) {
  if (what === 'created') {
    const { projectId } = requireIssue(tx, issueId);
    const categoryId = firstCategoryOfType(tx, projectId, 'backlog').id;
    tx.insert(kanbanPlacements).values({ issueId, categoryId, updatedAt: timestamp }).run();
  } else if (typeof what === 'object' && what.kind === 'state') {
    const issue = runOf(tx, issueId);
    followRunStatus(tx, issue.status, issue, timestamp);
  }
  return [];
}

export function followRunStatus(tx: Tx, before: IssueStatus, issue: RunSnapshot, timestamp: string) {
  const allowed = typesAllowedFor(issue.state, issue.status, issue.toMergeAt !== null);
  const placement = placementOf(tx, issue.id);
  const current = requireCategory(tx, issue.projectId, placement.categoryId);
  if (allowed.includes(current.type)) return;
  let target;
  if (before === 'waiting' && issue.status === 'draft' && issue.state === 'open' && placement.previousCategoryId) {
    const prior = tx.select().from(categories).where(eq(categories.id, placement.previousCategoryId)).get();
    if (prior?.projectId === issue.projectId && allowed.includes(prior.type)) target = prior;
  }
  target ??= firstCategoryOfType(tx, issue.projectId, allowed[0]!);
  const previous = current.type === 'backlog' || current.type === 'todo' ? current.id : null;
  placeCard(tx, issue.id, target.id, timestamp, previous);
}
