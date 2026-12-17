import type { Ctx, Limits } from '../context.ts';
import type { Tx } from '../host.ts';
import { readWorkers } from '../reads.ts';
import { setWorkerStall } from '../store.ts';
import type { StallLine, WorkerStalledContent } from '../types.ts';
import { hideWorkerText, workerStall } from '../workers/stall.ts';
import { appendEntry } from '../control/thread.ts';
import { tasksOnHand } from './on-hand.ts';

// kb/plans/coordinator/clocks-and-recovery.md「时钟」「停滞」(B3). For each active Worker, its stall now
// (workers/stall.ts, the reading the full view shows): unseen, nothing changes, the span goes on once it is
// seen again; none, the count is cleared; a new spell, worker_stalled and a count of one; the same spell
// past its next time, told again. The next time doubles from the line's threshold, up to backoffCapMs.

/** When a stall told for the count-th time is due again: the line's threshold times two to the count, capped. */
export function stallNextAt(
  line: StallLine,
  count: number,
  limits: Pick<Limits, 'stallSilentMs' | 'stallTurnMs' | 'backoffCapMs'>,
  now: string,
): string {
  const threshold = line === 'turn' ? limits.stallTurnMs : limits.stallSilentMs;
  return new Date(Date.parse(now) + Math.min(threshold * 2 ** count, limits.backoffCapMs)).toISOString();
}

export function stallClock(ctx: Ctx, tx: Tx, coordinatorId: string, now: string): void {
  for (const worker of readWorkers(ctx, tx, coordinatorId, false, now)) {
    const reading = workerStall(ctx, tx, worker, worker.state, now);
    for (const line of ['silent', 'turn'] as const) {
      const stall = line === 'turn' ? reading?.duration : reading?.stall;
      if (stall?.kind === 'unseen') continue;
      const [key, previous, next] =
        line === 'turn'
          ? [worker.longTurnKey, worker.longTurnCount, worker.longTurnNextAt]
          : [worker.stallKey, worker.stallCount, worker.stallNextAt];
      if (!reading || !stall || stall.kind === 'none') {
        if (key !== null || next !== null || previous !== 0) {
          setWorkerStall(tx, coordinatorId, worker.name, line, null);
          ctx.changed(coordinatorId);
        }
        continue;
      }
      const again = stall.key === key;
      if (again && (next === null || Date.parse(now) < Date.parse(next))) continue;
      const count = again ? previous + 1 : 1;
      setWorkerStall(tx, coordinatorId, worker.name, line, {
        key: stall.key,
        count,
        nextAt: stallNextAt(line, count, ctx.limits, now),
      });
      const tasks = tasksOnHand(tx, coordinatorId, worker.name);
      const activity = reading.activity;
      const content: WorkerStalledContent = {
        event: 'worker_stalled',
        worker: worker.name,
        session: reading.session,
        line: stall.line,
        count,
        since: stall.since,
        lastOutputAt: reading.lastOutputAt,
        activity: activity && hideWorkerText(tx, worker) ? null : activity,
        usedTokens: reading.usedTokens,
        tasks,
        backgroundOnly: reading.backgroundOnly,
        ...reading.background,
      };
      appendEntry(ctx, tx, coordinatorId, {
        at: now,
        kind: 'system.event',
        from: 'system',
        to: null,
        expects: 'act',
        links: [worker.name, ...tasks],
        content: { ...content },
        byBatch: null,
        byAttempt: null,
        sessionId: null,
        turn: null,
        source: null,
      });
    }
  }
}
