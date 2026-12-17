import { and, asc, isNotNull, ne } from 'drizzle-orm';
import { type Ctx, inputIdOf, inputsIn, later, sessionRow, updateSession } from './context.ts';
import { blockedOf } from './gates.ts';
import { SessionsError, type Tx } from './host.ts';
import { writeEvent } from './outbox.ts';
import { asSessions, type SessionRow } from './schema.ts';
import type { SessionWait, Unreachable } from './types.ts';

// The two waits, kept apart (kb/plans/coordinator/sessions-recovery.md「等待分两样存」, K27): the usage
// limit's plan (usage, quota.ts) and a device the session's start or input cannot reach (offline, here).
// A read gives the most pressing one. The device's wait is reported only once it has lasted longer than
// offlineGraceMs from the first command that could not go: a server restart leaves every session with
// work a few seconds without its device, and that is not worth a waiting and a resumed.

/** A start or input could not go: the wait begins (its since never moves once set); refused: the Dispatcher's word. */
export function markOffline(tx: Tx, row: SessionRow, now: string, refused?: Unreachable): SessionRow {
  if (!row.offline)
    return updateSession(tx, row.id, { offline: { since: now, reported: null, refused: refused ?? null } }, now);
  if (refused && row.offline.refused !== refused)
    return updateSession(tx, row.id, { offline: { ...row.offline, refused } }, now);
  return row;
}

/**
 * The device can be reached again: the wait ends, with a resumed when a waiting was reported. Its number is
 * the one the wait came with when it was taken over (adoptWait), the session's own otherwise.
 */
export function clearOffline(tx: Tx, row: SessionRow, now: string): SessionRow {
  if (!row.offline) return row;
  if (row.offline.reported) {
    const waitSeq = row.offline.seq ?? row.waitSeq;
    writeEvent(tx, row, 'resumed', `wait:${waitSeq}`, { at: now, wait: row.offline.reported, waitSeq }, now);
  }
  return updateSession(tx, row.id, { offline: null }, now);
}

/**
 * Takes over the wait the server's proxy reported while the device was away (sessions-on-device.md D15,
 * question 1「等待的交接」): whatever wait the row has, reported or not, it is now the device wait reported with
 * the proxy's number, since the earlier of the two; what the Dispatcher refused stays. From here the package's
 * rules end it: a resumed with that number once the gate is open, or a waiting of the kind the device is held
 * by now (claude_halted), the same since, which a later resumed ends. Called by the device's sync in the
 * transaction that runs the command the wait came with.
 */
export function adoptWait(
  ctx: Ctx,
  tx: Tx,
  sessionId: string,
  wait: { since: string; waitSeq: number },
  now: string,
): void {
  const row = sessionRow(tx, sessionId);
  if (!row) throw new SessionsError('not_found', `no session ${sessionId}`);
  const since = row.offline && row.offline.since < wait.since ? row.offline.since : wait.since;
  updateSession(
    tx,
    row.id,
    { offline: { since, reported: 'device_offline', refused: row.offline?.refused ?? null, seq: wait.waitSeq } },
    now,
  );
  ctx.soon(row.id);
}

/** Every automatic thing on the session ends without a resumed: it was stopped, its start or recovery failed. */
export const NO_WAITS = { usage: null, offline: null, recovering: null } satisfies Partial<SessionRow>;

/**
 * tick: a device wait that has lasted longer than the grace is reported as waiting, of the kind the
 * device is blocked by now; once more when that kind changes (the same since). Exactly the grace is not
 * longer than it.
 */
export function reportOffline(ctx: Ctx, tx: Tx, now: string): string[] {
  const rows = tx
    .select()
    .from(asSessions)
    .where(and(isNotNull(asSessions.offline), ne(asSessions.dead, true)))
    .orderBy(asc(asSessions.id))
    .all();
  const reported: string[] = [];
  for (const row of rows) {
    const offline = row.offline!;
    // A wait taken over (seq) is told by the gate alone: a refusal from before it was taken over may be over, and
    // would be reported once more as a wait of its kind (review S3). The refusal still keeps it until a command
    // gets through (noteGate), as it does without a take-over.
    const kind = blockedOf(ctx, row.deviceId, row.agent) ?? (offline.seq === undefined ? offline.refused : null);
    if (!kind || kind === offline.reported || later(offline.since, ctx.offlineGraceMs) >= now) continue;
    const waitSeq = row.waitSeq + 1;
    const inputs = inputsIn(tx, row.id, ['queued']).map(inputIdOf);
    writeEvent(
      tx,
      row,
      'waiting',
      `wait:${waitSeq}`,
      { at: now, wait: kind, since: offline.since, inputs, waitSeq },
      now,
    );
    // A wait taken over had its own number; this waiting has the session's next, and its resumed too.
    const { seq: _taken, ...rest } = offline;
    updateSession(tx, row.id, { waitSeq, offline: { ...rest, reported: kind } }, now);
    reported.push(row.id);
  }
  return reported;
}

/** What the session waits for now: the usage limit before a reported device wait. */
export function waitOf(row: SessionRow): SessionWait | null {
  const usage = row.usage;
  if (usage?.phase === 'waiting')
    return {
      kind: 'usage_limit',
      since: usage.hitAt,
      until: usage.continueAt,
      manual: usage.manualReason !== null,
      manualReason: usage.manualReason,
    };
  if (row.offline?.reported)
    return { kind: row.offline.reported, since: row.offline.since, until: null, manual: false, manualReason: null };
  return null;
}
