import { eq } from 'drizzle-orm';
import type { Ctx } from '../context.ts';
import type { Tx } from '../host.ts';
import { crdCoordinators } from '../schema.ts';
import { idleClock } from './idle.ts';
import { questionClock } from './questions.ts';
import { quietClock } from './quiet.ts';
import { reminderClock } from './reminders.ts';
import { stallClock } from './stall.ts';

// The clocks of 10b (kb/plans/coordinator/clocks-and-recovery.md「时钟」): reminders, stalls, idle Workers,
// Questions waiting, nothing moving. tick (control/kick.ts) runs a round after the Router's clock; a round
// runs at most every clockEveryMs, whatever tick's pace: when the last one ran is this instance's own, in
// memory (ctx.clocksRanAt), and losing it only runs a round early, each clock keeping its next time in the
// data (K12). A round runs each open coordinator's clocks in order, each in a transaction of its own: one
// that throws is logged and costs only itself that round. The quiet runs last, so what the others just
// wrote counts as something moving. The clocks never reach a session themselves (test/boundaries.test.ts):
// what they know of one comes from reads.ts (readWorkers) and the work layer.

export type ClockName = 'reminders' | 'stall' | 'idle' | 'questions' | 'quiet';

export interface Clock {
  name: ClockName;
  /** One coordinator's turn of the clock, in the round's transaction for it; now: the round's time (ISO). */
  run(ctx: Ctx, tx: Tx, coordinatorId: string, now: string): void;
}

export const CLOCKS: readonly Clock[] = [
  { name: 'reminders', run: reminderClock },
  { name: 'stall', run: stallClock },
  { name: 'idle', run: idleClock },
  { name: 'questions', run: questionClock },
  { name: 'quiet', run: quietClock },
];

/**
 * A round of the clocks at now, unless the last one was less than clockEveryMs before it (0: every time). A
 * now earlier than the last round (the clock set back) runs one and counts from there.
 */
export function runClocks(ctx: Ctx, now: string): void {
  if (ctx.closed) return;
  const at = Date.parse(now);
  const last = ctx.clocksRanAt;
  if (last !== null && at >= last && at - last < ctx.limits.clockEveryMs) return;
  ctx.clocksRanAt = at;
  const open = ctx.db
    .select({ id: crdCoordinators.id })
    .from(crdCoordinators)
    .where(eq(crdCoordinators.status, 'open'))
    .all();
  for (const { id } of open)
    for (const clock of ctx.clocks) {
      if (ctx.closed) return;
      try {
        ctx.db.transaction((tx) => clock.run(ctx, tx, id, now));
      } catch (error) {
        ctx.log.error('a clock of a coordinator failed', {
          coordinatorId: id,
          clock: clock.name,
          error: String(error),
        });
      }
    }
}
