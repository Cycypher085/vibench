import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  min,
  notInArray,
  sql,
} from 'drizzle-orm';
import { asking } from './requests.ts';
import { authMismatch } from './adapters/claude/view.ts';
import type { Tx } from './host.ts';
import type { ItemRow, ReadTables, SessionRow } from './schema.ts';
import { toContextUsageView, toItemView } from './store.ts';
import type { InputState, InterruptResult, SessionState } from './types.ts';
import { waitOf } from './wait.ts';

// What the users of a session read (sessions-on-device.md「逻辑变动」): its state, its inputs, its items, its
// turn. Each read takes the tables it looks at: the device its own (OWN_TABLES), the server's proxy its
// replica, made from the same columns. Nothing here writes or knows what is only in memory.

export interface ItemsPage {
  /** Oldest first. */
  items: Record<string, unknown>[];
  hasMore: boolean;
  turnsBefore: number;
}

export interface ItemsQuery {
  before?: number;
  after?: number;
  limit?: number;
  upToTurn?: number;
  detail?: boolean;
}

export function readSession(tx: Tx, t: ReadTables, sessionId: string): SessionRow | undefined {
  return tx.select().from(t.sessions).where(eq(t.sessions.id, sessionId)).get();
}

/** Whether inputs are queued or handed over that no turn has handled: what holds an interrupt's turn besides the turn itself. */
export function inputsUnhandled(tx: Tx, t: ReadTables, sessionId: string): boolean {
  return (
    tx
      .select({ id: t.items.id })
      .from(t.items)
      .where(
        and(
          eq(t.items.sessionId, sessionId),
          eq(t.items.kind, 'user_message'),
          inArray(t.items.delivery, ['queued', 'sending', 'delivered', 'unknown']),
          isNull(t.items.turn),
          eq(t.items.turnUnknown, false),
        ),
      )
      .limit(1)
      .get() !== undefined
  );
}

/**
 * What interrupt says of a session in this state, unhandled: inputsUnhandled. turn: there is a turn an
 * interrupt would end (in a turn, or inputs not handled yet); the others get no command. An Issue's session
 * (policy.statusItems) also has one while it starts (the interrupt goes once it runs, after the inputs queued
 * before it) and while a compaction is taken but not receipted yet (I35), as the old module sent it (决定 28 D7、
 * D8); a Coordinator's has neither.
 */
export function interruptOutcome(
  row: Pick<SessionRow, 'status' | 'turnActive' | 'backgroundTasks' | 'policy' | 'compacting' | 'stopRequested'>,
  unhandled: boolean,
): InterruptResult {
  const issues = row.policy.statusItems === true;
  if (issues && row.status === 'starting' && !row.stopRequested) return 'turn';
  if (row.status !== 'running') return 'not_running';
  if (row.turnActive || unhandled || (issues && row.compacting !== null)) return 'turn';
  return row.backgroundTasks > 0 ? 'background_only' : 'idle';
}

/** There is a turn an interrupt would end: in a turn, or inputs queued or handed over that no turn has handled. */
function interruptible(tx: Tx, t: ReadTables, row: SessionRow): boolean {
  if (row.status !== 'running') return false;
  return interruptOutcome(row, row.turnActive ? false : inputsUnhandled(tx, t, row.id)) === 'turn';
}

/** The session's state; replaying: its old events are being resent, known only where they are taken. */
export function toState(tx: Tx, t: ReadTables, row: SessionRow, replaying: boolean): SessionState {
  return {
    id: row.id,
    owner: row.owner,
    deviceId: row.deviceId,
    cwd: row.cwd,
    agent: row.agent,
    authSource: row.authSource,
    authMismatch: authMismatch(row.provider, row.authSource),
    model: row.model,
    effort: row.effort,
    status: row.status,
    endReason: row.endReason,
    error: row.error,
    endedAt: row.endedAt,
    dead: row.dead,
    runSeq: row.runSeq,
    startedAt: row.startedAt,
    agentSessionId: row.agentSessionId,
    inTurn: row.turnActive,
    turnStartedAt: row.turnStartedAt,
    turnEndedAt: row.turnEndedAt,
    turnCount: row.turnCount,
    lastOutputAt: row.lastOutputAt,
    activity: row.activity,
    activitySince: row.activitySince,
    backgroundTasks: row.backgroundTasks,
    backgroundTaskDetails: row.backgroundTaskDetails,
    contextUsage: toContextUsageView(row.agent, row.contextUsage),
    working: row.status !== 'ended' && row.busySince !== null,
    busySince: row.busySince,
    quietSince: row.quietSince,
    interruptible: interruptible(tx, t, row),
    replaying,
    stopRequested: row.stopRequested,
    lastEnd: row.lastEnd,
    wait: waitOf(row),
    recovering: row.recovering !== null,
    recoveryFailed: row.recoveryFailed,
    usage: row.usage,
    asking: asking(tx, row, t),
    compacting: row.compacting,
    observedModel: row.observedModel,
    observedEffort: row.observedEffort,
    backgroundStop: row.backgroundStop && {
      at: row.backgroundStop.at,
      ...(row.backgroundStop.minutes !== undefined ? { minutes: row.backgroundStop.minutes } : {}),
      tasks: row.backgroundStop.tasks,
    },
    release:
      row.release && row.release.runSeq === row.runSeq && row.status !== 'ended'
        ? { at: row.release.at, cause: row.release.cause ?? 'idle', minutes: row.release.minutes ?? null }
        : null,
  };
}

