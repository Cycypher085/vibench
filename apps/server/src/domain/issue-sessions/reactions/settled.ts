import { replyActivityId } from '../activities.ts';
import { asReplicaOutbox, type SettledEvent, type TurnEndedEvent } from '@vibench/sessions';
import { and, desc, eq, lt } from 'drizzle-orm';
import { sessionReports } from '../../../db/schema.ts';
import { afterIdleTurn } from '../reporter.ts';
import { worktreesOf } from '../../queries.ts';
import { factsOf } from '../facts.ts';
import { type Reaction, issueNow, replyBefore, waitingOf } from './context.ts';
import { endOf } from './turn-ended.ts';

/**
 * settled: the session stayed quiet (the old module's scheduleIdleCheck and the idle half of activity-events.ts).
 * Its code may have changed: a worktree issue's worktree is looked at (any of its sessions), the master's task
 * branch otherwise (the main session's). The main session of an issue that goes on, with no attention, after a
 * completed turn: afterIdleTurn, the report begins or the issue waits with the turn's end. A merge session's report
 * that waited for it to be idle is settled. Not after a compaction's turn (问题 2「压缩」): that is no turn to
 * report, nor any code changed.
 */
export function settled(r: Reaction, event: SettledEvent): void {
  const turn = lastTurn(r, event.id);
  if (turn?.compact) return;
  const facts = factsOf(r.tx, r.session);
  if (
    r.quiet ||
    facts.status !== 'running' ||
    facts.turnActive ||
    facts.compaction !== null ||
    facts.backgroundTasks > 0 ||
    facts.usageLimit?.phase === 'waiting'
  )
    return;
  if (worktreesOf(r.tx, [r.session.issueId]).has(r.session.issueId)) r.after.observe = true;
  if (!r.current) return;
  if (r.session.source === 'merge') r.after.settleMerge = pendingMergeReport(r);
  if (turn?.outcome !== 'completed' || issueNow(r).attentionReason !== null) return;
  const idle = afterIdleTurn(r.tx, r.session, waitingOf(r), replyOf(r, turn.turn), r.timestamp);
  r.webEvents.push(...idle.webEvents);
  if (idle.reportDue) r.after.report = true;
}

/**
 * The agent_reply activity of the turn: the one of its reply (turn-ended.ts records it so). None when the turn had no
 * reply of its own, as the old module (审阅组 5 S3).
 */
function replyOf(r: Reaction, turn: number): string | undefined {
  const end = endOf(r, turn);
  const reply = end && replyBefore(r, end.id);
  if (reply?.data.kind !== 'assistant_text') return undefined;
  return replyActivityId(r.tx, r.session.id, reply.id);
}

/** The last turn_ended of the session before this event; none before its first turn. */
function lastTurn(r: Reaction, before: number): Pick<TurnEndedEvent, 'outcome' | 'compact' | 'turn'> | undefined {
  const row = r.tx
    .select({ payload: asReplicaOutbox.payload })
    .from(asReplicaOutbox)
    .where(
      and(
        eq(asReplicaOutbox.sessionId, r.session.id),
        eq(asReplicaOutbox.kind, 'turn_ended'),
        lt(asReplicaOutbox.id, before),
      ),
    )
    .orderBy(desc(asReplicaOutbox.id))
    .limit(1)
    .get();
  return row?.payload as Pick<TurnEndedEvent, 'outcome' | 'compact' | 'turn'> | undefined;
}

/** The merge session's latest applied report whose merge waits to be settled (service.ts mergeToSettle checks it). */
function pendingMergeReport(r: Reaction): string | undefined {
  const report = r.tx
    .select()
    .from(sessionReports)
    .where(and(eq(sessionReports.sessionId, r.session.id), eq(sessionReports.status, 'applied')))
    .orderBy(desc(sessionReports.id))
    .limit(1)
    .get();
  return report?.outcome?.merge === 'pending' || report?.outcome?.merge === 'done' ? report.id : undefined;
}
