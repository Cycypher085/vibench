import type { DatabaseSync, SQLInputValue, SQLOutputValue } from 'node:sqlite';
import { type ActivityInput, clearLifecycleActivities, recordOwnActivity } from '../issues/activities.ts';
import { activityChanged } from '../issues/changes.ts';
import type { ActivityDataByKind } from '@vibench/http';
import type { WebEvent } from '../../bus.ts';
import type { Tx } from '../../db/client.ts';
import type { ActivityKind } from '../../db/schema.ts';
import { issueRunActivities, type IssueRunActivityRow } from '../../db/schema.ts';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { newId } from '../../ids.ts';
import { nextPosition } from '../issues/timeline.ts';
import { deleteIntervals, nextActivityUpdate } from './attention-spans.ts';

export function activityOwner<K extends ActivityKind>(kind: K, data: ActivityDataByKind[K]): 'issue' | 'run' {
  switch (kind) {
    case 'created':
    case 'issue_created':
    case 'coordinator_started':
    case 'coordinator_ended':
    case 'state_changed':
    case 'comment':
    case 'cancelled':
    case 'reopened':
      return 'issue';
    case 'accepted':
      return (data as ActivityDataByKind['accepted']).stage === 'to_merge' ? 'run' : 'issue';
    case 'edited':
      return (data as ActivityDataByKind['edited']).changes.some(({ field }) =>
        ['title', 'description', 'dependsOn', 'attachments'].includes(field)) ? 'issue' : 'run';
    default:
      return 'run';
  }
}

type RunActivityInput<K extends ActivityKind> = ActivityInput<K> & { sessionId?: string; sessionItemId?: number };

/** A single save can include both text and run settings. Keep its snapshot together. */
export function recordActivity<K extends ActivityKind>(
  tx: Tx, input: RunActivityInput<K>, timestamp: string, id = newId('act'),
) {
  return activityOwner(input.kind, input.data) === 'issue'
    ? recordOwnActivity(tx, input, timestamp, id)
    : recordRunActivity(tx, input, timestamp, id);
}

export function recordRunActivity<K extends ActivityKind>(
  tx: Tx,
  input: RunActivityInput<K>,
  timestamp: string,
  id = newId('act'),
) {
  tx.insert(issueRunActivities).values({ id, ...input, position: nextPosition(tx), createdAt: timestamp, updatedAt: timestamp }).run();
  return { id, webEvents: activityChanged(tx, input.issueId, id) };
}

/** Subject revisions are persisted in the same transaction as their source. */
function touchActivitySubjects(tx: Tx, where: ReturnType<typeof and>, timestamp: string): void {
  for (const row of tx.select().from(issueRunActivities).where(where).all()) {
    tx.update(issueRunActivities).set({ updatedAt: nextActivityUpdate(tx, row, timestamp) }).where(eq(issueRunActivities.id, row.id)).run();
  }
}

/** Expand source pushes into full activity pushes, including changes without an attention interval. */
export function subjectActivityEvents(tx: Tx, events: WebEvent[]): WebEvent[] {
  const ids = new Map<string, string>();
  for (const event of events) {
    if (event.type === 'session.item.updated') {
      const own = and(eq(issueRunActivities.sessionId, event.item.sessionId), eq(issueRunActivities.sessionItemId, event.item.id));
      for (const row of tx.select({ id: issueRunActivities.id, issueId: issueRunActivities.issueId }).from(issueRunActivities).where(own).all()) ids.set(row.id, row.issueId);
    }
    if (event.type === 'issue.item.updated') {
      for (const row of tx.select({ id: issueRunActivities.id, issueId: issueRunActivities.issueId }).from(issueRunActivities).where(and(eq(issueRunActivities.issueId, event.issueId), eq(issueRunActivities.kind, 'plan_version'), sql`json_extract(${issueRunActivities.data}, '$.itemId') = ${event.item.id}`)).all()) ids.set(row.id, row.issueId);
    }
  }
  return [...ids].flatMap(([id, issueId]) => activityChanged(tx, issueId, id)).filter(event => event.type === 'issue.activity.updated' && !events.some(existing =>
    existing.type === 'issue.activity.updated' && existing.activity.id === event.activity.id && existing.activity.updatedAt === event.activity.updatedAt));
}

