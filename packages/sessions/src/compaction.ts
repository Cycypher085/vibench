import { and, desc, eq } from 'drizzle-orm';
import { holds, refreshBusy } from './busy.ts';
import { blockedOf } from './gates.ts';
import { answered, type Ctx, inputsIn, iso, laneOf, sessionRow, updateSession } from './context.ts';
import { SessionsError, type Tx } from './host.ts';
import type { CompactionData } from '@vibench/http';
import type { CompactionUpdate, ItemData, RequestData } from './items.ts';
import { kept, markRecovering } from './recovery.ts';
import { asking, blocking, pendingRequests } from './requests.ts';
import { NO_ANSWER, type RunnerResult } from './runner.ts';
import { asEvents, asItems, type ItemRow, type SessionRow } from './schema.ts';
import { insertItem, updateItem } from './store.ts';

// A manual compaction of the context (issue-on-sessions.md 问题 2「压缩」, the server's old domain/sessions/
// compaction.ts). compact() writes the session's compacting at once; the lane sends the command once the process is
// there (an ended session is brought back for it, by the same queue as an input). While it is set, inputs are refused
// (session_compacting); the compaction's turn ends it, and so does the end of the process. The compaction's items
// (running, done with its summary, failed) are the device's, as the old module wrote them.

/** The texts the old module put on a compaction that did not finish (its ingest.ts and recovery.ts). */
const PROCESS_ENDED = '会话进程已结束';
const NO_RESULT = '回合已结束，未收到压缩结果';

type TurnEnd = Extract<ItemData, { kind: 'turn_end' }>;

function cannot(message: string): never {
  throw new SessionsError('session_not_idle', message);
}

/**
 * The checks of the old module's compact (an idle session, or a paused one it can resume; nothing waiting for the
 * user, no interrupt, no background tasks, no usage limit's wait), then the mark. An ended session the harness has
 * not kept (no Agent session to resume) is refused with the old module's code for it, session_not_idle.
 */
export function compact(ctx: Ctx, tx: Tx, sessionId: string): void {
  const row = sessionRow(tx, sessionId);
  if (!row) throw new SessionsError('not_found', `no session ${sessionId}`);
  if (row.dead) throw new SessionsError('session_dead', `session ${sessionId} cannot be used any more`);
  if (row.compacting) cannot('the session is compacting already');
  // A usage limit's wait, not the continue past it (review rl-p6-rev2 S3).
  if (row.stopRequested || row.interruptPending || row.backgroundTasks > 0 || row.usage?.phase === 'waiting')
    cannot('the session cannot compact now');
  if (asking(tx, row) > 0 || pendingRequests(tx, sessionId).some(waitsForUser))
    cannot('a request waits for the user');
  if (inputsIn(tx, sessionId, ['queued', 'sending']).length > 0) cannot('an input is on its way');
  if (blockedOf(ctx, row.deviceId, row.agent) === 'claude_halted')
    throw new SessionsError('claude_halted', 'Claude is paused on this device');
  const now = iso(ctx.host.now());
  if (row.status === 'running') {
    if (holds(tx, row) || row.release?.runSeq === row.runSeq) cannot('the session is at work');
  } else if (!pausedAndKept(tx, row)) cannot('the session is not idle, nor paused with an Agent session to resume');
  updateSession(
    tx,
    sessionId,
    { compacting: { since: now }, ...(row.status === 'ended' ? markRecovering(row, now) : {}) },
    now,
  );
  refreshBusy(ctx, tx, sessionId, now, 'turn_end');
  ctx.soon(sessionId);
}

/**
 * A request besides a plan that still waits for the user (the old module's waitingForUser): a question with nothing
 * blocking does not, nor a permission whose call went with its process: there is nothing left to decide.
 */
function waitsForUser(item: { data: RequestData }): boolean {
  const { data } = item;
  if (data.request.kind === 'plan' || !blocking(data)) return false;
  return !(data.detached && data.request.kind === 'permission');
}

/** An ended session that went away by itself while not at work (the old module's paused) and that the harness kept. */
function pausedAndKept(tx: Tx, row: SessionRow): boolean {
  if (row.status !== 'ended' || row.recovering !== null) return false;
  if (row.endReason !== 'released' && row.endReason !== 'lost' && row.endReason !== 'halted') return false;
  if (row.lastEnd?.wasWorking) return false;
  return kept(tx, row);
}

/** The lane: the compaction's command goes once per run, after the start. */
export function compactDue(ctx: Ctx, row: SessionRow): boolean {
  return row.status === 'running' && row.compacting !== null && laneOf(ctx, row.id).compactSent !== row.runSeq;
}

export function sendCompact(ctx: Ctx, row: SessionRow): void {
  const lane = laneOf(ctx, row.id);
  const runSeq = row.runSeq;
  lane.compactSent = runSeq;
  const result: Promise<RunnerResult> = ctx.host.runner.compact
    ? ctx.host.runner.compact(row.deviceId, row.id)
    : Promise.resolve({ ok: false, error: { code: 'capability_unavailable', message: 'the runner cannot compact' } });
  answered(
    ctx,
    result.then((outcome) => compactResult(ctx, row.id, runSeq, outcome)),
  );
}

