import { and, asc, eq, isNotNull, or } from 'drizzle-orm';
import { closeHanded } from './attribution.ts';
import { ENDED_WORK } from './busy.ts';
import { type Ctx, inputIdOf, inputsIn, iso, lastOrd, later, ownWords, sessionRow, setDelivery, updateSession } from './context.ts';
import { blockedOf, serverHeld } from './gates.ts';
import { DEFAULTS, type Tx } from './host.ts';
import { writeEvent } from './outbox.ts';
import { isClaudeApiResumeBlocked } from './runner.ts';
import { asItems, asSessions, type ItemRow, type SessionRow } from './schema.ts';
import type { RecoveryFailedReason, SessionError, StartKind } from './types.ts';
import { clearOffline, markOffline, NO_WAITS } from './wait.ts';

// Bringing an ended session back (kb/plans/coordinator/sessions-recovery.md「恢复的队列」「认领」「启动的结果」,
// K26). There is one way: the session is marked recovering, and its device's queue claims it. The queue is
// the recovering sessions of the device, rebuilt from the database whenever it is looked at; it claims one
// at a time and the next only once the start before has an outcome. A claim writes what the start is and
// the words it sends; from there it is an ordinary start, whatever restarts.

/** Queued to come back (kept when it is already). */
export function markRecovering(row: SessionRow, now: string): Partial<SessionRow> {
  return row.recovering === null ? { recovering: now } : {};
}

/**
 * A recovery's start is out or due on the device: the queue claims nothing else meanwhile. One its gate
 * holds is neither (review cb-p4-rv R4): a Claude start the pause holds may wait for hours, and a Codex
 * session of the device goes on as usual; another Claude session meets the same gate and waits. One the
 * server's absence holds (D18) is neither too: a session that can do without the server goes on.
 */
function claimInProgress(ctx: Ctx, tx: Tx, deviceId: string): boolean {
  return tx
    .select()
    .from(asSessions)
    .where(and(eq(asSessions.deviceId, deviceId), eq(asSessions.status, 'starting'), isNotNull(asSessions.recover)))
    .all()
    .some((row) => blockedOf(ctx, deviceId, row.agent) === null && !serverHeld(ctx, row));
}

type Considered = 'claimed' | 'waiting' | 'dropped';

/** Looks at the device's queue: claims the first session that can be claimed, unless a recovery's start is under way. */
export function advance(ctx: Ctx, deviceId: string): void {
  if (ctx.closed) return;
  const db = ctx.host.db;
  if (claimInProgress(ctx, db, deviceId)) return;
  const queue = db
    .select({ id: asSessions.id })
    .from(asSessions)
    .where(and(eq(asSessions.deviceId, deviceId), isNotNull(asSessions.recovering)))
    .orderBy(asc(asSessions.recovering), asc(asSessions.id))
    .all();
  for (const { id } of queue) {
    const now = iso(ctx.host.now());
    const outcome = db.transaction((tx): { considered: Considered; wrote: boolean } => {
      const row = sessionRow(tx, id);
      if (!row || row.recovering === null) return { considered: 'dropped', wrote: false };
      return consider(ctx, tx, row, now);
    });
    if (outcome.considered === 'claimed') ctx.claimed.set(deviceId, id);
    if (outcome.wrote) ctx.afterWrite(id, {}, outcome.considered === 'claimed');
    if (outcome.considered === 'claimed') return;
  }
}

/**
 * The checks before a claim, in their order (the spec's table), and the claim. An ended session dropped from the queue
 * drops the compaction it was to come back for (review rl-p6-rev2 B2).
 */
function consider(ctx: Ctx, tx: Tx, row: SessionRow, now: string): { considered: Considered; wrote: boolean } {
  if (row.status !== 'ended' || row.dead) {
    updateSession(tx, row.id, { recovering: null, ...(row.status === 'ended' ? { compacting: null } : {}) }, now);
    return { considered: 'dropped', wrote: true };
  }
  const queued = inputsIn(tx, row.id, ['queued']);
  if (row.stopRequested && !queued.some((item) => item.ord! > (row.stopAfter ?? 0))) {
    updateSession(tx, row.id, { recovering: null, ...(row.status === 'ended' ? { compacting: null } : {}) }, now);
    return { considered: 'dropped', wrote: true };
  }
  const blocked = blockedOf(ctx, row.deviceId, row.agent);
  if (blocked) {
    const marked = markOffline(tx, row, now);
    return { considered: 'waiting', wrote: marked !== row };
  }
  // D18: before anything that reads the server's settings (auto resume), and without a write.
  if (ctx.notReady.has(row.deviceId) || ctx.replays.has(row.id) || serverHeld(ctx, row))
    return { considered: 'waiting', wrote: false };
  // The package is still stopping its old process (review cb-p4-rv R2): the Dispatcher holds the session
  // until that process exits and would answer a start with session_exists, an explicit error. The stop's
  // result, or the old run's end, puts the queue on again.
  if (ctx.kill.has(row.id)) return { considered: 'waiting', wrote: false };
  // From here the device can be reached: a device wait it reported is over now, also when the session
  // leaves the queue without a claim (review cb-p4-rv R6), not at a later claim.
  // Yields to the usage limit: its time queues the session again, with the continue.
  if (row.usage?.phase === 'waiting' && queued.length === 0) {
    updateSession(tx, clearOffline(tx, row, now).id, { recovering: null, compacting: null }, now);
    return { considered: 'dropped', wrote: true };
  }
  // An automatic recovery: nothing queued, the resume words to send. Brought back to compact (compaction.ts): no words.
  const auto = queued.length === 0 && row.compacting === null;
  if (auto && !row.autoInput) {
    updateSession(tx, clearOffline(tx, row, now).id, { recovering: null, compacting: null }, now);
    return { considered: 'dropped', wrote: true };
  }
  // Given up, and can be tried again: auto resume is off, or this session resumed on its own lately.
  if (auto) {
    const recent = row.resumedAt !== null && later(row.resumedAt, DEFAULTS.autoResumeWindowMs) > now;
    const autoResume = ctx.autoResume();
    if (!autoResume || recent) {
      const reason = autoResume ? 'resumed_recently' : 'auto_resume_off';
      recoveryFailed(tx, row, { reason, retryable: true, error: null }, now);
      return { considered: 'dropped', wrote: true };
    }
  }
  claim(ctx, tx, row, queued, auto, now);
  return { considered: 'claimed', wrote: true };
}

