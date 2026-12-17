import type { RequestEvent } from '@vibench/sessions';
import { pointAt, planActivity, planTitle } from '../activities.ts';
import type { RequestData } from '@vibench/sessions';
import { isBlockingRequest } from '../../waiting.ts';
import { addRequestedVersion, requestUpdated, versionOfRequest, wasRemoved } from '../plans.ts';
import { type Reaction, itemOf, raise, record, waitingOf } from './context.ts';

/**
 * request: a question or a plan began to wait for the user (activity-events.ts on request items, plan-requests.ts).
 * A question: its activity; the issue waits with it when the main session waits for its user with a question and
 * it blocks. A plan: below.
 */
export function request(r: Reaction, event: RequestEvent): void {
  const item = itemOf(r, event.item);
  if (item?.data.kind !== 'request') return;
  if (event.requestKind === 'plan') return plan(r, item.id, item.data);
  if (item.data.request.kind !== 'question') return;
  const count = item.data.request.questions?.length ?? 0;
  const id = record(r, 'question', { requestId: event.request, count }, item.id);
  if (waitingOf(r) === 'question' && isBlockingRequest(item.data)) raise(r, 'question', id);
}

/**
 * A plan (issue-on-sessions.md 6BC「request（plan）」): its version, the older ones that waited cancelled, the
 * plan_version activity, and the issue waits with it when the main session waits for a plan; the item pushed once
 * more, with its version on it. The Reporter's plan (addRequest) has its version and activity from the report's
 * transaction already: the activity gets the item's number. A plan nobody can read brings no version, as before.
 */
function plan(r: Reaction, itemId: number, data: RequestData): void {
  if (data.request.kind !== 'plan') return;
  const existing = versionOfRequest(r.tx, r.session.id, data.requestId);
  // The Reporter's: its version, activity and attention (with the report) are the report's transaction's. Deleted by
  // the user before the device had it: it stays deleted (审阅组 5 B3).
  if (existing || wasRemoved(r.tx, r.session.id, data.requestId)) {
    if (existing) numberActivity(r, existing.id, itemId);
    r.webEvents.push(...requestUpdated(r.tx, r.session.id, data.requestId));
    return;
  }
  let activityId: string | undefined;
  if (data.request.plan) {
    // One that comes after its issue ended is cancelled as it arrives (ingest.ts).
    const added = addRequestedVersion(r.tx, r.session, data.requestId, data.request.plan, !r.quiet, r.timestamp);
    r.webEvents.push(...added.webEvents);
    const { version } = added;
    activityId = record(
      r,
      'plan_version',
      {
        versionId: version.id,
        itemId: version.issueItemId,
        version: version.version,
        title: planTitle(version.content) ?? null,
      },
      itemId,
    );
  }
  if (waitingOf(r) === 'plan') raise(r, 'plan', activityId);
  r.webEvents.push(...requestUpdated(r.tx, r.session.id, data.requestId));
}

/** The plan_version activity written with the report gets the item's number; its id. */
function numberActivity(r: Reaction, versionId: string, itemId: number): string | undefined {
  const activity = planActivity(r.tx, r.session.id, versionId);
  if (!activity) return undefined;
  if (activity.sessionItemId === null) r.webEvents.push(...pointAt(r.tx, activity.id, itemId, r.timestamp));
  return activity.id;
}
