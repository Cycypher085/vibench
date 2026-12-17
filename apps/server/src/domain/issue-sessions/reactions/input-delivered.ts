import type { MessageOrigin } from '@vibench/http';
import {
  asReplicaItems,
  type InputDeliveredEvent,
  type InputFailedEvent,
  type InputUnknownEvent,
} from '@vibench/sessions';
import { and, eq, gt, inArray } from 'drizzle-orm';
import { type AttentionAction } from '../../../db/schema.ts';
import { unboundMessage, pointAt } from '../activities.ts';
import { clearAttention, clearAttentionAfterInput } from '../attention.ts';
import { markIssueRunning } from '../writes.ts';
import { type Reaction, issueNow, waitingOf } from './context.ts';

/**
 * input_delivered: the input reached the agent (deliverSend's transaction on success). The issue's error is over
 * unless the turn already ended in one; the attention its input answers clears, unless the session stopped or ended
 * after the input. For the main session of an issue that goes on.
 */
export function inputDelivered(r: Reaction, event: InputDeliveredEvent): void {
  bindMessageActivity(r, event.input);
  if (!r.current || r.quiet) return;
  const item = r.tx
    .select({ id: asReplicaItems.id, origin: asReplicaItems.origin })
    .from(asReplicaItems)
    .where(and(eq(asReplicaItems.sessionId, r.session.id), eq(asReplicaItems.inputUuid, event.input)))
    .get();
  if (!item) return;
  const actions = actionsOf(item.origin as MessageOrigin | null);
  clearIssueError(r, item.id, actions.length > 0);
  if (actions.length)
    r.webEvents.push(...clearAttentionAfterInput(r.tx, r.session.id, actions, r.timestamp, { itemId: item.id }));
  clearStaleWait(r);
}

/** input_failed, input_unknown: only the message's activity finds its item (bindMessageActivity). */
export function inputSettled(r: Reaction, event: InputFailedEvent | InputUnknownEvent): void {
  bindMessageActivity(r, event.input);
}

/**
 * The user's message whose send outlived the command time limit (commands.ts sendMessage returned it pending): its
 * activity points at its item once the device made it, so its delivery reads from it and is pushed (审阅组 7 S4).
 * Which activity: the session's oldest user_message one pointing nowhere with the item's words, as recorded.
 */
function bindMessageActivity(r: Reaction, inputId: string): void {
  const item = r.tx
    .select({ id: asReplicaItems.id, data: asReplicaItems.data })
    .from(asReplicaItems)
    .where(and(eq(asReplicaItems.sessionId, r.session.id), eq(asReplicaItems.inputUuid, inputId)))
    .get();
  if (item?.data.kind !== 'user_message') return;
  const { text } = item.data;
  const activity = unboundMessage(r.tx, r.session.id, item.id, text);
  if (!activity) return;
  r.webEvents.push(...pointAt(r.tx, activity.id, item.id, r.timestamp));
}

/**
 * A plan or question the issue waits with that its session waits for no more: one not held by a process (the
 * Reporter's, Codex's, a detached one) that the session went on from (waiting.ts continuedPlans). The old module's
 * turn start cleared it (activity-events.ts); the device writes no turn start (审阅组 5 B6).
 */
export function clearStaleWait(r: Reaction): void {
  const reason = issueNow(r).attentionReason;
  if ((reason === 'plan' || reason === 'question') && waitingOf(r) !== reason)
    r.webEvents.push(...clearAttention(r.tx, r.session.issueId, { by: 'agent' }, r.timestamp));
}

/**
 * The issue runs again (writes.ts clearIssueError with the input sent): from an error, the usage limit, waiting for
 * pending_acceptance or pending_merge, or the queue. Not when a turn after the input already failed or ran out of usage, or
 * the session failed; pending_acceptance or pending_merge, not when any turn or end came after it. Those three only by
 * the user's own input (answers): the words the server or the device wrote by themselves leave a queued issue queued
 * (started.ts resumedWhileQueued; 审阅组 5 B5).
 */
function clearIssueError(r: Reaction, itemId: number, answers: boolean): void {
  const { status } = issueNow(r);
  const after = answers ? ['pending_acceptance', 'pending_merge', 'waiting'] : [];
  if (!['error', 'usage_limited', ...after].includes(status)) return;
  const terminals = r.tx
    .select({ data: asReplicaItems.data })
    .from(asReplicaItems)
    .where(
      and(
        eq(asReplicaItems.sessionId, r.session.id),
        gt(asReplicaItems.id, itemId),
        inArray(asReplicaItems.kind, ['turn_end', 'session_ended']),
      ),
    )
    .all();
  if (['pending_acceptance', 'pending_merge'].includes(status) && terminals.length) return;
  if (
    terminals.some(
      ({ data }) =>
        (data.kind === 'turn_end' && (data.outcome === 'error' || data.outcome === 'usage_limit')) ||
        (data.kind === 'session_ended' && data.reason === 'failed'),
    )
  )
    return;
  r.webEvents.push(...markIssueRunning(r.tx, r.session.issueId, r.timestamp, { source: r.session.source }));
}

/**
 * The actions an input stands for, by its origin (launch.ts inputAction): the user's own words are a message;
 * the words the server or the device wrote by themselves (an automatic resume, the background tasks' stop) answer
 * nothing.
 */
function actionsOf(origin: MessageOrigin | null): AttentionAction[] {
  switch (origin) {
    case 'usage_limit_auto':
    case 'usage_limit_manual':
      return ['continue'];
    case 'question_answer':
      return ['answer'];
    case 'plan_review':
      return ['revise'];
    case 'execute':
      return ['execute'];
    case 'merge':
    case 'rebase':
      return ['merge'];
    case 'auto_resume':
    case 'background_timeout':
    case 'coordinator_batch':
      return [];
    default:
      return ['message'];
  }
}