/**
 * The command's result. Taken: the session is in a turn until the compaction's ends (the old module's turnActive at
 * the receipt), unless that turn has already ended. Anything else ends the compaction there and then, as the old
 * module never set it: refused before it went out, refused by the Agent, no answer.
 */
function compactResult(ctx: Ctx, sessionId: string, runSeq: number, result: RunnerResult): void {
  if (ctx.closed) return;
  const at = iso(ctx.host.now());
  const wrote = ctx.host.db.transaction((tx) => {
    const row = sessionRow(tx, sessionId);
    if (!row?.compacting || row.status !== 'running' || row.runSeq !== runSeq) return false;
    if (result.ok) {
      if (row.turnActive) return false;
      updateSession(tx, sessionId, { turnActive: true, turnStartedAt: at }, at);
      return true;
    }
    if (NO_ANSWER.has(result.error.code) && row.turnActive) return false;
    updateSession(tx, sessionId, { compacting: null }, at);
    refreshBusy(ctx, tx, sessionId, at, 'turn_end');
    return true;
  });
  if (wrote) ctx.afterWrite(sessionId);
}

/**
 * Native updates replace one line of the timeline (the old module's recordCompaction). Claude gives its summary right
 * after the boundary: only then is it taken, read off the event before it on the device.
 */
export function recordCompaction(
  tx: Tx,
  sessionId: string,
  seq: number,
  turn: number,
  change: CompactionUpdate,
  now: string,
): { created: number[]; updated: number[] } {
  const key = change.state === 'summary' ? undefined : change.key;
  const row = tx
    .select()
    .from(asItems)
    .where(
      and(
        eq(asItems.sessionId, sessionId),
        eq(asItems.kind, 'compaction'),
        key ? eq(asItems.toolUseId, key) : undefined,
      ),
    )
    .orderBy(desc(asItems.id))
    .limit(1)
    .get();
  const previous = row?.data.kind === 'compaction' ? row.data : undefined;
  if (change.state === 'summary') {
    if (!row || previous?.state !== 'done' || previous.hasSummary) return { created: [], updated: [] };
    const preceding = tx
      .select({ payload: asEvents.payload })
      .from(asEvents)
      .where(and(eq(asEvents.sessionId, sessionId), eq(asEvents.seq, seq - 1)))
      .get();
    const message = (preceding?.payload as { message?: { subtype?: unknown } } | undefined)?.message;
    if (message?.subtype !== 'compact_boundary') return { created: [], updated: [] };
    updateItem(tx, row, { data: { ...previous, hasSummary: true }, detail: { summary: change.text } }, now);
    return { created: [], updated: [row.id] };
  }
  if (previous?.state === 'running' && change.state === 'running') return { created: [], updated: [] };
  const { key: _key, ...fields } = change;
  const data: CompactionData = {
    kind: 'compaction',
    trigger: null,
    preTokens: null,
    postTokens: null,
    durationMs: null,
    ...fields,
  };
  if (row && (key || previous?.state === 'running')) {
    updateItem(tx, row, { data }, now);
    return { created: [], updated: [row.id] };
  }
  const item = insertItem(tx, { sessionId, seq, data, turn, ...(key ? { toolUseId: key } : {}) }, now);
  return { created: [item.id], updated: [] };
}

/** The latest compaction, if it still runs, failed with this text (the old module's failRunningCompaction). */
function failRunningCompaction(tx: Tx, sessionId: string, error: string, now: string): number[] {
  const row: ItemRow | undefined = tx
    .select()
    .from(asItems)
    .where(and(eq(asItems.sessionId, sessionId), eq(asItems.kind, 'compaction')))
    .orderBy(desc(asItems.id))
    .limit(1)
    .get();
  if (row?.data.kind !== 'compaction' || row.data.state !== 'running') return [];
  updateItem(tx, row, { data: { ...row.data, state: 'failed', error } }, now);
  return [row.id];
}

/**
 * A turn's end (the old module's ingest.ts): a compaction still running when the turn ended failed, with the old
 * module's words for how the turn ended; for any turn, as the old module had it (an automatic compaction too).
 */
export function compactionTurnEnded(tx: Tx, row: SessionRow, end: TurnEnd, now: string): number[] {
  return failRunningCompaction(tx, row.id, compactionError(end), now);
}

function compactionError(end: TurnEnd): string {
  if (end.outcome === 'completed') return NO_RESULT;
  if (end.outcome === 'interrupted') return '压缩被打断';
  if (end.outcome === 'usage_limit') return end.errorText || '压缩时额度用完';
  return end.errorText || '压缩回合出错';
}

/** The process went away: a compaction still running failed with it (any, as the old module had it). */
export function compactionProcessEnded(tx: Tx, row: SessionRow, now: string): number[] {
  return failRunningCompaction(tx, row.id, PROCESS_ENDED, now);
}
