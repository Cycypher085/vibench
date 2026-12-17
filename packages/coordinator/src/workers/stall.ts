import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import { crdAttachments, crdEntries } from '../schema.ts';
import type { BackgroundTaskDetail } from '@vibench/sessions';
import type { Blocked, SessionState } from '@vibench/sessions';
import type { Ctx, Limits } from '../context.ts';
import type { Tx } from '../host.ts';
import type { WorkerRow } from '../schema.ts';
import type { StallLine } from '../types.ts';
import type { WorkerState } from './state.ts';
import { currentSession, workerSessions } from './sessions.ts';

// Stalls (kb/plans/coordinator/clocks-and-recovery.md「时钟」「停滞」, 10b B3): worked out each time from
// the session's facts, never stored. stallOf is the rule; workerStall reads the session for it. The full
// view (reads.ts), the Router's list and the stall clock all go through workerStall, at the same now.
// Only the session's facts count (「读设备副本的地方用哪个判断」): when they cannot be trusted (the device
// cannot be reached, its old events are still being resent) nothing is concluded.

export type StallFacts = Pick<
  SessionState,
  'status' | 'inTurn' | 'turnStartedAt' | 'turnEndedAt' | 'lastOutputAt' | 'busySince' | 'backgroundTasks' | 'replaying'
>;

export type Stall =
  | { kind: 'unseen' }
  | { kind: 'none' }
  /** key: which spell it is (the line, the session, where the line is counted from). */
  | { kind: 'stalled'; line: StallLine; since: string; key: string };

export interface StallInput {
  sessionId: string;
  facts: StallFacts;
  /** The sessions' blocked(sessionId): why its device cannot be reached; null: it can. */
  blocked: Blocked;
  state: WorkerState['state'] | null;
  limits: Pick<Limits, 'stallSilentMs' | 'stallTurnMs'>;
  /** ISO. */
  now: string;
}

const latest = (times: (string | null)[]): string | null =>
  times.reduce<string | null>(
    (max, t) => (t !== null && (max === null || Date.parse(t) > Date.parse(max)) ? t : max),
    null,
  );

/** The latest of the four times anything happened on a session: output, being handed work, a turn's start, its end. */
export const lastActivityAt = (
  facts: Pick<SessionState, 'lastOutputAt' | 'busySince' | 'turnStartedAt' | 'turnEndedAt'>,
): string | null => latest([facts.lastOutputAt, facts.busySince, facts.turnStartedAt, facts.turnEndedAt]);

/**
 * Unseen (the device cannot be reached, or is still resending), none (not working, or the session not
 * running: starting and coming back have their own limits), or past a line. The length of the turn counts
 * from its start, or from its end while background tasks still run; no output from the latest of the four
 * times anything happened on the session. In a turn the lines are independent. Background-only keeps the old turn priority.
 */
export function stallOf(
  { sessionId, facts, blocked, state, limits, now }: StallInput,
  line: StallLine = 'silent',
): Stall {
  if (blocked !== null || facts.replaying) return { kind: 'unseen' };
  if (state !== 'working' || facts.status !== 'running') return { kind: 'none' };
  const at = Date.parse(now);
  const turnSince = facts.inTurn ? facts.turnStartedAt : facts.backgroundTasks > 0 ? facts.turnEndedAt : null;
  const long = turnSince !== null && at - Date.parse(turnSince) > limits.stallTurnMs;
  if (line === 'turn' && long)
    return { kind: 'stalled', line: 'turn', since: turnSince, key: `turn:${sessionId}:${turnSince}` };
  if (line === 'turn' || (long && !facts.inTurn)) return { kind: 'none' };
  const silentSince = lastActivityAt(facts);
  if (silentSince !== null && at - Date.parse(silentSince) > limits.stallSilentMs)
    return { kind: 'stalled', line: 'silent', since: silentSince, key: `silent:${sessionId}:${silentSince}` };
  return { kind: 'none' };
}

/** A Worker's stall and what a record of it tells: its session's number, last output, step, tokens. */
export interface WorkerStall {
  background: ReturnType<typeof visibleBackground>;
  waitingSince: string | null;
  stall: Stall;
  duration: Stall;
  session: number;
  lastOutputAt: string | null;
  activity: string | null;
  /** null: estimated, or not known. */
  usedTokens: number | null;
  /** The turn has ended, only background tasks run. */
  backgroundOnly: boolean;
}

/** The Worker's stall now, from its current session; null: it has none (archived, or no facts of it). */
export function workerStall(
  ctx: Pick<Ctx, 'host' | 'limits'>,
  tx: Tx,
  worker: WorkerRow,
  state: WorkerState | null,
  now: string,
): WorkerStall | null {
  const session = worker.status === 'active' ? currentSession(tx, worker.coordinatorId, worker.name) : undefined;
  if (!session) return null;
  const sessions = workerSessions(ctx.host);
  const facts = sessions.get(session.sessionId, tx);
  if (!facts) return null;
  const input: StallInput = {
    sessionId: session.sessionId,
    facts,
    blocked: sessions.blocked(session.sessionId, tx),
    state: state?.state ?? null,
    limits: ctx.limits,
    now,
  };
  const usage = facts.contextUsage;
  return {
    stall: stallOf(input),
    duration: stallOf(input, 'turn'),
    session: session.n,
    lastOutputAt: facts.lastOutputAt,
    activity: facts.activity,
    usedTokens: usage && !usage.estimated ? usage.usedTokens : null,
    background: visibleBackground(tx, worker, facts.backgroundTaskDetails),
    waitingSince: !facts.inTurn && facts.backgroundTasks > 0 && state?.state === 'working' ? facts.turnEndedAt : null,
    backgroundOnly: !facts.inTurn && facts.backgroundTasks > 0,
  };
}

/** What the full view and the Router's reads show: the line and where it counts from; null when not stalled. */
export function stalledOf(reading: WorkerStall | null): { line: StallLine; since: string } | null {
  const stall = reading?.backgroundOnly && reading.duration.kind === 'stalled' ? reading.duration : reading?.stall;
  return stall?.kind === 'stalled' ? { line: stall.line, since: stall.since } : null;
}

// Tool summaries are free text. A Worker that received a private file can mention it in
// later turns or sessions, even after hand-back, using a different spelling or a partial path.
function receivedPrivateAttachment(tx: Tx, id: string, name: string): boolean {
  return (
    tx
      .select({ seq: crdEntries.seq })
      .from(crdEntries)
      .innerJoin(
        crdAttachments,
        and(eq(crdAttachments.coordinatorId, crdEntries.coordinatorId), eq(crdAttachments.entry, crdEntries.seq)),
      )
      .where(
        and(
          eq(crdEntries.coordinatorId, id),
          eq(crdEntries.to, name),
          eq(crdEntries.kind, 'user.message'),
          isNull(crdEntries.expects),
          isNotNull(crdEntries.inputId),
        ),
      )
      .limit(1)
      .get() !== undefined
  );
}

export function hideWorkerText(tx: Tx, worker: WorkerRow): boolean {
  return !!worker.takenOverAt || receivedPrivateAttachment(tx, worker.coordinatorId, worker.name);
}

/** Strip free text before it can reach either the Thread or a tool result. */
export function visibleBackground(tx: Tx, worker: WorkerRow, tasks?: BackgroundTaskDetail[]) {
  if (!tasks?.length) return {};
  const hidden = hideWorkerText(tx, worker);
  return {
    backgroundTaskDetails: tasks.map(({ description, startedAt, timedOut }) => ({
      description: hidden ? null : description,
      startedAt,
      timedOut,
    })),
  };
}