/** Enqueue always records a fresh activity in the same transaction, even on a same-ms requeue. */
export function latestQueuedId(tx: Tx, issueId: string) {
  return tx.select({ id: issueRunActivities.id }).from(issueRunActivities)
    .where(and(eq(issueRunActivities.issueId, issueId), eq(issueRunActivities.kind, 'queued')))
    .orderBy(desc(issueRunActivities.position)).limit(1).get()?.id;
}

/** The session's latest activity of the kind, or of any of the kinds. */
export function latestActivity(tx: Tx, sessionId: string, kind: ActivityKind | ActivityKind[]) {
  const kinds = Array.isArray(kind) ? inArray(issueRunActivities.kind, kind) : eq(issueRunActivities.kind, kind);
  return tx.select().from(issueRunActivities).where(and(eq(issueRunActivities.sessionId, sessionId), kinds))
    .orderBy(desc(issueRunActivities.createdAt), desc(issueRunActivities.position)).limit(1).get();
}

export function markActivityFailed(tx: Tx, activityId: string, error: string, timestamp: string): WebEvent[] {
  const row = tx.select().from(issueRunActivities).where(eq(issueRunActivities.id, activityId)).get();
  if (!row || row.kind !== 'interrupt') return [];
  return changeActivityData(tx, row, { error }, timestamp);
}

