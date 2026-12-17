import { updateAttention, runOf } from './runs.ts';
import { issueChanged } from '../issues/changes.ts';
import type { ItemRemoval } from '@vibench/http';
import { and, eq, inArray } from 'drizzle-orm';
import type { WebEvent } from '../../bus.ts';
import type { Tx } from '../../db/client.ts';
import {
  issueItems,
  issueItemVersions,
  removedPlanRequests,
  sessionItems,
  sessions,
} from '../../db/schema.ts';
import { AppError, notFound } from '../../errors.ts';
import { planActivities, deleteRunActivities, recordActivity } from './activities.ts';
import { clearAttention } from './attention.ts';
import { type VersionAddress, itemLostVersions, requireVersion } from './issue-items.ts';
import { findSessionOfIssue, requireSession } from '../queries.ts';
import { itemUpdated, sessionUpdated, updateSession } from './writes.ts';
import { type IssueItemRow, type IssueItemVersionRow, isAlive, toItemView } from '../views.ts';
import { factsOf } from './facts.ts';
import { isReplicaTable, itemRow, itemTable } from './items.ts';
import { requestUpdated } from './plans.ts';
import { waitingForSessions } from '../waiting.ts';

// Deleting the issue's plan as a whole (kb/plans/2026-11-11-plan-as-issue-data.md, 4. 删除 plan): to
// start over when a plan went the wrong way. Or one version of it alone
// (kb/plans/2026-11-24-delete-plan-version-and-artifact-batch.md): the others stay as they are, and its
// number is not used again (issue_items.lastVersion). The last version left goes with the whole plan.

/**
 * The item's versions, for the caller to check that none is being sent back or executed; refused
 * when the item is not the issue's plan, or a live process still waits for an answer to one of them.
 */
export function plannedRemoval(tx: Tx, issueId: string, itemId: string): { versionIds: string[] } {
  const item = requirePlanItem(tx, issueId, itemId);
  const versionIds = tx
    .select({ id: issueItemVersions.id })
    .from(issueItemVersions)
    .where(eq(issueItemVersions.issueItemId, item.id))
    .all()
    .map((v) => v.id);
  refuseWaiting(tx, versionIds);
  return { versionIds };
}

/**
 * The version to delete alone, for the caller to check that it is not being sent back or executed;
 * last: it is the only one left, and the whole plan goes. Refused when the item is not the issue's
 * plan, or a live process still waits for an answer to this version: only this one counts.
 */
export function plannedVersionRemoval(
  tx: Tx,
  address: VersionAddress,
): { item: IssueItemRow; version: IssueItemVersionRow; last: boolean } {
  const item = requirePlanItem(tx, address.issueId, address.itemId);
  const version = requireVersion(tx, address);
  refuseWaiting(tx, [version.id]);
  const count = tx
    .select({ id: issueItemVersions.id })
    .from(issueItemVersions)
    .where(eq(issueItemVersions.issueItemId, item.id))
    .all().length;
  return { item, version, last: count === 1 };
}

function requirePlanItem(tx: Tx, issueId: string, itemId: string): IssueItemRow {
  runOf(tx, issueId);
  const item = tx.select().from(issueItems).where(eq(issueItems.id, itemId)).get();
  if (!item || item.issueId !== issueId) throw notFound('item');
  if (item.type !== 'plan') throw new AppError(422, 'invalid_request', '只能删除 plan');
  return item;
}

/** A live process still waits for an answer to one of these versions (a native request, not detached). */
function refuseWaiting(tx: Tx, versionIds: string[]): void {
  for (const { row } of requestsOf(tx, versionIds)) {
    const data = row.data;
    if (
      data.kind === 'request' &&
      data.state === 'pending' &&
      data.request.kind === 'plan' &&
      data.request.native &&
      !data.detached &&
      isAlive(factsOf(tx, requireSession(tx, row.sessionId)))
    )
      throw new AppError(409, 'plan_busy', '有会话还在等这一版 plan 的回复，先打断它');
  }
}

