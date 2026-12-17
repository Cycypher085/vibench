import { and, eq, isNull, sql } from 'drizzle-orm';
import { holds } from './busy.ts';
import { type Ctx, inputsIn, iso, later, sessionRow, updateSession } from './context.ts';
import { gate } from './gates.ts';
import { SessionsError, type Tx } from './host.ts';
import { asItems, asSessions, type SessionRow } from './schema.ts';

// Idle release (kb/plans/coordinator/sessions-recovery.md「空闲释放」): a session quiet past the time
// limit has a release mark put on it for its current run; the lane sends the stop, and the end that
// follows is released. The mark is not the user's stop: the next input brings the session back. A
// session waiting for its usage limit is not released (decision 7); one that continued is not waiting
// any more, whatever the turn after the continue did (review cb-p4-rv R3): only the count stays.
// Since the sixth period (issue-on-sessions.md 问题 2「空闲释放」) the conditions are the server's old
// releaseBlocker's, as the table there sorts them; a session waiting for its user's answer is not at work and may
// be released; its user may release it too (release(), cause manual), whatever its idle time.

/** The time limit in whole minutes, as the release's line says it (the server's idleMinutes). */
function idleMinutes(limitMs: number): number {
  return Math.max(1, Math.round(limitMs / 60_000));
}

/**
 * Why the session's process is not to be released now; null when it may be (the server's releaseBlocker, by the
 * table of issue-on-sessions.md 问题 2「空闲释放」). Waiting for its user's answer is not being at work; background
 * tasks hold it even then (the stop would end them).
 */
function releaseBlocker(ctx: Ctx, tx: Tx, row: SessionRow): string | null {
  if (row.status !== 'running') return 'the process is not running';
  if (row.stopRequested) return 'its user is stopping it';
  if (row.release?.runSeq === row.runSeq) return 'it is being released';
  if (!row.agentSessionId) return 'the Agent reported no session id: it could not be resumed';
  if (row.compacting) return 'a compaction is under way';
  if (row.backgroundTasks > 0) return 'background tasks run';
  if (holds(tx, row)) return 'the Agent is at work';
  if (row.interruptPending) return 'an interrupt is under way';
  if (row.usage?.phase === 'waiting') return 'it waits for its usage limit';
  if (row.offline) return 'its device could not be reached';
  if (row.pendingDeclines.length > 0) return 'a request is being answered by the device';
  if (inputsIn(tx, row.id, ['queued', 'sending', 'unknown']).length > 0)
    return 'an input is on its way or its delivery is unknown';
  if (requestWaits(tx, row.id)) return 'an answer is on its way, or a permission waits for its user';
  if (gate(ctx, row) !== null) return 'the device cannot take it now';
  return null;
}

/** An answer on its way or of unknown fate; or a permission waiting, not detached (it would not show once detached). */
function requestWaits(tx: Tx, sessionId: string): boolean {
  return (
    tx
      .select({ id: asItems.id })
      .from(asItems)
      .where(
        and(
          eq(asItems.sessionId, sessionId),
          eq(asItems.kind, 'request'),
          sql`json_extract(${asItems.data}, '$.state') = 'pending'`,
          sql`(json_extract(${asItems.data}, '$.answerDelivery') IN ('pending', 'unknown') OR (json_extract(${asItems.data}, '$.request.kind') = 'permission' AND json_extract(${asItems.data}, '$.detached') IS NOT 1))`,
        ),
      )
      .limit(1)
      .get() !== undefined
  );
}

/** tick: marks the sessions quiet long enough; returns them for their lanes to send the stop. */
export function releaseIdle(ctx: Ctx, tx: Tx, now: string): string[] {
  const limit = ctx.idleTimeoutMs();
  if (limit <= 0) return [];
  const rows = tx
    .select()
    .from(asSessions)
    .where(and(eq(asSessions.status, 'running'), isNull(asSessions.release), isNull(asSessions.busySince)))
    .all();
  const released: string[] = [];
  for (const row of rows) {
    // Quiet since its last work, or since its start when it has not worked in this run. An Issue's startedAt is its first
    // run's (ingest.ts started): this run's start went out at startSentAt (review rl-p6-rev8 B2).
    const since = [row.quietSince, row.startedAt, row.startSentAt]
      .filter((at) => at !== null)
      .sort()
      .at(-1);
    if (!since || later(since, limit) > now) continue;
    if (releaseBlocker(ctx, tx, row) !== null) continue;
    updateSession(tx, row.id, { release: { at: now, runSeq: row.runSeq, cause: 'idle', minutes: idleMinutes(limit) } }, now);
    released.push(row.id);
  }
  return released;
}

/**
 * Its user releases the session's process (cause manual), whatever its idle time: the mark is written, the lane
 * sends the stop. One already being released: nothing more. Throws SessionsError: not_found; session_not_idle when
 * it may not be released now (the message says why).
 */
export function release(ctx: Ctx, tx: Tx, sessionId: string): void {
  const row = sessionRow(tx, sessionId);
  if (!row) throw new SessionsError('not_found', `no session ${sessionId}`);
  if (row.status === 'running' && row.release?.runSeq === row.runSeq) return;
  const blocker = releaseBlocker(ctx, tx, row);
  if (blocker) throw new SessionsError('session_not_idle', `the session cannot be released now: ${blocker}`);
  const now = iso(ctx.host.now());
  updateSession(tx, sessionId, { release: { at: now, runSeq: row.runSeq, cause: 'manual' } }, now);
  ctx.soon(sessionId);
}