/** The first heading outside code fences; same rules as Web's planTitle. */
export function planTitle(text: string): string | undefined {
  let fence: string | undefined;
  for (const line of text.split('\n')) {
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker && (fence === undefined || marker.startsWith(fence))) {
      fence = fence === undefined ? marker : undefined;
      continue;
    }
    if (fence !== undefined) continue;
    const heading = /^\s{0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(line)?.[1];
    if (heading) return heading.replace(/`([^`]*)`/g, '$1').replace(/\*\*(.+?)\*\*/g, '$1').replace(/__(.+?)__/g, '$1');
  }
  return undefined;
}

export function touchSessionActivities(tx: Tx, sessionId: string, itemIds: number[], timestamp: string) {
  touchActivitySubjects(tx, and(eq(issueRunActivities.sessionId, sessionId), inArray(issueRunActivities.sessionItemId, itemIds)), timestamp);
}

export function touchPlanActivity(tx: Tx, versionId: string, timestamp: string) {
  touchActivitySubjects(tx, and(eq(issueRunActivities.kind, 'plan_version'), sql`json_extract(${issueRunActivities.data}, '$.versionId') = ${versionId}`), timestamp);
}

export function runActivitiesOf(tx: Tx, issueId: string) {
  return tx.select().from(issueRunActivities).where(eq(issueRunActivities.issueId, issueId)).all();
}

export function deleteRunActivities(tx: Tx, ids: string[]) {
  deleteIntervals(tx, ids);
  tx.delete(issueRunActivities).where(inArray(issueRunActivities.id, ids)).run();
}

export function clearHistoryActivities(tx: Tx, issueId: string) {
  // Preserve draft edits (both kinds), comments and links to issues created here.
  const remove = runActivitiesOf(tx, issueId).filter(row => row.sessionId !== null || row.kind !== 'edited');
  deleteRunActivities(tx, remove.map(row => row.id));
  deleteIntervals(tx, clearLifecycleActivities(tx, issueId));
}

export function changeActivityData(tx: Tx, row: IssueRunActivityRow, data: IssueRunActivityRow['data'], timestamp: string) {
  tx.update(issueRunActivities).set({ data, updatedAt: nextActivityUpdate(tx, row, timestamp) })
    .where(eq(issueRunActivities.id, row.id)).run();
  return activityChanged(tx, row.issueId, row.id);
}

export function pointAt(tx: Tx, activityId: string, itemId: number, timestamp: string): WebEvent[] {
  const row = tx.select().from(issueRunActivities).where(eq(issueRunActivities.id, activityId)).get();
  if (!row || row.sessionItemId !== null) return [];
  tx.update(issueRunActivities)
    .set({ sessionItemId: itemId, updatedAt: nextActivityUpdate(tx, row, timestamp) })
    .where(and(eq(issueRunActivities.id, activityId), isNull(issueRunActivities.sessionItemId)))
    .run();
  return activityChanged(tx, row.issueId, row.id);
}

export function unboundStart(tx: Tx, sessionId: string) {
  return tx.select({ id: issueRunActivities.id }).from(issueRunActivities)
    .where(and(eq(issueRunActivities.sessionId, sessionId),
      inArray(issueRunActivities.kind, ['session_started', 'plan_executed']), isNull(issueRunActivities.sessionItemId)))
    .orderBy(desc(issueRunActivities.createdAt), desc(issueRunActivities.id)).get();
}

export function planActivity(tx: Tx, sessionId: string, versionId: string) {
  return tx.select().from(issueRunActivities).where(and(eq(issueRunActivities.sessionId, sessionId),
    eq(issueRunActivities.kind, 'plan_version'), sql`json_extract(${issueRunActivities.data}, '$.versionId') = ${versionId}`)).get();
}

export function replyActivityId(tx: Tx, sessionId: string, itemId: number) {
  return tx.select({ id: issueRunActivities.id }).from(issueRunActivities)
    .where(and(eq(issueRunActivities.sessionId, sessionId), eq(issueRunActivities.kind, 'agent_reply'),
      eq(issueRunActivities.sessionItemId, itemId))).get()?.id;
}

export function unboundMessage(tx: Tx, sessionId: string, itemId: number, text: string) {
  const pointed = tx
    .select({ id: issueRunActivities.id })
    .from(issueRunActivities)
    // Numbers repeat between sessions (review rl-p6-rev8 S3): this session's item.
    .where(and(eq(issueRunActivities.sessionId, sessionId), eq(issueRunActivities.sessionItemId, itemId)))
    .get();
  if (pointed) return;
  return tx
    .select()
    .from(issueRunActivities)
    .where(
      and(
        eq(issueRunActivities.sessionId, sessionId),
        eq(issueRunActivities.kind, 'user_message'),
        isNull(issueRunActivities.sessionItemId),
      ),
    )
    .orderBy(asc(issueRunActivities.createdAt))
    .all()
    .find((row) => {
      const data = row.data as { excerpt?: string; length?: number };
      return data.excerpt === text.slice(0, 300) && data.length === text.length;
    });
}

/** The ids of the issue's plan_version and plan_executed activities that match. */
export function planActivities(tx: Tx, issueId: string, key: 'versionId' | 'itemId', id: string): string[] {
  const matches = sql`json_extract(${issueRunActivities.data}, ${'$.' + key}) = ${id}`;
  return tx
    .select({ id: issueRunActivities.id })
    .from(issueRunActivities)
    .where(
      and(
        eq(issueRunActivities.issueId, issueId),
        inArray(issueRunActivities.kind, ['plan_version', 'plan_executed']),
        matches,
      ),
    )
    .all()
    .map((a) => a.id);
}

export function artifactActivities(tx: Tx, issueId: string, submissionId: string) {
  return tx
    .select({ id: issueRunActivities.id })
    .from(issueRunActivities)
    .where(
      and(
        eq(issueRunActivities.issueId, issueId),
        eq(issueRunActivities.kind, 'artifacts_submitted'),
        sql`json_extract(${issueRunActivities.data}, '$.submissionId') = ${submissionId}`,
      ),
    )
    .all()
    .map((a) => a.id);
}

// Raw values and rowids are part of the offline preview and its foreign-key checks.
export const storedActivityTable = 'issue_run_activities';
type StoredIds = Set<SQLOutputValue | undefined>;

export function storedVerificationActivities(db: DatabaseSync, issueId: string, number: number, refs: {
  sessionIds: StoredIds; itemRowIds: StoredIds; versionIds: StoredIds; removedItemIds: StoredIds;
}) {
  const { sessionIds, itemRowIds, versionIds, removedItemIds } = refs;
  const placeholders = (ids: StoredIds) => [...ids].map(() => '?').join(', ');
  const where = `sessionId IN (${placeholders(sessionIds)}) OR (sessionId IS NULL AND sessionItemId IN (${placeholders(itemRowIds)})) OR (issueId = ? AND kind = 'verification_submitted' AND json_extract(data, '$.number') = ?) OR (kind IN ('plan_version', 'plan_executed') AND (json_extract(data, '$.versionId') IN (${placeholders(versionIds)}) OR json_extract(data, '$.itemId') IN (${placeholders(removedItemIds)})))`;
  const values = [...sessionIds, ...itemRowIds, issueId, number, ...versionIds, ...removedItemIds] as SQLInputValue[];
  return db.prepare(`SELECT rowid AS _rowid, * FROM ${storedActivityTable} WHERE ${where} ORDER BY rowid`)
    .all(...values) as (Record<string, SQLOutputValue> & { _rowid: number })[];
}
