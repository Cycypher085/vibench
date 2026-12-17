import { updateAttention, runOf } from './runs.ts';
import { issueChanged } from '../issues/changes.ts';
import type { WebEvent } from '../../bus.ts';
import type { Tx } from '../../db/client.ts';
import type { AttentionAction, AttentionReason } from '../../db/schema.ts';
import { factsOf } from './facts.ts';
import { itemTable } from './items.ts';
import { and, eq, gt, inArray } from 'drizzle-orm';
import { findSessionOfIssue, isSuperseded, requireSession } from '../queries.ts';
import { waitingForSessions } from '../waiting.ts';
import { openInterval, closeInterval } from './attention-spans.ts';

export type ClearCause = { by: 'user'; actions: AttentionAction[] } | { by: 'agent' | 'ended' | 'shelved' };
const PRIORITY: Record<AttentionReason, number> = {
  merge_ready: 1, merge_incomplete: 1, merge_verification_failed: 1, merge_needs_user: 1,
  question: 3, plan: 2, error: 1, usage_limit: 1, turn_end: 0, interrupted: 0, resume_needed: 0, reopened: 0,
  // A verification session's turn ended (verification.ts settleAfterTurn): these stand in for its turn_end.
  verification_needs_user: 1, development_done: 1, verification_passed: 1, verification_failed: 1, verification_missing: 1, review_missing: 1,
  queue_failed: 1,
};
// A merge session, or one the user added (append), takes over from the main one: whatever the
// issue waited for ends with it.
const ACTIONS: Record<AttentionReason, AttentionAction[]> = {
  merge_ready: ['message', 'resume', 'merge', 'append'],
  merge_incomplete: ['message', 'merge', 'append'], merge_verification_failed: ['message', 'merge', 'append'], merge_needs_user: ['message', 'merge', 'append'],
  usage_limit: ['continue', 'message', 'retry', 'resume', 'merge', 'append'],
  question: ['answer', 'merge', 'append'], plan: ['revise', 'execute', 'merge', 'append'], error: ['retry', 'resume', 'message', 'merge', 'append'],
  turn_end: ['message', 'merge', 'append'], interrupted: ['message', 'resume', 'merge', 'append'], resume_needed: ['resume', 'merge', 'append'], reopened: ['message', 'resume', 'merge', 'append'],
  verification_needs_user: ['message', 'merge', 'append'], development_done: ['message', 'merge', 'append'],
  verification_passed: ['message', 'merge', 'append'], verification_failed: ['message', 'merge', 'append'], verification_missing: ['message', 'merge', 'append'], review_missing: ['message', 'merge', 'append'],
  // What failed to start out of the queue: doing it again, or anything else the user does instead.
  queue_failed: ['execute', 'merge', 'append', 'retry', 'message', 'resume', 'revise'],
};
/** The reasons that keep a note (Issue.attention.note): why it needs a resume. */
const NOTED: AttentionReason[] = ['resume_needed'];

/**
 * Caller guards the current session and quiet lifecycle operations. No historical backfill.
 * reportId: the Reporter report that raised it (Issue.attention.reportId). It is written with the
 * reason, null when none is given: a reason that takes over from a report's points at no report.
 * Raised again for the same reason by another report (or by none), only that changes: the attention
 * keeps its since and its activity, and is not pushed again.
 */
export function raiseAttention(tx: Tx, issueId: string, reason: AttentionReason, options: { activityId?: string; note?: string; reportId?: string }, timestamp: string): WebEvent[] {
  const issue = runOf(tx, issueId);
  if (['draft', 'done', 'cancelled', 'waiting'].includes(issue.status)) return [];
  const previous = issue.attentionReason;
  const reportId = options.reportId ?? null;
  if (previous === reason) {
    if (issue.attentionReportId === reportId) return [];
    updateAttention(tx, issueId, { attentionReportId: reportId });
    return issueChanged(tx, issueId, timestamp, 'touched');
  }
  if (previous && PRIORITY[reason] <= PRIORITY[previous] && reasonStillApplies(tx, issueId, previous)) return [];
  const first = previous === null;
  updateAttention(tx, issueId, {
    attentionReason: reason, attentionReportId: reportId, attentionNote: NOTED.includes(reason) ? options.note ?? null : null,
    ...(first ? { attentionSince: timestamp, attentionActivityId: options.activityId ?? null, shelvedReason: null, shelvedAt: null } : {}),
  });
  const webEvents: WebEvent[] = issueChanged(tx, issueId, timestamp, 'touched');
  if (first && options.activityId) webEvents.push(...openInterval(tx, options.activityId, timestamp));
  return webEvents;
}

function reasonStillApplies(tx: Tx, issueId: string, reason: AttentionReason): boolean {
  if (['merge_ready', 'merge_incomplete', 'merge_verification_failed', 'merge_needs_user'].includes(reason)) return runOf(tx, issueId).status === 'pending_merge';
  if (reason === 'usage_limit') return runOf(tx, issueId).status === 'usage_limited';
  if (reason === 'error') return runOf(tx, issueId).status === 'error';
  if (reason === 'verification_passed' || reason === 'verification_needs_user') return runOf(tx, issueId).status === 'pending_acceptance';
  if (reason !== 'question' && reason !== 'plan') return true;
  const session = findSessionOfIssue(tx, issueId);
  return !!session && waitingForSessions(tx, [session]).get(session.id) === reason;
}

export function clearAttention(tx: Tx, issueId: string, cause: ClearCause, timestamp: string): WebEvent[] {
  const issue = runOf(tx, issueId);
  const clear = issue.attentionReason !== null && (cause.by !== 'user' || cause.actions.some(action => ACTIONS[issue.attentionReason!].includes(action)));
  const shelf = cause.by === 'shelved' && clear;
  const removeShelf = cause.by === 'ended' || cause.by === 'user';
  if (!clear && !(removeShelf && issue.shelvedReason !== null)) return [];
  updateAttention(tx, issueId, {
    ...(clear ? { attentionReason: null, attentionSince: null, attentionActivityId: null, attentionReportId: null, attentionNote: null } : {}),
    ...(shelf ? { shelvedReason: issue.attentionReason, shelvedAt: timestamp } : removeShelf ? { shelvedReason: null, shelvedAt: null } : {}),
  });
  const webEvents: WebEvent[] = issueChanged(tx, issueId, timestamp, 'touched');
  if (clear && issue.attentionActivityId) webEvents.push(...closeInterval(tx, issue.attentionActivityId, shelf ? 'shelved' : 'handled', timestamp));
  return webEvents;
}

/** A receipt handles the input's wait, not a newer stop or a replacement session's wait. */
export function clearAttentionAfterInput(tx: Tx, sessionId: string, actions: AttentionAction[], timestamp: string, boundary: { itemId?: number; seq?: number }): WebEvent[] {
  const session = requireSession(tx, sessionId);
  if (isSuperseded(tx, session)) return [];
  const items = itemTable(tx, sessionId);
  const stopped = tx.select({ id: items.id }).from(items).where(and(
    eq(items.sessionId, sessionId), inArray(items.kind, ['turn_end', 'session_ended', 'session_interrupted']),
    boundary.itemId !== undefined ? gt(items.id, boundary.itemId) : gt(items.seq, boundary.seq ?? factsOf(tx, session).lastSeq),
  )).limit(1).get();
  if (stopped) return [];
  return clearAttention(tx, session.issueId, { by: 'user', actions }, timestamp);
}
