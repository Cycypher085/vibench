import { and, eq, inArray, isNull, lt } from 'drizzle-orm';
import type { WebEvent } from '../../bus.ts';
import type { Tx } from '../../db/client.ts';
import { issueItemVersions, removedPlanRequests, sessions } from '../../db/schema.ts';
import { addPlanVersion, updateVersion, versionAdded } from './issue-items.ts';
import type { Plan } from './plan-review.ts';
import { findRequest, requestRow, sessionView } from '../queries.ts';
import type { RequestData } from '@vibench/sessions';
import { itemUpdated, sessionUpdated } from './writes.ts';
import { type IssueItemVersionRow, type ItemView, type SessionRow, toItemView } from '../views.ts';

// A plan's state is on its version alone (kb/plans/2026-12-07-runtime-layering/issue-on-sessions.md,
// I10 and I33): its request on the timeline records what happened in the session, the version of the
// same (sessionId, requestId) says what became of the plan.

export type RequestedVersion = Pick<IssueItemVersionRow, 'id' | 'decision' | 'endedAs'>;

/** The version a plan's request brought; undefined for a request that brought none, or a deleted one. */
export function versionOfRequest(tx: Tx, sessionId: string, requestId: string): IssueItemVersionRow | undefined {
  return tx
    .select()
    .from(issueItemVersions)
    .where(and(eq(issueItemVersions.sessionId, sessionId), eq(issueItemVersions.requestId, requestId)))
    .get();
}

/**
 * The item as it reads with its plan. version: the one its request brought. removed: there is none
 * because the user deleted it: a request that still waited is cancelled, one answered stays answered (as the old
 * module's detachRequests left it). Without either the item reads as it is: the version is not made yet.
 * Anything but a plan's request is returned as given.
 */
export function planRequestView(item: ItemView, version: RequestedVersion | undefined, removed: boolean): ItemView {
  if (item.kind !== 'request' || item.request.kind !== 'plan') return item;
  if (!version)
    return { ...item, issueItemVersionId: null, ...(removed && item.state === 'pending' ? { state: 'cancelled' as const } : {}) };
  const view = { ...item, issueItemVersionId: version.id };
  if (version.decision !== null || version.endedAs === 'closed') return { ...view, state: 'answered' };
  // A newer plan cancels an older version, but not a request its process still waits on: answering
  // that is the only way the process goes on.
  const waitedOn = item.state === 'pending' && item.request.native && !item.detached;
  if (version.endedAs === 'cancelled' && !waitedOn) return { ...view, state: 'cancelled' };
  return view;
}

/** planRequestView with what the database holds of the item's plan. */
export function withPlan(tx: Tx, item: ItemView): ItemView {
  if (item.kind !== 'request' || item.request.kind !== 'plan') return item;
  const version = versionOfRequest(tx, item.sessionId, item.requestId);
  return planRequestView(item, version, !version && wasRemoved(tx, item.sessionId, item.requestId));
}

export function wasRemoved(tx: Tx, sessionId: string, requestId: string): boolean {
  return !!tx
    .select({ at: removedPlanRequests.removedAt })
    .from(removedPlanRequests)
    .where(and(eq(removedPlanRequests.sessionId, sessionId), eq(removedPlanRequests.requestId, requestId)))
    .get();
}

/** A pending plan's request not deleted by the user: whether it still waits, with the version it brought. */
function waitsWith(data: RequestData, version: RequestedVersion | undefined): boolean {
  if (!version) return true;
  if (version.decision !== null || version.endedAs === 'closed') return false;
  return version.endedAs !== 'cancelled' || (data.request.kind === 'plan' && data.request.native && !data.detached);
}

/**
 * planStillWaits for several requests (a list's), in two queries whatever their number (review rl-p6-rev8 B3): the
 * function it returns answers for each of them.
 */
