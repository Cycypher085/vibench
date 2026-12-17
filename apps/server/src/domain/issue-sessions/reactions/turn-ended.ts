import { asReplicaItems, type TurnEndedEvent } from '@vibench/sessions';
import { and, desc, eq, gte, isNull, ne, notInArray, or } from 'drizzle-orm';
import { latestActivity } from '../activities.ts';
import { clearAttention } from '../attention.ts';
import { itemRow, itemTable } from '../items.ts';
import { factsOf } from '../facts.ts';
import type { SessionItemRow } from '../../views.ts';
import { type Reaction, failed, issueNow, raise, record, replyBefore, setStatus, waitingOf } from './context.ts';

/**
 * turn_ended (ingest.ts issueChanges, activity-events.ts on turn_end). usage_limit: its activity, the main session
 * makes the issue usage_limited and raises it. error: the issue's error. completed: the reply's activity (what
 * comes after is settled's). interrupted: the issue waits with the interruption, unless an input came after it.
 * A compaction's turn (问题 2「压缩」) that completed or was interrupted records nothing; one that ran out of usage
 * or failed is a turn like any. A turn whose background tasks still run: the agent is at work, attention clears.
 */
export function turnEnded(r: Reaction, event: TurnEndedEvent): void {
  const end = endOf(r, event.turn);
  if (event.compact && (event.outcome === 'completed' || event.outcome === 'interrupted')) return;
  const data = end?.data.kind === 'turn_end' ? end.data : undefined;
  if (event.outcome === 'usage_limit') {
    const text = event.error ?? data?.errorText ?? 'Claude 额度用完';
    setStatus(r, 'usage_limited', text);
    const wait = factsOf(r.tx, r.session).usageLimit;
    const id = record(
      r,
      'usage_limit',
      {
        text: event.error ?? data?.errorText ?? '',
        resetsAt: data?.limit?.resetsAt ?? event.limit?.resetsAt ?? null,
        window: data?.limit?.window ?? null,
        continueAt: wait?.continueAt ?? event.limit?.continueAt ?? null,
        manualReason: wait?.manualReason ?? event.limit?.manualReason ?? null,
      },
      end?.id,
    );
    raise(r, 'usage_limit', id);
  } else if (event.outcome === 'error') {
    const subtype = data?.subtype ?? 'error';
    const status = event.error ?? data?.errorText ?? `claude 的回合以错误结束（${subtype}）`;
    // The activity's text as activity-events.ts wrote it: the issue's text once it is set.
    const before = issueNow(r).errorText;
    failedTurn(r, status, event.error ?? data?.errorText ?? before ?? `Agent 的回合以错误结束（${subtype}）`, end?.id);
  } else if (event.outcome === 'completed') {
    if (end) {
      const reply = replyBefore(r, end.id);
      if (reply?.data.kind === 'assistant_text')
        record(r, 'agent_reply', { excerpt: reply.data.text.slice(0, 300), length: reply.data.text.length }, reply.id);
    }
  } else if (!inputAfter(r, event)) {
    raise(r, 'interrupted', latestActivity(r.tx, r.session.id, 'interrupt')?.id);
  }
  // Only a completed turn: what the others raised above stays (审阅组 5 B6; activity-events.ts left a usage wait alone).
  if (
    event.outcome === 'completed' &&
    event.backgroundTasks > 0 &&
    r.current &&
    !r.quiet &&
    factsOf(r.tx, r.session).usageLimit?.phase !== 'waiting' &&
    waitingOf(r) === null
  )
    r.webEvents.push(...clearAttention(r.tx, r.session.issueId, { by: 'agent' }, r.timestamp));
}

/** The issue's error by a turn: its status text, then the activity with its own text (ingest.ts, activity-events.ts). */
function failedTurn(r: Reaction, statusText: string, activityText: string, endId: number | undefined): void {
  if (statusText === activityText) return failed(r, statusText, endId);
  setStatus(r, 'error', statusText);
  raise(r, 'error', record(r, 'error', { text: activityText }, endId));
}

/** The turn's turn_end item. */
export function endOf(r: Reaction, turn: number): SessionItemRow | undefined {
  const table = itemTable(r.tx, r.session.id);
  const row = r.tx
    .select()
    .from(asReplicaItems)
    .where(
      and(
        eq(asReplicaItems.sessionId, r.session.id),
        eq(asReplicaItems.kind, 'turn_end'),
        eq(asReplicaItems.turn, turn),
      ),
    )
    .orderBy(desc(asReplicaItems.id))
    .limit(1)
    .get();
  return row && itemRow(table, row as unknown as SessionItemRow);
}

/**
 * An input sent after the interrupted turn: the interruption is taken care of (the old module's
 * settleInterruptBeforeInput), the issue does not wait with it. Such an input is one the turn did not handle, not
 * of an earlier turn, and not failed.
 */
function inputAfter(r: Reaction, event: TurnEndedEvent): boolean {
  if (r.inputWaiting()) return true;
  return !!r.tx
    .select({ id: asReplicaItems.id })
    .from(asReplicaItems)
    .where(
      and(
        eq(asReplicaItems.sessionId, r.session.id),
        eq(asReplicaItems.kind, 'user_message'),
        or(isNull(asReplicaItems.turn), gte(asReplicaItems.turn, event.turn)),
        or(isNull(asReplicaItems.delivery), ne(asReplicaItems.delivery, 'failed')),
        or(isNull(asReplicaItems.inputUuid), notInArray(asReplicaItems.inputUuid, event.inputs)),
      ),
    )
    .limit(1)
    .get();
}
