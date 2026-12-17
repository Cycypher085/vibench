import { and, count, eq, gt, inArray } from 'drizzle-orm';
import { notCancelled } from '../entries.ts';
import type { Ctx } from '../context.ts';
import { coordinatorRow } from '../context.ts';
import { allTasks } from '../components/tasks.ts';
import { appendEntry, pendingForRouter } from '../control/thread.ts';
import type { Tx } from '../host.ts';
import { readWorkers } from '../reads.ts';
import { crdEntries, crdFlags, crdQuestions, crdReminders } from '../schema.ts';
import { clearQuiet, lastEntrySeq, setQuiet } from '../store.ts';
import type { QuietContent, RouterState } from '../types.ts';

// kb/plans/coordinator/clocks-and-recovery.md「时钟」「全局静默」(B4). While Tasks are not done the ball must
// be somewhere. ballOf says where from facts already read (the rule, tested on its own); ballSomewhere reads
// them (11b's「事情都停下来了」uses it too). The clock keeps three columns on the coordinator: how many times
// the Router was woken with nothing coming of it, when the next is due, and a watermark: the Thread's seq
// the quiet counts from (what the Router was woken with, or what was there when the spell began). An entry
// after it the Router is to act on or reply to is a stir, whenever in between the rounds it came and went.

/** Where the ball can be: the first six, someone has it; the other three, the Router has it or it is on its way. */
export type Ball =
  | 'working'
  | 'waiting_system'
  | 'waiting_user'
  | 'question'
  | 'flag'
  | 'reminder'
  | 'router'
  | 'pending'
  | 'reply';

export const HOLDERS: ReadonlySet<Ball> = new Set<Ball>([
  'working',
  'waiting_system',
  'waiting_user',
  'question',
  'flag',
  'reminder',
]);

export interface BallFacts {
  /** The active Workers: their state (null: none known) and whether a reply of theirs is on its way. */
  workers: { state: string | null; replyInFlight: boolean }[];
  openQuestions: number;
  blockingFlag: boolean;
  /** Reminders neither due yet nor cancelled. */
  pendingReminders: number;
  routerState: RouterState;
  /** What pendingForRouter says: an entry to wake the Router, or words held for their attachments. */
  pending: { wakes: boolean; blockedBy: number | null };
}

/** Where the ball is, by the table of「全局静默」; empty: nowhere. */
export function ballOf(f: BallFacts): Ball[] {
  const balls: Ball[] = [];
  for (const state of ['working', 'waiting_system', 'waiting_user'] as const)
    if (f.workers.some((w) => w.state === state)) balls.push(state);
  if (f.openQuestions > 0) balls.push('question');
  if (f.blockingFlag) balls.push('flag');
  if (f.pendingReminders > 0) balls.push('reminder');
  // Processing, waiting or stopped: in the Router's hands, or the system's or the user's.
  if (f.routerState !== 'idle') balls.push('router');
  // Dropped words are left out by pendingForRouter: they never go, and would hold the quiet for ever.
  if (f.pending.wakes || f.pending.blockedBy !== null) balls.push('pending');
  // A turn ended on the device whose event has not come yet (a dead session's never may: replyInFlight is false).
  if (f.workers.some((w) => w.replyInFlight)) balls.push('reply');
  return balls;
}

/** Where the ball is in the coordinator now; now: the time the Workers are read at (the host's when not given). */
export function ballSomewhere(ctx: Ctx, tx: Tx, coordinatorId: string, now?: string): Ball[] {
  // A blocking Flag suppresses quiet wakes only. It does not change settled replies.
  const workers = readWorkers(ctx, tx, coordinatorId, false, now);
  return ballOf({ ...ballFacts(ctx, tx, coordinatorId, workers), blockingFlag: false });
}

type Workers = ReturnType<typeof readWorkers>;

function ballFacts(ctx: Ctx, tx: Tx, coordinatorId: string, workers: Workers): Omit<BallFacts, 'blockingFlag'> {
  const questions = tx
    .select({ n: count() })
    .from(crdQuestions)
    .where(and(eq(crdQuestions.coordinatorId, coordinatorId), eq(crdQuestions.status, 'open')))
    .get()!.n;
  const reminders = tx
    .select({ n: count() })
    .from(crdReminders)
    .where(and(eq(crdReminders.coordinatorId, coordinatorId), eq(crdReminders.status, 'pending')))
    .get()!.n;
  const { wakes, blockedBy } = pendingForRouter(ctx, tx, coordinatorId);
  return {
    workers: workers.map((w) => ({ state: w.state?.state ?? null, replyInFlight: w.replyInFlight })),
    openQuestions: questions,
    pendingReminders: reminders,
    routerState: coordinatorRow(tx, coordinatorId)!.routerState,
    pending: { wakes, blockedBy },
  };
}