export function plansStillWaiting(
  tx: Tx,
  requests: { sessionId: string; data: RequestData }[],
): (sessionId: string, data: RequestData) => boolean {
  const plans = requests.filter(({ data }) => data.state === 'pending' && data.request.kind === 'plan');
  const key = (sessionId: string | null, requestId: string | null) => `${sessionId}/${requestId}`;
  const sessionIds = [...new Set(plans.map((plan) => plan.sessionId))];
  const requestIds = [...new Set(plans.map((plan) => plan.data.requestId))];
  const removed = new Set(
    plans.length
      ? tx
          .select({ sessionId: removedPlanRequests.sessionId, requestId: removedPlanRequests.requestId })
          .from(removedPlanRequests)
          .where(and(inArray(removedPlanRequests.sessionId, sessionIds), inArray(removedPlanRequests.requestId, requestIds)))
          .all()
          .map((row) => key(row.sessionId, row.requestId))
      : [],
  );
  const versions = new Map(
    plans.length
      ? tx
          .select({
            id: issueItemVersions.id,
            sessionId: issueItemVersions.sessionId,
            requestId: issueItemVersions.requestId,
            decision: issueItemVersions.decision,
            endedAs: issueItemVersions.endedAs,
          })
          .from(issueItemVersions)
          .where(and(inArray(issueItemVersions.sessionId, sessionIds), inArray(issueItemVersions.requestId, requestIds)))
          .all()
          .map((row) => [key(row.sessionId, row.requestId), row])
      : [],
  );
  return (sessionId, data) => {
    if (data.state !== 'pending' || data.request.kind !== 'plan') return data.state === 'pending';
    if (removed.has(key(sessionId, data.requestId))) return false;
    return waitsWith(data, versions.get(key(sessionId, data.requestId)));
  };
}

/** The request item of a version as it reads now, for pushing it; none when it is not on the timeline (yet). */
export function requestUpdated(tx: Tx, sessionId: string, requestId: string): WebEvent[] {
  const row = requestRow(findRequest(tx, sessionId, requestId));
  return row ? [itemUpdated(withPlan(tx, toItemView(row)))] : [];
}

/**
 * requestUpdated, and the session as it reads once the version its request brought is decided or restored (what the
 * session waits for changes with it: the old module's setRequestState pushed it too).
 */
export function requestAndSessionUpdated(tx: Tx, sessionId: string, requestId: string): WebEvent[] {
  const session = tx.select().from(sessions).where(eq(sessions.id, sessionId)).get();
  return [...requestUpdated(tx, sessionId, requestId), ...(session ? [sessionUpdated(sessionView(tx, session))] : [])];
}

/**
 * A plan's request brought a version (issue-on-sessions.md 6BC「request（plan）」; the old module's planVersionOf).
 * One that waits cancels the older versions that still wait: the version alone, its request reads cancelled on it
 * (planRequestView), save one a live process waits on. One that came after its issue ended is made cancelled.
 * Returns the version and what to push.
 */
export function addRequestedVersion(
  tx: Tx,
  session: Pick<SessionRow, 'id' | 'issueId'>,
  requestId: string,
  plan: Plan,
  waits: boolean,
  timestamp: string,
): { version: IssueItemVersionRow; webEvents: WebEvent[] } {
  const version = addPlanVersion(tx, session, requestId, plan, timestamp, waits ? null : 'cancelled');
  const webEvents = waits ? cancelOlder(tx, version, timestamp) : [];
  webEvents.push(versionAdded(tx, version.id));
  return { version, webEvents };
}

function cancelOlder(tx: Tx, newer: IssueItemVersionRow, timestamp: string): WebEvent[] {
  const older = tx
    .select()
    .from(issueItemVersions)
    .where(
      and(
        eq(issueItemVersions.issueItemId, newer.issueItemId),
        lt(issueItemVersions.version, newer.version),
        isNull(issueItemVersions.decision),
        isNull(issueItemVersions.endedAs),
      ),
    )
    .all();
  const webEvents: WebEvent[] = [];
  for (const version of older) {
    updateVersion(tx, version.id, { endedAs: 'cancelled' }, timestamp);
    if (version.sessionId === null || version.requestId === null) continue;
    webEvents.push(...requestUpdated(tx, version.sessionId, version.requestId));
    const session = tx.select().from(sessions).where(eq(sessions.id, version.sessionId)).get();
    if (session) webEvents.push(sessionUpdated(sessionView(tx, session)));
  }
  return webEvents;
}
