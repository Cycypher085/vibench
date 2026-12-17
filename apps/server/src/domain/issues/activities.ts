import type { ActivityDataByKind, ActivityKind } from '@vibench/http';
import { and, count, desc, eq, inArray, lt, max, sql } from 'drizzle-orm';
import type { Tx } from '../../db/client.ts';
import { issueActivities, issues } from '../../db/schema.ts';
import { newId } from '../../ids.ts';
import { nextPosition } from './timeline.ts';
import { activityChanged } from './changes.ts';

export type ActivityInput<K extends ActivityKind> = {
  issueId: string;
  kind: K;
  data: ActivityDataByKind[K];
};

export function recordOwnActivity<K extends ActivityKind>(
  tx: Tx, input: ActivityInput<K>, timestamp: string, id = newId('act'),
) {
  tx.insert(issueActivities).values({ id, ...input, position: nextPosition(tx), createdAt: timestamp, updatedAt: timestamp }).run();
  return { id, webEvents: activityChanged(tx, input.issueId, id) };
}

export function createdBySession(tx: Tx, sessionId: string): number {
  return tx.select({ total: count() }).from(issueActivities).where(and(
    eq(issueActivities.kind, 'created'), sql`json_extract(${issueActivities.data}, '$.by.sessionId') = ${sessionId}`,
  )).get()!.total;
}

export function creationReceipt(tx: Tx, activityId: string) {
  return tx.select({ number: issues.number }).from(issueActivities)
    .innerJoin(issues, eq(issues.id, issueActivities.issueId)).where(eq(issueActivities.id, activityId)).get();
}

export function ownActivity(tx: Tx, id: string) {
  return tx.select().from(issueActivities).where(eq(issueActivities.id, id)).get();
}

/** Clearing history takes the Issue back to draft. The run has already removed To Merge. */
export function clearLifecycleActivities(tx: Tx, issueId: string) {
  return tx.delete(issueActivities).where(and(
    eq(issueActivities.issueId, issueId), inArray(issueActivities.kind, ['accepted', 'cancelled', 'reopened']),
  )).returning({ id: issueActivities.id }).all().map(row => row.id);
}

/** Read only Issue history. A run may have its own accepted/cancelled with no session ID. */
export function ownActivityPage(tx: Tx, issueId: string, before: number | undefined, limit: number) {
  return tx.select().from(issueActivities).where(and(
    eq(issueActivities.issueId, issueId), before === undefined ? undefined : lt(issueActivities.position, before),
  )).orderBy(desc(issueActivities.position)).limit(limit).all();
}

export function creationActivity(tx: Tx, issueId: string) {
  return tx.select({ data: issueActivities.data }).from(issueActivities)
    .where(and(eq(issueActivities.issueId, issueId), eq(issueActivities.kind, 'created')))
    .orderBy(issueActivities.position).limit(1).get()?.data as ActivityDataByKind['created'] | undefined;
}

export function projectCommentWatermarks(tx: Tx) {
  return tx.select({
    projectId: issues.projectId, position: max(issueActivities.position), at: max(issueActivities.createdAt),
  }).from(issueActivities).innerJoin(issues, eq(issues.id, issueActivities.issueId))
    .where(eq(issueActivities.kind, 'comment')).groupBy(issues.projectId).all();
}