/** The turn a call made now belongs to: the current one, begun or not. */
export function currentTurn(tx: Tx, t: ReadTables, sessionId: string): number {
  return (readSession(tx, t, sessionId)?.turnCount ?? 0) + 1;
}

function toInput(item: ItemRow): InputState {
  return {
    // Every input has its id: the package writes one with each (input.ts, recovery.ts).
    inputId: item.inputUuid!,
    item: item.id,
    delivery: item.delivery ?? 'queued',
    sentAt: item.sentAt,
    turn: item.turn,
    inferred: item.turnInferred,
    unattributed: item.turnUnknown,
    origin: item.origin,
  };
}

/** An input of the session by its id (D10). */
export function readInput(tx: Tx, t: ReadTables, sessionId: string, inputId: string): InputState | undefined {
  const item = tx
    .select()
    .from(t.items)
    .where(and(eq(t.items.sessionId, sessionId), eq(t.items.inputUuid, inputId), eq(t.items.kind, 'user_message')))
    .get();
  return item && toInput(item);
}

/** The words an input of the session went with, by its id, as they were (clocks-and-recovery.md S1). */
export function readInputText(tx: Tx, t: ReadTables, sessionId: string, inputId: string): string | undefined {
  const item = tx
    .select({ data: t.items.data })
    .from(t.items)
    .where(and(eq(t.items.sessionId, sessionId), eq(t.items.inputUuid, inputId), eq(t.items.kind, 'user_message')))
    .get();
  return item?.data.kind === 'user_message' ? item.data.text : undefined;
}

export function readItem(
  tx: Tx,
  t: ReadTables,
  sessionId: string,
  itemId: number,
  detail: boolean,
): Record<string, unknown> | undefined {
  const row = tx
    .select()
    .from(t.items)
    .where(and(eq(t.items.id, itemId), eq(t.items.sessionId, sessionId)))
    .get();
  return row && toItemView(row, detail);
}

/** As the server's listItems: pages by id, oldest first, and how many turns come before the page. */
export function listItems(tx: Tx, t: ReadTables, sessionId: string, page: ItemsQuery): ItemsPage {
  const limit = page.limit ?? 100;
  const forward = page.after !== undefined;
  const cursor =
    page.after !== undefined
      ? gt(t.items.id, page.after)
      : page.before !== undefined
        ? lt(t.items.id, page.before)
        : undefined;
  const rows = tx
    .select()
    .from(t.items)
    .where(
      and(
        eq(t.items.sessionId, sessionId),
        cursor,
        page.upToTurn !== undefined ? and(isNotNull(t.items.turn), lte(t.items.turn, page.upToTurn)) : undefined,
      ),
    )
    .orderBy(forward ? asc(t.items.id) : desc(t.items.id))
    .limit(limit + 1)
    .all();
  const items = rows.slice(0, limit);
  if (!forward) items.reverse();
  return {
    items: items.map((row) => toItemView(row, page.detail ?? false)),
    hasMore: rows.length > limit,
    turnsBefore: turnsBefore(tx, t, sessionId, items[0]?.id),
  };
}

/** The server's TURN_ENDING_KINDS and NOT_CONTENT_KINDS (service.ts): the web counts turns by them. */
const TURN_ENDING_KINDS = ['turn_end', 'session_ended', 'session_interrupted'];
const NOT_CONTENT_KINDS = ['session_started', 'interrupt', 'background_stopped', 'context_cleared', 'compaction'];

/** The server's turnsBefore over this package's items. */
function turnsBefore(tx: Tx, t: ReadTables, sessionId: string, firstId: number | undefined): number {
  if (firstId === undefined) return 0;
  const firstContent =
    tx
      .select({ id: min(t.items.id) })
      .from(t.items)
      .where(
        and(
          eq(t.items.sessionId, sessionId),
          gte(t.items.id, firstId),
          notInArray(t.items.kind, [...TURN_ENDING_KINDS, ...NOT_CONTENT_KINDS]),
        ),
      )
      .get()?.id ?? undefined;
  const held = tx
    .select({
      kind: t.items.kind,
      previous: sql<string | null>`lag(${t.items.kind}) over (order by ${t.items.id})`.as('previous'),
    })
    .from(t.items)
    .where(
      and(
        eq(t.items.sessionId, sessionId),
        firstContent === undefined ? undefined : lt(t.items.id, firstContent),
        notInArray(t.items.kind, NOT_CONTENT_KINDS),
      ),
    )
    .as('held');
  const row = tx
    .select({ turns: count() })
    .from(held)
    .where(
      and(
        inArray(held.kind, TURN_ENDING_KINDS),
        isNotNull(held.previous),
        notInArray(held.previous, TURN_ENDING_KINDS),
      ),
    )
    .get();
  return row?.turns ?? 0;
}
