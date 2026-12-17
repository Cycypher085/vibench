import { eq, max, sql } from 'drizzle-orm';
import type { WebEvent } from '../../bus.ts';
import type { Tx } from '../../db/client.ts';
import { issueRevisions, issues, type IssueState } from '../../db/schema.ts';
import { AppError, notFound } from '../../errors.ts';
import { nextUpdatedAt } from '../timestamps.ts';

export type IssueChange =
  | 'created'
  | 'edited'
  | 'planned'
  | 'touched'
  | 'refreshed'
  | { kind: 'state'; from: IssueState; to: IssueState; deferView: boolean };
type Listener = (tx: Tx, issueId: string, timestamp: string, what: IssueChange) => WebEvent[];
const listeners = new Set<Listener>();

export function onIssueChanged(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function versions(tx: Tx, issue: string) {
  const row = tx.select().from(issueRevisions).where(eq(issueRevisions.issueId, issue)).get();
  if (!row) throw notFound('Issue');
  return row;
}

export function revisionOf(tx: Tx, issue: string | { revision: string }): string {
  return typeof issue === 'string' ? versions(tx, issue).revision : issue.revision;
}

export function startRevisionOf(tx: Tx, issueId: string): string {
  const row = versions(tx, issueId);
  return row.startRevision ?? row.revision;
}

export function checkEditRevision(current: string, expected: string | undefined) {
  if (expected !== undefined && current !== expected)
    throw new AppError(409, 'issue_edit_conflict', 'Issue 已更新，请重新读取后再提交');
}

export function latestRevisionByProject(tx: Tx) {
  const rows = tx
    .select({ projectId: issues.projectId, revision: max(issueRevisions.revision) })
    .from(issues)
    .innerJoin(issueRevisions, eq(issueRevisions.issueId, issues.id))
    .groupBy(issues.projectId)
    .all();
  return new Map(rows.map((row) => [row.projectId, row.revision!]));
}

/**
 * The insert supplies the first revision. Some writes advance it before the rest of the
 * transaction is ready to be read. Their caller sends the final snapshot with refreshed.
 */
export function issueChanged(
  tx: Tx,
  issueId: string,
  timestamp: string,
  what: IssueChange,
  delivery: 'now' | 'defer' = 'now',
): WebEvent[] {
  if (what === 'created') {
    tx.insert(issueRevisions).values({ issueId, revision: timestamp }).run();
  } else if (what !== 'refreshed') {
    const revision = nextUpdatedAt(revisionOf(tx, issueId), timestamp);
    // The first flag change must pin the old effective value in the same UPDATE.
    const startRevision = what === 'planned'
      ? sql`coalesce(${issueRevisions.startRevision}, ${issueRevisions.revision})`
      : revision;
    tx.update(issueRevisions).set({ revision, startRevision }).where(eq(issueRevisions.issueId, issueId)).run();
    if (what === 'edited' || what === 'planned' || typeof what === 'object')
      tx.update(issues).set({ updatedAt: revision }).where(eq(issues.id, issueId)).run();
  }
  if (delivery === 'defer') return [];
  return [...listeners].flatMap((listener) => listener(tx, issueId, timestamp, what));
}

export type ActivityUpdatedEvent = Extract<WebEvent, { type: 'issue.activity.updated' }>;
type ActivityListener = (tx: Tx, issueId: string, activityId: string) => ActivityUpdatedEvent[];
const activityListeners = new Set<ActivityListener>();

export function onActivityChanged(listener: ActivityListener) {
  activityListeners.add(listener);
  return () => activityListeners.delete(listener);
}

/** The writer has advanced the revision. Read the complete snapshot before committing. */
export function activityChanged(tx: Tx, issueId: string, activityId: string): ActivityUpdatedEvent[] {
  return [...activityListeners].flatMap(listener => listener(tx, issueId, activityId));
}
