import type { SessionEndReason } from './runner.ts';
import { closeHanded } from './attribution.ts';
import { ENDED_WORK, endSnapshot } from './busy.ts';
import { inputIdOf, inputsIn, setDelivery, statusItems, updateSession } from './context.ts';
import type { Tx } from './host.ts';
import { writeEvent } from './outbox.ts';
import { compactionProcessEnded } from './compaction.ts';
import type { ItemData } from './items.ts';
import type { ReleaseMark, SessionRow } from './schema.ts';
import { finishToolCalls, insertItem } from './store.ts';
import { requestsAtEnd } from './requests.ts';
import type { EndReason, LastEnd, SessionError } from './types.ts';

// A session's process is gone, or its start failed (kb/plans/coordinator/sessions-package.md「结束的原因」
// 「启动失败」). Both are written once per run (dedupe key run:<run_seq>), whoever notices first: the
// native event, a command's result, the reconciliation.

/** What the package records for the protocol's reason; stop_requested only turns the ones nobody chose into stopped. */
export function endReasonOf(native: SessionEndReason | undefined, row: SessionRow): EndReason {
  if (native === 'halted' || native === 'failed') return native;
  if (row.stopRequested) return 'stopped';
  // The stop of an idle release of this run.
  if (row.release?.runSeq === row.runSeq && (native === 'stopped' || native === undefined)) return 'released';
  return 'lost';
}

/**
 * The process went away: the snapshot, the inputs that fail with it, one ended event, and in the same
 * transaction what comes after it (afterEnd).
 */
export function endSession(
  tx: Tx,
  row: SessionRow,
  end: { native?: SessionEndReason; error?: SessionError; stayDown?: true },
  now: string,
): SessionRow {
  const reason = endReasonOf(end.native, row);
  const snapshot = endSnapshot(tx, row, reason, now);
  const lastEnd: LastEnd = end.stayDown ? { ...snapshot, stayDown: true } : snapshot;
  // What is not left queued fails: the listed inputs, and the package's own words with them, unlisted.
  for (const item of inputsIn(tx, row.id, ['queued']))
    if (!lastEnd.queued.includes(inputIdOf(item))) setDelivery(tx, item, 'failed', now);
  closeHanded(tx, row.id, now);
  finishToolCalls(tx, row.id, now);
  requestsAtEnd(tx, row, requestsEnd(reason, end.native), now);
  // An end nobody reported (the reconciliation, the device that does not know the session): the package writes the
  // line the old module's reconciliation wrote; a reported one has the Agent's line (ingest.ts).
  if (end.native === undefined && row.status === 'running' && statusItems(row)) ownEndItem(tx, row, reason, lastEnd, now);
  const error = end.error ?? null;
  writeEvent(tx, row, 'ended', `run:${row.runSeq}`, { at: now, runSeq: row.runSeq, reason, error, lastEnd, ...(end.stayDown ? { stayDown: true as const } : {}) }, now);
  return updateSession(
    tx,
    row.id,
    {
      ...ENDED_WORK,
      status: 'ended',
      endReason: reason,
      error,
      endedAt: now,
      lastEnd,
      recover: null,
      release: null,
      ...afterEnd(row, reason, lastEnd, now, end.stayDown),
    },
    now,
  );
}

/** The timeline's line of a session whose process the device released (暂停连接): by whom, after how long idle. */
export function releasedItem(release: ReleaseMark): Extract<ItemData, { kind: 'session_interrupted' }> {
  return {
    kind: 'session_interrupted',
    reason: 'paused',
    pausedBy: release.cause ?? 'idle',
    ...(release.minutes !== undefined ? { idleMinutes: release.minutes } : {}),
  };
}

