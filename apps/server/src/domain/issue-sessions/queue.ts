import { runOf } from './runs.ts';
import type { ClientActor, IssueQueue } from '@vibench/http';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { WebEvent } from '../../bus.ts';
import type { Tx } from '../../db/client.ts';
import { issueQueue, type IssueQueueRow, type QueueFailure, type QueueKind, type QueuePayload } from '../../db/schema.ts';
import { latestQueuedId, recordActivity } from './activities.ts';
import { branchHolder, holders, type Place } from './main-branch.ts';
import { type NamedSession, namedSessions, queuedName } from '../session-names.ts';
import type { IssueRow } from '../views.ts';

// The queue for a place on the main branch (kb/plans/2026-11-09-auto-queue.md「排队与准入」): an issue has
// at most one entry. A pending one (failedAt null) is what status waiting means; one that failed to start
// is kept only to say why. Only the reads and writes of the table are here; what is admitted when is
// sessions/queue-pump.ts, the admission itself SessionService.admitQueued.

export function entryOf(tx: Tx, issueId: string): IssueQueueRow | undefined {
  return tx.select().from(issueQueue).where(eq(issueQueue.issueId, issueId)).get();
}

export function pendingOf(tx: Tx, issueId: string): IssueQueueRow | undefined {
  return tx.select().from(issueQueue).where(and(eq(issueQueue.issueId, issueId), isNull(issueQueue.failedAt))).get();
}

export type PendingRequest = IssueQueueRow & { queuedId: string };

/** Capture the payload and its identity in the same read transaction. */
export function pendingRequest(tx: Tx, issueId: string): PendingRequest | undefined {
  const entry = pendingOf(tx, issueId);
  if (!entry) return;
  const queuedId = latestQueuedId(tx, issueId);
  if (!queuedId) throw new Error('Missing queued activity for ' + issueId);
  return { ...entry, queuedId };
}

export function stillPending(tx: Tx, issueId: string, queuedId: string): boolean {
  return !!pendingOf(tx, issueId) && latestQueuedId(tx, issueId) === queuedId;
}

/**
 * Every entry, first come first. The table holds only the issues that queue or failed to, so a list
 * of issues reads it once (queries.ts mainViewOf) rather than once an issue.
 */
export function queueEntries(tx: Tx): IssueQueueRow[] {
  return tx.select().from(issueQueue).orderBy(asc(issueQueue.createdAt), sql`rowid`).all();
}

/** The pending entries of a place among `entries`, in their order. */
export const pendingIn = (entries: IssueQueueRow[], place: Place): IssueQueueRow[] =>
  entries.filter((entry) => entry.failedAt === null && entry.deviceId === place.deviceId && entry.cwd === place.cwd);

/** The pending entries of a place, first come first. */
export function pendingAt(tx: Tx, place: Place): IssueQueueRow[] {
  return tx.select().from(issueQueue)
    .where(and(eq(issueQueue.deviceId, place.deviceId), eq(issueQueue.cwd, place.cwd), isNull(issueQueue.failedAt)))
    .orderBy(asc(issueQueue.createdAt), sql`rowid`).all();
}

/** Every place some entry waits for. */
export function pendingPlaces(tx: Tx): Place[] {
  return tx.selectDistinct({ deviceId: issueQueue.deviceId, cwd: issueQueue.cwd }).from(issueQueue).where(isNull(issueQueue.failedAt)).all();
}

/** The issue queues for the place; it takes the place of a failed entry of the issue. */
export function enqueue(
  tx: Tx,
  entry: { issueId: string; projectId: string; place: Place; payload: QueuePayload; userId: string },
  timestamp: string,
  by?: ClientActor,
): WebEvent[] {
  const { kind } = entry.payload;
  const row = { issueId: entry.issueId, projectId: entry.projectId, deviceId: entry.place.deviceId, cwd: entry.place.cwd, kind, payload: entry.payload, userId: entry.userId, createdAt: timestamp, failedAt: null, failure: null };
  tx.insert(issueQueue).values(row).onConflictDoUpdate({ target: issueQueue.issueId, set: row }).run();
  const data = { kind, ...(by && { by }), ...(entry.payload.kind === 'execute' ? { version: entry.payload.version } : {}), ...(entry.payload.kind === 'merge' && entry.payload.auto ? { auto: true as const } : {}) };
  return recordActivity(tx, { issueId: entry.issueId, kind: 'queued', data }, timestamp).webEvents;
}