/**
 * Deletes the plan and all its versions. The requests on the timeline point at nothing any more, so
 * the web shows no card for them, and those still waiting are cancelled; the plan's activities go,
 * one records the deletion; a wait for the plan ends. Sessions that executed a version keep its text
 * in their first message. The next plan submitted is version 1. Returns what to push.
 */
export function removePlan(tx: Tx, issueId: string, itemId: string, timestamp: string): WebEvent[] {
  const { versionIds } = plannedRemoval(tx, issueId, itemId);
  const events: WebEvent[] = [{ type: 'issue.item.deleted', issueId, itemId }];
  const detached = detachRequests(tx, versionIds, timestamp);
  events.push(...detached.events);
  const touched = detached.sessionIds;
  // The plan's activities, as session removal finds them (sessions/removal.ts).
  const activities = planActivities(tx, issueId, 'itemId', itemId);
  const issue = runOf(tx, issueId);
  if (issue.attentionReason === 'plan')
    events.push(
      ...clearAttention(tx, issueId, { by: 'agent' }, timestamp).filter(
        (e) => e.type !== 'issue.activity.updated' || !activities.includes(e.activity.id),
      ),
    );
  // Most often there is nothing to clear: the attention moved on since the plan was submitted.
  const cleared = {
    ...(issue.shelvedReason === 'plan' ? { shelvedReason: null, shelvedAt: null } : {}),
    ...(issue.attentionActivityId !== null && activities.includes(issue.attentionActivityId)
      ? { attentionActivityId: null }
      : {}),
  };
  updateAttention(tx, issueId, cleared);
  deleteRunActivities(tx, activities);
  forgetVerificationPlans(tx, versionIds);
  tx.delete(issueItemVersions).where(inArray(issueItemVersions.id, versionIds)).run();
  tx.delete(issueItems).where(eq(issueItems.id, itemId)).run();
  events.push(...detached.afterDelete());
  for (const sessionId of touched) events.push(sessionUpdated(updateSession(tx, sessionId, {}, timestamp)));
  events.push(
    ...recordActivity(tx, { issueId, kind: 'plan_deleted', data: { itemId, versions: versionIds.length } }, timestamp)
      .webEvents,
  );
  events.push(...issueChanged(tx, issueId, timestamp, 'touched'));
  return events;
}

/**
 * Deletes one version of the plan; the others and their numbers stay. Its request on the timeline
 * points at nothing any more and is cancelled if it still waited; its plan_version and plan_executed
 * go, plan_version_deleted records the deletion. A wait for the plan, or a shelf, ends when the main
 * session no longer waits for a plan once the request is cancelled. A session that executed it keeps
 * the text in its first message. The only version left: the whole plan goes (removePlan), its item
 * in deleted.itemIds. Returns what to push and what is gone.
 */
export function removePlanVersion(
  tx: Tx,
  address: VersionAddress,
  timestamp: string,
): { events: WebEvent[]; deleted: ItemRemoval } {
  const { issueId } = address;
  const { item, version, last } = plannedVersionRemoval(tx, address);
  if (last) return { events: removePlan(tx, issueId, item.id, timestamp), deleted: { itemIds: [item.id], versionIds: [] } };
  const requests = detachRequests(tx, [version.id], timestamp);
  const activities = planActivities(tx, issueId, 'versionId', version.id);
  const gone = new Set(activities);
  const main = findSessionOfIssue(tx, issueId);
  const waits = main !== undefined && waitingForSessions(tx, [main]).get(main.id) === 'plan';
  const issue = runOf(tx, issueId);
  const attention =
    issue.attentionReason === 'plan' && !waits
      ? clearAttention(tx, issueId, { by: 'agent' }, timestamp).filter(
          (e) => e.type === 'issue.activity.updated' && !gone.has(e.activity.id),
        )
      : [];
  const now = runOf(tx, issueId);
  const cleared = {
    ...(now.shelvedReason === 'plan' && !waits ? { shelvedReason: null, shelvedAt: null } : {}),
    ...(now.attentionActivityId !== null && gone.has(now.attentionActivityId) ? { attentionActivityId: null } : {}),
  };
  updateAttention(tx, issueId, cleared);
  deleteRunActivities(tx, activities);
  forgetVerificationPlans(tx, [version.id]);
  tx.delete(issueItemVersions).where(eq(issueItemVersions.id, version.id)).run();
  const events: WebEvent[] = [
    { type: 'issue.item.versions.deleted', issueId, versionIds: [version.id] },
    ...itemLostVersions(tx, [item.id], timestamp),
    ...requests.events,
    ...requests.afterDelete(),
  ];
  for (const sessionId of requests.sessionIds) events.push(sessionUpdated(updateSession(tx, sessionId, {}, timestamp)));
  events.push(
    ...attention,
    ...recordActivity(
      tx,
      { issueId, kind: 'plan_version_deleted', data: { itemId: item.id, versionId: version.id, version: version.version } },
      timestamp,
    ).webEvents,
  );
  events.push(...issueChanged(tx, issueId, timestamp, 'touched'));
  return { events, deleted: { itemIds: [], versionIds: [version.id] } };
}