/** The line of an end no native event told: released, or gone (a pause when the Agent was not at work). */
function ownEndItem(tx: Tx, row: SessionRow, reason: EndReason, lastEnd: LastEnd, now: string): void {
  compactionProcessEnded(tx, row, now);
  const paused = !lastEnd.wasWorking && row.usage?.phase !== 'waiting';
  const data: ItemData | undefined =
    reason === 'released' && row.release
      ? releasedItem(row.release)
      : reason === 'lost' || reason === 'released'
        ? { kind: 'session_interrupted', ...(paused ? { reason: 'paused' as const } : {}) }
        : undefined;
  if (data) insertItem(tx, { sessionId: row.id, data, turn: row.turnCount + 1 }, now);
}

/**
 * What an end means for the requests still waiting (requests.ts requestsAtEnd), as the server's old module told it
 * by the native reason: stopped by its user; away (lost with its device, a lost process nobody reported, halted,
 * released); or it exited, failed or was stopped unasked.
 */
function requestsEnd(reason: EndReason, native: SessionEndReason | undefined): 'stopped' | 'away' | 'exited' {
  if (reason === 'stopped') return 'stopped';
  if (reason === 'halted' || reason === 'released') return 'away';
  if (reason === 'lost' && (native === undefined || native === 'lost' || native === 'shutdown')) return 'away';
  return 'exited';
}

/**
 * What comes after an end (kb/plans/coordinator/sessions-recovery.md「进程没了之后」), by its reason and
 * the facts of that moment. Stopped by its user: everything automatic is cancelled; inputs sent after the
 * stop bring it back. Otherwise inputs still queued bring it back, whatever the auto input says (failed
 * leaves none: they failed with it). Lost, or halted with afterHalt 'resume', at work with nothing queued
 * comes back on its own when auto input is on. The rest wait for the next input. The device wait goes on only while it comes
 * back with the inputs that began it.
 */
/**
 * stayDown: an end the process's own answer told of (session_not_found to an input or an interrupt, 决定 28 D6) does
 * not come back by itself, as the old module's afterCommandFailure marked the session interrupted without autoResume.
 */
function afterEnd(row: SessionRow, reason: EndReason, lastEnd: LastEnd, now: string, stayDown?: true): Partial<SessionRow> {
  if (row.stopRequested) return { usage: null, offline: null, recovering: lastEnd.queued.length ? now : null };
  if (lastEnd.queued.length) return { recovering: now };
  // A pause's end comes back only when the session's afterHalt says so (issue-on-sessions.md 问题 2「policy」).
  const back = reason === 'lost' || (reason === 'halted' && row.policy.afterHalt === 'resume');
  const auto = back && lastEnd.wasWorking && row.autoInput !== null && !stayDown;
  return { offline: null, recovering: auto ? now : null };
}

/**
 * The start did not get there (refused before it went out; the device does not know the session). It
 * goes again, unless a stop was asked for meanwhile: then, as with a stop before the start went out, the
 * session ends, stopped.
 */
export function notStarted(tx: Tx, row: SessionRow, now: string): SessionRow {
  if (row.stopRequested) return endSession(tx, row, {}, now);
  return updateSession(tx, row.id, { startSentAt: null }, now);
}

/**
 * The start failed: the session is dead, its queued inputs fail, and one start_failed lists them. No
 * ended and no input_failed besides. Whatever this run reports later is stored, not delivered.
 */
export function failStart(tx: Tx, row: SessionRow, error: SessionError, now: string): SessionRow {
  const failed = inputsIn(tx, row.id, ['queued']);
  for (const item of failed) setDelivery(tx, item, 'failed', now);
  closeHanded(tx, row.id, now);
  finishToolCalls(tx, row.id, now);
  writeEvent(
    tx,
    row,
    'start_failed',
    `run:${row.runSeq}`,
    { at: now, runSeq: row.runSeq, error, failed: failed.map(inputIdOf) },
    now,
  );
  return updateSession(
    tx,
    row.id,
    // retryStart (I18): only ended; the next input, or a fresh one, starts it again.
    { ...ENDED_WORK, status: 'ended', endReason: 'failed', dead: !row.launch.retryStart, error, endedAt: now },
    now,
  );
}