/** Whether an entry after the watermark is one for the Router to act on or reply to (words cancelled are not). */
function stirredAfter(tx: Tx, coordinatorId: string, watermark: number): boolean {
  return (
    tx
      .select({ seq: crdEntries.seq })
      .from(crdEntries)
      .where(
        and(
          eq(crdEntries.coordinatorId, coordinatorId),
          gt(crdEntries.seq, watermark),
          inArray(crdEntries.expects, ['act', 'reply']),
          notCancelled(),
        ),
      )
      .limit(1)
      .get() !== undefined
  );
}

const NOT_DONE = new Set(['todo', 'doing', 'submitted']);

export function hasUnfinishedTasks(tx: Tx, coordinatorId: string): boolean {
  return allTasks(tx, coordinatorId).some(task => NOT_DONE.has(task.status));
}

export function quietClock(ctx: Ctx, tx: Tx, coordinatorId: string, now: string): void {
  const row = coordinatorRow(tx, coordinatorId)!;
  let { quietCount, quietNextAt, quietEntry } = row;
  const settled = quietCount === 0 && quietNextAt === null && quietEntry === null;
  const tasks = allTasks(tx, coordinatorId).filter((task) => NOT_DONE.has(task.status));
  if (!tasks.length) {
    if (!settled) clearQuiet(tx, coordinatorId);
    return;
  }
  const workers = readWorkers(ctx, tx, coordinatorId, false, now);
  const blockingFlag =
    tx
      .select({ n: crdFlags.n })
      .from(crdFlags)
      .where(and(eq(crdFlags.coordinatorId, coordinatorId), eq(crdFlags.status, 'open'), eq(crdFlags.blocking, true)))
      .limit(1)
      .get() !== undefined;
  const balls = ballOf({ ...ballFacts(ctx, tx, coordinatorId, workers), blockingFlag });
  // 1. Someone has the ball.
  if (balls.some((ball) => HOLDERS.has(ball))) {
    if (!settled) clearQuiet(tx, coordinatorId);
    return;
  }
  // 2. Something stirred after the watermark: from the start, and on.
  if (quietEntry !== null && stirredAfter(tx, coordinatorId, quietEntry)) {
    clearQuiet(tx, coordinatorId);
    [quietCount, quietNextAt, quietEntry] = [0, null, null];
  }
  // 3. The Router has it, or it is on its way: not now, the count and the watermark kept.
  if (balls.length) {
    if (quietNextAt !== null) setQuiet(tx, coordinatorId, { quietNextAt: null });
    return;
  }
  // 4. Nowhere.
  if (quietNextAt === null) {
    const span = Math.min(ctx.limits.quietMs * 2 ** quietCount, ctx.limits.backoffCapMs);
    setQuiet(tx, coordinatorId, {
      quietNextAt: new Date(Date.parse(now) + span).toISOString(),
      ...(quietEntry === null ? { quietEntry: lastEntrySeq(tx, coordinatorId) } : {}),
    });
    return;
  }
  if (Date.parse(now) < Date.parse(quietNextAt)) return;
  const content: QuietContent = {
    event: 'quiet',
    count: quietCount + 1,
    tasks: tasks.map((task) => ({ id: 'T' + task.n, status: task.status })),
    workers: workers.map((w) => ({ name: w.name, state: w.state?.state ?? 'unknown' })),
  };
  const seq = appendEntry(ctx, tx, coordinatorId, {
    at: now,
    kind: 'system.event',
    from: 'system',
    to: null,
    expects: 'act',
    links: content.tasks.map((task) => task.id),
    content: { ...content },
    byBatch: null,
    byAttempt: null,
    sessionId: null,
    turn: null,
    source: null,
  });
  setQuiet(tx, coordinatorId, { quietCount: quietCount + 1, quietEntry: seq, quietNextAt: null });
}