/**
 * The pending entry leaves the queue: started (bypass: 立即开始), cancelled by the user, or dropped as
 * the issue left waiting. Nothing when there is none.
 */
export function dequeue(tx: Tx, issueId: string, outcome: 'started' | 'cancelled' | 'dropped', timestamp: string, bypass = false): { entry: IssueQueueRow | undefined; webEvents: WebEvent[] } {
  const entry = pendingOf(tx, issueId);
  if (!entry) return { entry, webEvents: [] };
  tx.delete(issueQueue).where(eq(issueQueue.issueId, issueId)).run();
  const data = { kind: entry.kind, outcome, ...(bypass ? { bypass: true as const } : {}) };
  return { entry, webEvents: recordActivity(tx, { issueId, kind: 'dequeued', data }, timestamp).webEvents };
}

/** Admitting the entry failed: it stays to say why, out of the queue. Answers the activity that records it. */
export function markFailed(tx: Tx, issueId: string, failure: QueueFailure, timestamp: string): { id: string; webEvents: WebEvent[] } {
  const entry = pendingOf(tx, issueId)!;
  tx.update(issueQueue).set({ failedAt: timestamp, failure }).where(eq(issueQueue.issueId, issueId)).run();
  return recordActivity(tx, { issueId, kind: 'dequeued', data: { kind: entry.kind, outcome: 'failed', code: failure.code, message: failure.message } }, timestamp);
}

/**
 * Issue.run.queue: the pending entry, or the failed one while the issue's attention says so. earlier: the
 * issue's sessions when the caller has read them already; read here only for a session left unnamed.
 */
export function queueView(tx: Tx, issue: IssueRow, entries = queueEntries(tx), earlier?: NamedSession[]): IssueQueue | null {
  return queueProjection(tx, issue, entries, earlier, true);
}

export function queueSummary(tx: Tx, issue: IssueRow, entries: IssueQueueRow[], earlier: NamedSession[]) {
  const view = queueProjection(tx, issue, entries, earlier, false);
  if (!view) return null;
  const { kind, position, failure, auto, version, sessionName } = view;
  return { kind, position, failure, auto, version, sessionName };
}

function queueProjection(
  tx: Tx, issue: IssueRow, entries: IssueQueueRow[], earlier: NamedSession[] | undefined, includeBlockers: boolean,
): IssueQueue | null {
  const entry = entries.find((each) => each.issueId === issue.id);
  if (!entry || (entry.failedAt !== null && issue.attentionReason !== 'queue_failed')) return null;
  const { payload } = entry;
  const view: IssueQueue = {
    kind: entry.kind satisfies QueueKind,
    deviceId: entry.deviceId,
    cwd: entry.cwd,
    since: entry.createdAt,
    auto: payload.kind === 'merge' && payload.auto,
    version: payload.kind === 'execute' ? payload.version : null,
    sessionName: payload.kind === 'session' ? queuedName(earlier ?? namedSessions(tx, issue.id), payload.input) : null,
    position: null,
    blockers: [],
    failure: entry.failure && entry.failedAt ? { ...entry.failure, at: entry.failedAt } : null,
  };
  if (entry.failedAt !== null) return view;
  const place = { deviceId: entry.deviceId, cwd: entry.cwd };
  const queue = pendingIn(entries, place);
  const index = queue.findIndex((each) => each.issueId === issue.id);
  view.position = index + 1;
  if (includeBlockers) view.blockers = [
    ...holders(tx, { id: entry.projectId }, place, issue.id),
    ...queue.slice(0, index).map((each) => branchHolder(runOf(tx, each.issueId), true)),
  ];
  return view;
}