/**
 * The requests that brought these versions point at nothing any more, so the web shows no card for
 * them; those still waiting are cancelled. Every one is marked removed by its (sessionId, requestId)
 * (removed_plan_requests, read by plans.ts planRequestView): the timeline of a session on the device is the
 * device's, and a request whose version is not made yet must not read as removed. With the legacy engine the
 * old module's items are also changed as before (the old reads read them); a session on the device's item is
 * pushed as it reads once the versions are gone (afterDelete). Returns what to push and the sessions they are in.
 */
function detachRequests(
  tx: Tx,
  versionIds: string[],
  timestamp: string,
): { events: WebEvent[]; sessionIds: Set<string>; afterDelete: () => WebEvent[] } {
  markRemoved(tx, versionIds, timestamp);
  const events: WebEvent[] = [];
  const sessionIds = new Set<string>();
  const later: { sessionId: string; requestId: string }[] = [];
  for (const { row, table } of requestsOf(tx, versionIds)) {
    sessionIds.add(row.sessionId);
    if (row.requestId !== null) later.push({ sessionId: row.sessionId, requestId: row.requestId });
  }
  return {
    events,
    sessionIds,
    afterDelete: () => later.flatMap(({ sessionId, requestId }) => requestUpdated(tx, sessionId, requestId)),
  };
}

/** The requests of these versions are the user's deleted ones from now on. */
function markRemoved(tx: Tx, versionIds: string[], timestamp: string): void {
  const versions = tx
    .select({ sessionId: issueItemVersions.sessionId, requestId: issueItemVersions.requestId })
    .from(issueItemVersions)
    .where(inArray(issueItemVersions.id, versionIds))
    .all();
  for (const { sessionId, requestId } of versions) {
    if (sessionId === null || requestId === null) continue;
    tx.insert(removedPlanRequests).values({ sessionId, requestId, removedAt: timestamp }).onConflictDoNothing().run();
  }
}

/** Old sessions that verified against these versions: retired, but still a reference. */
function forgetVerificationPlans(tx: Tx, versionIds: string[]): void {
  tx.update(sessions)
    .set({ verificationPlanVersionId: null })
    .where(inArray(sessions.verificationPlanVersionId, versionIds))
    .run();
}

/** The items of the requests that brought these versions. */
function requestsOf(tx: Tx, versionIds: string[]) {
  const versions = tx
    .select({ sessionId: issueItemVersions.sessionId, requestId: issueItemVersions.requestId })
    .from(issueItemVersions)
    .where(inArray(issueItemVersions.id, versionIds))
    .all();
  return versions.flatMap(({ sessionId, requestId }) => {
    if (sessionId === null || requestId === null) return [];
    const items = itemTable(tx, sessionId);
    return tx.select().from(items)
      .where(and(eq(items.sessionId, sessionId), eq(items.requestId, requestId), eq(items.kind, 'request')))
      .all()
      .map((row) => ({ row: itemRow(items, row), table: items }));
  });
}