/** Whether the harness has kept the session: it has an id, and handled a turn or took an input. */
export function kept(tx: Tx, row: SessionRow): boolean {
  if (!row.agentSessionId) return false;
  if (row.turnCount > 0) return true;
  return (
    tx
      .select({ id: asItems.id })
      .from(asItems)
      .where(
        and(
          eq(asItems.sessionId, row.id),
          eq(asItems.kind, 'user_message'),
          or(eq(asItems.delivery, 'delivered'), isNotNull(asItems.turn)),
        ),
      )
      .limit(1)
      .get() !== undefined
  );
}

/**
 * The claim, one transaction: the session is starting again, what the start is (resume or fresh), that it
 * is a recovery and what it reports, the words an automatic recovery sends (queued first), when.
 */
function claim(ctx: Ctx, tx: Tx, row: SessionRow, queued: ItemRow[], auto: boolean, now: string): void {
  const startKind: StartKind = kept(tx, row) ? 'resume' : 'fresh';
  const lostTasks = row.lastEnd?.backgroundTasks ?? 0;
  const own: number[] = [];
  const continued = auto && row.autoInput !== null;
  if (auto && row.autoInput) {
    const words = row.autoInput.resume;
    const text = lostTasks > 0 ? words.textWithLost.replaceAll('{count}', String(lostTasks)) : words.text;
    own.push(queueInput(tx, row.id, { text, origin: words.origin, uuid: ctx.host.newUuid() }, now));
  }
  if (row.usage?.input !== undefined && queued.some((item) => item.id === row.usage!.input)) own.push(row.usage.input);
  const current = clearOffline(tx, row, now);
  updateSession(
    tx,
    current.id,
    {
      status: 'starting',
      startSentAt: null,
      recovering: null,
      startKind,
      recover: {
        runSeq: row.runSeq,
        lostTasks,
        report: row.endReason === 'lost' || row.endReason === 'halted',
        own,
        ...(continued ? { continued: true as const } : {}),
      },
      stopRequested: false,
      stopAfter: null,
      ...(auto ? { resumedAt: now } : {}),
    },
    now,
  );
}

/** An input the package writes itself: queued after the others, with the origin its user gave. */
export function queueInput(
  tx: Tx,
  sessionId: string,
  input: { text: string; origin: string; uuid: string },
  now: string,
): number {
  return tx
    .insert(asItems)
    .values({
      sessionId,
      ord: lastOrd(tx, sessionId) + 1,
      kind: 'user_message',
      data: { kind: 'user_message', text: input.text, delivery: 'pending' },
      delivery: 'queued',
      inputUuid: input.uuid,
      origin: input.origin,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: asItems.id })
    .get().id;
}

/**
 * A recovery that did not happen: the one event, recovery_failed, and the session ended (dead when it
 * cannot be retried). The user's queued inputs fail and are listed; the package's own words go with it
 * unlisted. The waits and the queue are cleared, with no resumed. Its key is the run it ends in: the end
 * it recovered from when no start went out, the start's run otherwise.
 */
export function recoveryFailed(
  tx: Tx,
  row: SessionRow,
  failure: { reason: RecoveryFailedReason; retryable: boolean; error: SessionError | null },
  now: string,
): SessionRow {
  const own = new Set(ownWords(row));
  const failed = inputsIn(tx, row.id, ['queued']);
  for (const item of failed) setDelivery(tx, item, 'failed', now);
  // A run that had started ends here too.
  closeHanded(tx, row.id, now);
  const inputs = failed.filter((item) => !own.has(item.id)).map(inputIdOf);
  const endRunSeq = row.recover?.runSeq ?? row.runSeq;
  const record = { at: now, ...failure, inputs };
  const code = failure.error?.code;
  const previous = row.recoveryFailed;
  const repeatedClaudeApiBlock =
    row.provider === 'api' &&
    failure.retryable &&
    previous?.retryable &&
    code === previous.error?.code &&
    isClaudeApiResumeBlocked(code);
  writeEvent(
    tx,
    row,
    'recovery_failed',
    `end:${row.runSeq}`,
    { ...record, endRunSeq, ...(repeatedClaudeApiBlock ? { repeatedClaudeApiBlock: true } : {}) },
    now,
  );
  return updateSession(
    tx,
    row.id,
    {
      ...ENDED_WORK,
      ...NO_WAITS,
      status: 'ended',
      startSentAt: null,
      recover: null,
      recoveryFailed: record,
      dead: !failure.retryable && !row.launch.retryStart,
      // A run that had started (its MCP servers missing) ends here, as failed.
      ...(row.status === 'ended' ? {} : { endedAt: now, endReason: row.endReason ?? 'failed' }),
    },
    now,
  );
}
