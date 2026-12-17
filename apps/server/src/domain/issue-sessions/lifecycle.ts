import { issueChanged } from '../issues/changes.ts';
import type { SessionsApi } from '@vibench/sessions';
import type { WebEvent } from '../../bus.ts';
import type { Tx } from '../../db/client.ts';
import { AppError } from '../../errors.ts';
import { recordActivity, recordRunActivity } from './activities.ts';
import { closeIssue, reopenIssue as reopenCore } from '../issues/core.ts';
import { clearAttention, raiseAttention } from './attention.ts';
import { updateMainHold, runOf, setRunStatus } from './runs.ts';
import { recordComment } from '../issues/comments.ts';
import { findSessionOfIssue, sessionView, sessionsOfIssue } from '../queries.ts';
import { sessionUpdated } from './writes.ts';
import { factsOf, onDevice } from './facts.ts';
import { hasPendingRequest } from './items.ts';
import { NO_POLICY, activePolicy, configurePolicy } from './launch.ts';

// The device engine's end and reopen of an issue (the old module's lifecycle.ts). The sessions were stopped on the
// device first (service.ts stopAndWait): what their stop does to their requests is the package's (a question is
// cancelled, a plan waits on, detached). Here only the business: the issue's status and attention, the activity,
// and the policy of its sessions (I12): off once it ended, the main session's back when it is reopened.

/** The policy of every session of the issue off: an ended issue's sessions neither resume nor continue by themselves. */
function policiesOff(tx: Tx, api: SessionsApi, issueId: string): WebEvent[] {
  return sessionsOfIssue(tx, issueId).map((session) => {
    configurePolicy(tx, api, session, NO_POLICY);
    return sessionUpdated(sessionView(tx, session));
  });
}

/** The old finishIssueEnd, for an issue whose sessions run on the device. */
export function finishIssueEnd(
  tx: Tx,
  api: SessionsApi,
  issueId: string,
  outcome: 'done' | 'cancelled',
  timestamp: string,
  { via, direct = false, comment }: { via?: 'merge'; direct?: boolean; comment?: string } = {},
): WebEvent[] {
  const open = runOf(tx, issueId).state === 'open';
  const events = setRunStatus(
    tx,
    issueId,
    { status: outcome, errorText: null, toMergeAt: null },
    timestamp,
    open ? 'withIssue' : 'defer',
  );
  const data = via === 'merge' ? { stage: 'merged' as const } : direct ? { direct: true as const } : {};
  const ended = open
    ? closeIssue(tx, issueId, outcome === 'done' ? 'done' : 'dropped', timestamp, { data, deferView: true })
    : outcome === 'cancelled'
      ? recordRunActivity(tx, { issueId, kind: 'cancelled', data: {} }, timestamp)
      : recordRunActivity(tx, { issueId, kind: 'accepted', data }, timestamp);
  events.push(...policiesOff(tx, api, issueId));
  events.push(...clearAttention(tx, issueId, { by: 'ended' }, timestamp));
  events.push(...ended.webEvents);
  if (outcome === 'cancelled' && comment !== undefined) {
    const action = { activityId: ended.id!, kind: 'cancelled' as const };
    events.push(
      ...recordComment(tx, issueId, { text: comment, author: { type: 'user' }, action }, timestamp).webEvents,
    );
  }
  events.push(...issueChanged(tx, issueId, timestamp, 'refreshed'));
  return events;
}

/**
 * The old enterToMerge: the issue waits for its merge, its sessions stopped. It has not ended: the main session's
 * policy stays (I12), so once the user goes on in it, it resumes and continues by itself as before (审阅组 6 B8). As
 * the old stopIssueSessions (B8b 决定 26): a wait for the usage limit is over (configure's quota 'end'), and the
 * requests still waiting, of a released process too, are withdrawn as at a stop by its user (requests 'withdraw').
 */
export function enterToMerge(
  tx: Tx,
  api: SessionsApi,
  issueId: string,
  timestamp: string,
  ready: boolean,
  direct: boolean,
): WebEvent[] {
  const events: WebEvent[] = [];
  for (const session of sessionsOfIssue(tx, issueId)) {
    if (!onDevice(tx, session.id)) continue;
    const patch = {
      ...(factsOf(tx, session).usageLimit !== null ? { quota: 'end' as const } : {}),
      ...(hasPendingRequest(tx, session.id) ? { requests: 'withdraw' as const } : {}),
    };
    if (Object.keys(patch).length > 0) api.configure(tx, session.id, patch);
  }
  setRunStatus(tx, issueId, { status: 'pending_merge', errorText: null, toMergeAt: timestamp }, timestamp, 'defer');
  events.push(...clearAttention(tx, issueId, { by: 'ended' }, timestamp));
  const activity = recordActivity(
    tx,
    { issueId, kind: 'accepted', data: direct ? { stage: 'to_merge', direct: true } : { stage: 'to_merge' } },
    timestamp,
  );
  events.push(
    ...activity.webEvents,
    ...(ready ? raiseAttention(tx, issueId, 'merge_ready', { activityId: activity.id }, timestamp) : []),
  );
  return events;
}

/**
 * The old reopenIssue: only the business; the user chooses when to start the process. The main session's policy is
 * back on (spec I12). An issue whose main session never got an Agent session (its start failed) is in error.
 */
export function reopenIssue(
  tx: Tx,
  api: SessionsApi,
  issueId: string,
  timestamp: string,
  backgroundTimeoutMs: number,
): WebEvent[] {
  const issue = runOf(tx, issueId);
  if (issue.status !== 'done' && issue.status !== 'cancelled') {
    if (issue.state !== 'open') return reopenCore(tx, issueId, timestamp).webEvents;
    throw new AppError(409, 'issue_not_reopenable', '只有已结束的 Issue 可以重新打开');
  }
  const activity = issue.state === 'open' ? undefined : reopenCore(tx, issueId, timestamp, { deferView: true });
  const delivery = activity ? 'withIssue' : 'defer';
  const session = findSessionOfIssue(tx, issueId);
  if (!session) {
    setRunStatus(tx, issueId, { status: 'draft', errorText: null }, timestamp, delivery);
    return [...(activity?.webEvents ?? []), ...issueChanged(tx, issueId, timestamp, 'refreshed')];
  }
  const facts = factsOf(tx, session);
  const missingId = !facts.agentSessionId;
  setRunStatus(
    tx,
    issueId,
    {
      status: missingId ? 'error' : 'running',
      errorText: missingId ? (facts.errorDetail ?? facts.errorMessage ?? issue.errorText) : null,
    },
    timestamp,
    delivery,
  );
  // Reopening is not changing code: the main branch is held again once a session that writes code works.
  updateMainHold(tx, issueId, { mainReleasedAt: timestamp });
  configurePolicy(tx, api, session, activePolicy(backgroundTimeoutMs));
  return [
    ...(activity?.webEvents ?? []),
    ...raiseAttention(tx, issueId, 'reopened', activity?.id ? { activityId: activity.id } : {}, timestamp),
    sessionUpdated(sessionView(tx, session)),
  ];
}
