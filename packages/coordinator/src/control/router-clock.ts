import { and, desc, eq } from 'drizzle-orm';
import { type Ctx, coordinatorRow } from '../context.ts';
import type { Tx } from '../host.ts';
import { crdBatchAttempts } from '../schema.ts';
import { autoRetry, failAttempt, giveUp, processingBatch, retriesUsed, retry } from './delivery.ts';
import { openAttempt } from './router.ts';

// The Router's clock (kb/plans/coordinator/clocks-and-recovery.md 10a「Router 的故障」「Router 的额度」):
// tick calls it for each open coordinator whose Router is not idle, each in a transaction of its own. It
// reads the data, moves the Router at most once and leaves a record; nothing it does is caught up later
// in a row (a long stop gives one move, at the first tick after it).

const at = (iso: string) => Date.parse(iso);

export function routerClock(ctx: Ctx, tx: Tx, coordinatorId: string, now: string): void {
  const coordinator = coordinatorRow(tx, coordinatorId);
  if (!coordinator || coordinator.status !== 'open') return;
  const reason = coordinator.routerReason;
  switch (coordinator.routerState) {
    case 'processing': {
      // A turn over its time: failed as not finished, then retried at once if a retry is left.
      const attempt = openAttempt(tx, coordinatorId);
      if (!attempt || !ctx.router.overdue(tx, attempt, now)) return;
      failAttempt(ctx, tx, attempt, { reason: 'turn_timeout', sawTurnEnd: false });
      const stopped = coordinatorRow(tx, coordinatorId)!;
      if (!stopped.routerReason?.final) autoRetry(ctx, tx, stopped);
      return;
    }
    case 'stopped': {
      // An end is reopen's; a final one a person's.
      if (!reason || reason.code === 'end' || reason.final) return;
      // Not known whether it arrived: its reply may still come within the grace, and is known to be coming
      // once a turn that ended listed its input (the event not handled yet), grace or not.
      if (reason.code === 'uncertain') {
        if (at(now) - at(coordinator.routerStateSince) < ctx.limits.uncertainGraceMs) return;
        const open = openAttempt(tx, coordinatorId);
        if (open && ctx.router.replyOnItsWay(tx, open)) return;
      }
      if (!processingBatch(tx, coordinatorId)) return;
      if (retriesUsed(tx, coordinatorId))
        giveUp(ctx, tx, coordinator, openAttempt(tx, coordinatorId) ?? lastAttempt(tx, coordinatorId) ?? null);
      else autoRetry(ctx, tx, coordinator);
      return;
    }
    case 'waiting': {
      // The usage limit's time: the batch goes on by the table, not counted as a retry. A plan for a
      // person, and the device's waits, are not this clock's.
      if (reason?.code !== 'usage_limit' || reason.manual || !reason.until || at(reason.until) > at(now)) return;
      if (openAttempt(tx, coordinatorId)) return;
      const last = lastAttempt(tx, coordinatorId);
      if (last?.outcome !== 'failed' || last.reason !== 'usage_limit') return;
      retry(ctx, tx, coordinator);
      return;
    }
  }
}

/** The last attempt of the batch being processed. */
function lastAttempt(tx: Tx, coordinatorId: string) {
  const batch = processingBatch(tx, coordinatorId);
  if (!batch) return undefined;
  return tx
    .select()
    .from(crdBatchAttempts)
    .where(and(eq(crdBatchAttempts.coordinatorId, coordinatorId), eq(crdBatchAttempts.batch, batch.n)))
    .orderBy(desc(crdBatchAttempts.n))
    .get();
}
