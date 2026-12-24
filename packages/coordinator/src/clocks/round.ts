import { sql } from 'drizzle-orm';
import type { Ctx } from '../context.ts';
import type { Tx } from '../host.ts';
import { readActiveWorkers } from '../reads.ts';

/** What the clocks of one coordinator read in a round, shared by them. */
export interface RoundReads {
  /** The active Workers at the round's time; not to be changed by a clock. */
  workers(tx: Tx): ReturnType<typeof readActiveWorkers>;
}

/**
 * The stall, idle and quiet clocks all go by the same reading of the Workers. It holds until something is written:
 * a round is one synchronous run, so only the clocks can come in between, and total_changes() counts every row this
 * connection wrote, one rolled back too. No clock has to say that it wrote.
 */
export function roundReads(ctx: Ctx, coordinatorId: string, now: string): RoundReads {
  let held: { changes: number; workers: ReturnType<typeof readActiveWorkers> } | undefined;
  return {
    workers(tx) {
      const { changes } = tx.get<{ changes: number }>(sql`select total_changes() as changes`);
      if (held?.changes !== changes) held = { changes, workers: readActiveWorkers(ctx, tx, coordinatorId, now) };
      return held.workers;
    },
  };
}
