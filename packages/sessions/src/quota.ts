import type { UsageLimitView } from '@vibench/http';
import { and, eq, isNotNull } from 'drizzle-orm';
import { refreshBusy } from './busy.ts';
import { type Ctx, updateSession } from './context.ts';
import type { Tx } from './host.ts';
import type { RateLimitObservation } from './items.ts';
import { writeEvent } from './outbox.ts';
import { markRecovering, queueInput } from './recovery.ts';
import { asSessions, type SessionRow } from './schema.ts';
import type { PlanManualReason, UsageLimitPlan, UsageWait } from './types.ts';

// Usage limits (kb/plans/coordinator/sessions-recovery.md「额度」). planWait and its type came from the
// server's domain/sessions/usage-limit.ts as they were; the server's old sessions import them from here.

/** A usage limit's wait: when to continue, or why a person has to; rearms: continues in a row that hit again. */
export interface UsageLimitWait extends UsageLimitView {
  rearms: number;
}

/**
 * The wait after a hit. hit: the session's latest usage observation (the result that hits carries no
 * reset time). A previous wait that was continuing counts one more in a row; more than two, no reset
 * time, a reset beyond 24 hours, or blocked (the old sessions' Claude halt) are for a person. Otherwise
 * the continue is at a random moment 30 to 90 s after the reset, and at least a minute after now (5 on
 * the third in a row).
 */
export function planWait(
  previous: UsageLimitWait | null,
  hit: RateLimitObservation | null,
  now: string,
  random: () => number,
  blocked: boolean,
): UsageLimitWait {
  const rearms = previous?.phase === 'continuing' ? previous.rearms + 1 : 0;
  const rejected = hit?.status === 'rejected' ? hit : null;
  const resetsAt = rejected?.resetsAt ?? null;
  const delta = resetsAt ? Date.parse(resetsAt) - Date.parse(now) : NaN;
  const manualReason =
    rearms > 2
      ? 'rearm_cap'
      : !resetsAt || !Number.isFinite(delta)
        ? 'reset_unknown'
        : delta > 24 * 3600_000
          ? 'beyond_horizon'
          : blocked
            ? 'halted'
            : null;
  const continueAt = manualReason
    ? null
    : new Date(
        Math.max(
          Date.parse(resetsAt!) + (30 + random() * 60) * 1000,
          Date.parse(now) + (rearms === 2 ? 300_000 : 60_000),
        ),
      ).toISOString();
  return { phase: 'waiting', hitAt: now, resetsAt, window: rejected?.window ?? null, continueAt, manualReason, rearms };
}

/**
 * A turn that ended on the limit: the new plan from the one before and the latest observation, its
 * random number taken once. The package never passes blocked (a Claude halt is a gate, not a plan), so
 * the old sessions' halted and cancelled never come out of it.
 */
export function limitHit(ctx: Ctx, row: SessionRow, turn: number, now: string): { usage: UsageWait; limit: UsageLimitPlan } {
  const observed = row.rateLimit?.status === 'rejected' ? row.rateLimit : null;
  const plan = planWait(row.usage, observed, now, ctx.random, false);
  const manualReason = plan.manualReason as PlanManualReason | null;
  return {
    usage: { ...plan, manualReason, turn },
    limit: {
      resetsAt: plan.resetsAt,
      continueAt: plan.continueAt,
      manual: plan.continueAt === null,
      manualReason,
      rearms: plan.rearms,
    },
  };
}

/**
 * The empty turn claude may give while it waits (kb/docs/claude-code-behavior.md L2): no input, no
 * error, an empty reply. It is not a turn: no turn_ended, the wait as it was.
 */
export function emptyWhileWaiting(
  row: SessionRow,
  outcome: string,
  handled: string[] | undefined,
  reply: string | undefined,
): boolean {
  return row.usage?.phase === 'waiting' && outcome === 'completed' && !handled?.length && !reply;
}

/**
 * The current wait for the usage limit, made one that does not go on by itself (the server's makeManual): no event,
 * the usage column changes and the replica carries it. Nothing when there is no wait that would go on.
 */
export function manualUsage(row: SessionRow, reason: 'cancelled' | 'halted'): Partial<SessionRow> {
  const usage = row.usage;
  if (usage?.phase !== 'waiting' || usage.continueAt === null) return {};
  return { usage: { ...usage, continueAt: null, manualReason: reason } };
}

/**
 * tick: Claude is paused on the device, and a Claude session whose afterHalt is 'wait' waits for its usage limit:
 * that wait becomes manual (halted), as the server did when the pause came (claudeGuardChanged). A session whose
 * afterHalt is 'resume' only has its continue held by the pause (the gate).
 */
export function haltedWaits(ctx: Ctx, tx: Tx, now: string): string[] {
  const rows = tx
    .select()
    .from(asSessions)
    .where(and(isNotNull(asSessions.usage), eq(asSessions.agent, 'claude')))
    .all();
  const changed: string[] = [];
  for (const row of rows) {
    if (row.policy.afterHalt !== 'wait' || !ctx.host.claudeBlocked(row.deviceId)) continue;
    const patch = manualUsage(row, 'halted');
    if (!patch.usage) continue;
    updateSession(tx, row.id, patch, now);
    changed.push(row.id);
  }
  return changed;
}

/**
 * tick: the time of a planned continue has come, auto input on. In one transaction the continue is queued,
 * the plan turns continuing and resumed is written; a session whose process is gone is queued to come
 * back. It is the claim: an input sent at the same moment finds the plan continuing, and only one goes.
 */
export function continueDue(ctx: Ctx, tx: Tx, now: string): string[] {
  const rows = tx
    .select()
    .from(asSessions)
    .where(and(isNotNull(asSessions.usage), eq(asSessions.dead, false), eq(asSessions.stopRequested, false)))
    .all();
  const due: string[] = [];
  for (const row of rows) {
    const usage = row.usage!;
    if (usage.phase !== 'waiting' || usage.continueAt === null || usage.continueAt > now || !row.autoInput) continue;
    const words = row.autoInput.continue;
    const input = queueInput(tx, row.id, { text: words.text, origin: words.origin, uuid: ctx.host.newUuid() }, now);
    writeEvent(tx, row, 'resumed', `usage:${usage.turn}`, { at: now, wait: 'usage_limit' }, now);
    updateSession(
      tx,
      row.id,
      {
        usage: { ...usage, phase: 'continuing', input },
        ...(row.status === 'ended' ? markRecovering(row, now) : {}),
      },
      now,
    );
    refreshBusy(ctx, tx, row.id, now, 'input');
    due.push(row.id);
  }
  return due;
}
