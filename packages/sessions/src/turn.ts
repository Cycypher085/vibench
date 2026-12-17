import { and, eq } from 'drizzle-orm';
import { answered, type Ctx, type GitJob, iso, sessionRow, updateSession } from './context.ts';
import type { Tx } from './host.ts';
import { moveEvent, waitingDue } from './outbox.ts';
import { asItems, asOutbox, type OutboxRow } from './schema.ts';
import type { GitFacts } from './types.ts';

// After a turn's end (kb/plans/coordinator/sessions-package.md「提交之后查 git」): its turn_ended waits
// for the git of the session's directory, at most gitWaitMs from when it was stored. The queries of a
// session go one at a time, off the command lane. A result for an event that no longer waits, or whose
// time is up, is dropped and leaves the baseline alone. A turn's HEAD is compared with the baseline the
// queries before it left; it becomes the next baseline unless a later turn's end, resent, left the
// baseline unknown meanwhile.

export function queueGit(ctx: Ctx, sessionId: string, job: GitJob): void {
  let entry = ctx.gitJobs.get(sessionId);
  if (!entry) {
    entry = { running: false, queue: [] };
    ctx.gitJobs.set(sessionId, entry);
  }
  entry.queue.push(job);
  // git's answer is written when it comes: a failure of it is the host's (SessionsHost.onFailure).
  if (!entry.running) answered(ctx, drain(ctx, sessionId, entry));
}

async function drain(ctx: Ctx, sessionId: string, entry: { running: boolean; queue: GitJob[] }): Promise<void> {
  entry.running = true;
  try {
    for (let job = entry.queue.shift(); job && !ctx.closed; job = entry.queue.shift()) await run(ctx, sessionId, job);
  } finally {
    entry.running = false;
    if (ctx.gitJobs.get(sessionId) === entry && entry.queue.length === 0) ctx.gitJobs.delete(sessionId);
  }
}

async function run(ctx: Ctx, sessionId: string, job: GitJob): Promise<void> {
  const db = ctx.host.db;
  const row = sessionRow(db, sessionId);
  if (!row) return;
  if (job.kind === 'turn') {
    const event = db.select().from(asOutbox).where(eq(asOutbox.id, job.outboxId)).get();
    // Released already, or its time is up (it waited behind the one before): not asked at all.
    if (event?.state !== 'waiting' || overdue(event, iso(ctx.host.now()))) return;
  }
  const base = row.gitBase;
  const result = await ctx.host.runner.gitStatus(row.deviceId, row.cwd);
  if (ctx.closed) return;
  const at = iso(ctx.host.now());
  // A later end or start, resent, left the baseline unknown: this HEAD is no baseline for what follows it.
  const moves = job.turn >= (ctx.gitBaseFrom.get(sessionId) ?? 0);
  db.transaction((tx) => {
    const current = sessionRow(tx, sessionId)!;
    if (job.kind === 'base') {
      if (moves && current.runSeq === job.runSeq && current.status === 'running')
        updateSession(tx, sessionId, { gitBase: result.ok ? { head: result.value.head } : null }, at);
      return;
    }
    const event = tx.select().from(asOutbox).where(eq(asOutbox.id, job.outboxId)).get();
    if (event?.state !== 'waiting') return;
    // Its time is up and the tick has not come yet: as the tick would have it.
    if (!result.ok || overdue(event, at)) return release(tx, event, at);
    const { currentBranch, head, dirty } = result.value;
    const git: GitFacts = { branch: currentBranch, head, dirty, headChanged: base ? base.head !== head : null };
    moveEvent(tx, event.id, ['waiting'], 'ready', { ...event.payload, git });
    if (moves) updateSession(tx, sessionId, { gitBase: { head } }, at);
  });
  ctx.afterWrite(sessionId);
}

const overdue = (event: OutboxRow, now: string) => event.holdUntil !== null && event.holdUntil <= now;

/** Let go without git: the next turn cannot tell whether HEAD moved. */
function release(tx: Tx, event: OutboxRow, at: string): void {
  if (!moveEvent(tx, event.id, ['waiting'], 'ready', { ...event.payload, git: null })) return;
  updateSession(tx, event.sessionId, { gitBase: null }, at);
}

/**
 * Waiting events whose time is up go out: a turn_ended without git; an input_unknown as it is when
 * the input is still unknown, void when a native message has proved it delivered meanwhile. An
 * input_unknown of a session its connected device is still resending waits for the resend however
 * long it takes (replayProgress lets it go): replayGraceMs is for a device that does not come back.
 */
export function releaseDue(ctx: Ctx, tx: Tx, now: string): string[] {
  const due = waitingDue(tx, now).filter((event) => event.kind !== 'input_unknown' || !resending(ctx, tx, event));
  for (const event of due) releaseWaiting(tx, event, now);
  return due.map((event) => event.sessionId);
}

function resending(ctx: Ctx, tx: Tx, event: OutboxRow): boolean {
  if (!ctx.replays.has(event.sessionId)) return false;
  const row = sessionRow(tx, event.sessionId);
  return row !== undefined && ctx.host.runner.online(row.deviceId);
}

export function releaseWaiting(tx: Tx, event: OutboxRow, now: string): void {
  if (event.kind === 'turn_ended') return release(tx, event, now);
  if (event.kind === 'input_unknown') {
    const input = (event.payload as { input: string }).input;
    const still = tx
      .select({ delivery: asItems.delivery })
      .from(asItems)
      .where(and(eq(asItems.sessionId, event.sessionId), eq(asItems.inputUuid, input)))
      .get();
    moveEvent(tx, event.id, ['waiting'], still?.delivery === 'unknown' ? 'ready' : 'void');
    return;
  }
  moveEvent(tx, event.id, ['waiting'], 'ready');
}
