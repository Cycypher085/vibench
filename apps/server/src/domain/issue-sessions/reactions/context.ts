import type { ActivityDataByKind, WaitingForUser } from '@vibench/http';
import { and, desc, eq, inArray, lt, or, sql } from 'drizzle-orm';
import type { WebEvent } from '../../../bus.ts';
import type { Tx } from '../../../db/client.ts';
import { type ActivityKind, type AttentionReason } from '../../../db/schema.ts';
import { pointAt, unboundStart, recordActivity } from '../activities.ts';
import { raiseAttention } from '../attention.ts';
import { runOf, setRunStatus } from '../runs.ts';
import type { ItemData } from '@vibench/sessions';
import type { IssueRow, SessionItemRow, SessionRow } from '../../views.ts';
import { waitingForSessions } from '../../waiting.ts';
import { type ItemTable, itemRowOf, itemTable } from '../items.ts';

// What every reaction to an event of an Issue's session works with (kb/plans/2026-12-07-runtime-layering/
// issue-on-sessions.md「逻辑变动」6BC「事件到业务反应的对应」). A reaction runs in the event's transaction, after the
// event is consumed; what it changes it pushes through webEvents once that commits, and what is to happen outside
// the transaction (a report, a look at git) it asks for in after. The session is the one of the server's own
// records (sessions), never what the event says it belongs to (第 4 张表).

/** What a reaction asks for once its transaction has committed. */
export interface After {
  /** The Reporter begins on the session (reporter.begin). */
  report?: boolean;
  /** The issue's worktree is looked at (worktrees.queueObserve). */
  observe?: boolean;
  /** The master's task branch is looked at for the session (probeDelivery). */
  /** The settlement of the merge session's report goes on (settleMerge): the report's id. */
  settleMerge?: string;
}

export interface Reaction {
  tx: Tx;
  session: SessionRow;
  issue: IssueRow;
  timestamp: string;
  /** The issue's main session: only it changes the issue's status and attention. */
  current: boolean;
  /** The issue has ended or is being ended: its sessions' events only add history. */
  quiet: boolean;
  webEvents: WebEvent[];
  after: After;
  /** Whether an input of the session waits to go to the device (the proxy's pendingInputs): it is not on the timeline yet. */
  inputWaiting(): boolean;
}

/** Records an activity of the session; returns its id. */
export function record<K extends ActivityKind>(
  r: Reaction,
  kind: K,
  data: ActivityDataByKind[K],
  sessionItemId?: number,
): string {
  const activity = recordActivity(
    r.tx,
    {
      issueId: r.session.issueId,
      sessionId: r.session.id,
      ...(sessionItemId !== undefined ? { sessionItemId } : {}),
      kind,
      data,
    },
    r.timestamp,
  );
  r.webEvents.push(...activity.webEvents);
  return activity.id;
}

/** Raises the issue's attention: only for the main session of an issue that goes on. */
export function raise(r: Reaction, reason: AttentionReason, activityId?: string, note?: string): void {
  if (!r.current || r.quiet) return;
  r.webEvents.push(
    ...raiseAttention(
      r.tx,
      r.session.issueId,
      reason,
      { activityId, ...(note !== undefined ? { note } : {}) },
      r.timestamp,
    ),
  );
}

/** Changes the issue's status: only for the main session of an issue that goes on. */
export function setStatus(r: Reaction, status: 'running' | 'error' | 'usage_limited', errorText: string | null): void {
  if (!r.current || r.quiet) return;
  r.webEvents.push(...setRunStatus(r.tx, r.session.issueId, { status, errorText }, r.timestamp));
}

/** What the session waits for its user with now. */
/**
 * The start's activity (session_started, plan_executed) points at the message it began with, as the old module's
 * did from the launch: here the device writes that item, so the latest start of the session not pointing anywhere yet
 * takes the session's latest message once the device has it (its start, its retry's fresh input; B5 交给协调者 5).
 */
export function anchorStart(r: Reaction): void {
  const activity = unboundStart(r.tx, r.session.id);
  if (!activity) return;
  const message = latestItem(r, ['user_message']);
  if (!message) return;
  r.webEvents.push(...pointAt(r.tx, activity.id, message.id, r.timestamp));
}

export function waitingOf(r: Reaction): WaitingForUser {
  return waitingForSessions(r.tx, [r.session]).get(r.session.id) ?? null;
}

/** The issue as it is now in the transaction. */
export function issueNow(r: Reaction): IssueRow {
  return runOf(r.tx, r.session.issueId);
}

function table(r: Reaction): ItemTable {
  return itemTable(r.tx, r.session.id);
}

/** The newest item of the session of one of these kinds, read whole. */
export function latestItem(r: Reaction, kinds: ItemData['kind'][]): SessionItemRow | undefined {
  const items = table(r);
  return itemRowOf(
    items,
    r.tx
      .select()
      .from(items)
      .where(and(eq(items.sessionId, r.session.id), inArray(items.kind, kinds)))
      .orderBy(desc(items.id))
      .limit(1)
      .get(),
  );
}

/** The item of a number on the session's timeline. */
export function itemOf(r: Reaction, id: number): SessionItemRow | undefined {
  const items = table(r);
  return itemRowOf(
    items,
    r.tx
      .select()
      .from(items)
      .where(and(eq(items.sessionId, r.session.id), eq(items.id, id)))
      .get(),
  );
}

/** The issue's error: its status with the raw text, an error activity and attention (finishLaunch, ingest.ts). */
export function failed(r: Reaction, text: string, sessionItemId?: number): void {
  setStatus(r, 'error', text);
  raise(r, 'error', record(r, 'error', { text }, sessionItemId));
}

/** The raw text of the device's error, as the old module showed it (errors.ts errorText). */
export function errorTextOf(error: { message?: string; detail?: string } | null, fallback: string): string {
  return error?.detail ?? error?.message ?? fallback;
}

/**
 * The text a turn ended with, before its end: a plan leaves its text in the turn's reply, a question shows it
 * itself (activity-events.ts replyOfTurn).
 */
export function replyBefore(r: Reaction, endId: number): SessionItemRow | undefined {
  const items = table(r);
  return itemRowOf(
    items,
    r.tx
      .select()
      .from(items)
      .where(
        and(
          eq(items.sessionId, r.session.id),
          lt(items.id, endId),
          or(
            inArray(items.kind, ['assistant_text', 'turn_end', 'session_ended', 'session_interrupted']),
            and(eq(items.kind, 'request'), sql`json_extract(${items.data}, '$.request.kind') = 'question'`),
          ),
        ),
      )
      .orderBy(desc(items.id))
      .limit(1)
      .get(),
  );
}
