import { eq, inArray } from 'drizzle-orm';
import type { WebEvent } from '../../bus.ts';
import type { Tx } from '../../db/client.ts';
import {
  issueAttentionSpans,
  issueRunActivities,
  type IssueActivityRow,
  type IssueAttentionSpan,
} from '../../db/schema.ts';
import { ownActivity } from '../issues/activities.ts';
import { activityChanged } from '../issues/changes.ts';
import { nextUpdatedAt } from '../timestamps.ts';

export function intervalOf(tx: Tx, id: string) {
  return tx.select().from(issueAttentionSpans).where(eq(issueAttentionSpans.activityId, id)).get();
}

export function intervalsOf(tx: Tx, issueId: string) {
  const rows = tx.select().from(issueAttentionSpans).where(eq(issueAttentionSpans.issueId, issueId)).all();
  return new Map(rows.map((row) => [row.activityId, row]));
}

export function deleteIntervals(tx: Tx, ids: string[]) {
  if (ids.length) tx.delete(issueAttentionSpans).where(inArray(issueAttentionSpans.activityId, ids)).run();
}

export function activityVersion(row: IssueActivityRow, span?: IssueAttentionSpan) {
  return span && span.updatedAt > row.updatedAt ? span.updatedAt : row.updatedAt;
}

export function nextActivityUpdate(tx: Tx, row: IssueActivityRow, timestamp: string) {
  return nextUpdatedAt(activityVersion(row, intervalOf(tx, row.id)), timestamp);
}

function anchor(tx: Tx, id: string) {
  return tx.select().from(issueRunActivities).where(eq(issueRunActivities.id, id)).get() ?? ownActivity(tx, id);
}

export function openInterval(tx: Tx, id: string, timestamp: string): WebEvent[] {
  const row = anchor(tx, id);
  if (!row) return [];
  const updatedAt = nextActivityUpdate(tx, row, timestamp);
  tx.insert(issueAttentionSpans)
    .values({ activityId: id, issueId: row.issueId, since: timestamp, updatedAt })
    .onConflictDoUpdate({ target: issueAttentionSpans.activityId, set: { since: timestamp, updatedAt } })
    .run();
  return activityChanged(tx, row.issueId, id);
}

export function closeInterval(tx: Tx, id: string, outcome: 'handled' | 'shelved', timestamp: string): WebEvent[] {
  const row = anchor(tx, id);
  if (!row) return [];
  tx.update(issueAttentionSpans)
    .set({ until: timestamp, outcome, updatedAt: nextActivityUpdate(tx, row, timestamp) })
    .where(eq(issueAttentionSpans.activityId, id))
    .run();
  return activityChanged(tx, row.issueId, id);
}
