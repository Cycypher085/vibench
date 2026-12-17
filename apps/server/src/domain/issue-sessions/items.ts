import { runStatus } from './runs.ts';
import { type SQL, and, asc, count, desc, eq, gt, gte, inArray, isNotNull, lt, min, notInArray, sql } from 'drizzle-orm';
import type { ItemPage } from '@vibench/http';
import { asReplicaItems, asReplicaSync } from '@vibench/sessions';
import type { Tx } from '../../db/client.ts';
import { sessionItems, sessions } from '../../db/schema.ts';
import { notFound } from '../../errors.ts';
import { findRequest, requestRow, requireItem, requireSession } from '../queries.ts';
import type { ItemData, ItemKind } from '@vibench/sessions';
import { type ItemDetailView, type ItemView, type SessionItemRow, isEnded, toItemDetailView, toItemView } from '../views.ts';
import { factsOf, onDevice } from './facts.ts';
import { withPlan } from './plans.ts';

// Where a session's items are, and the reads of them the web asks for. Unlike the reads of the old
// session module these repair nothing as they read. A session on @vibench/sessions (a row in as_replica_sync)
// keeps its items in the replica, as_replica_items; any other in session_items.
//
// The two tables share the columns the readers ask for, named alike (id, sessionId, seq, kind, toolUseId,
// requestId, data, detail, createdAt, updatedAt). Two differences: the replica has no issueItemVersionId (a plan
// is joined by (sessionId, requestId), plans.ts), and a user message's delivery and origin are columns there, not
// in data (its data.delivery is what it was when written). A whole row read from either goes through itemRow; a
// query that reads data alone takes itemData, and one that asks about a message's delivery or origin deliveryOf
// and originOf.

export type ItemTable = typeof sessionItems;

/** The replica's items under the old table's type: only the shared columns are read through it. */
const REPLICA = asReplicaItems as unknown as ItemTable;
type ReplicaItemRow = typeof asReplicaItems.$inferSelect;

/** The table that holds the session's items; the columns both kinds of session have are named alike. */
/**
 * A session on the device has a request still waiting, as its replica has it. plans false: a plan does not count (the
 * device's withdraw keeps plans waiting on purpose, a native one only detached: review rl-p6-rev8 S4).
 */
export function hasPendingRequest(tx: Tx, sessionId: string, { plans = true }: { plans?: boolean } = {}): boolean {
  const row = tx
    .select({ id: asReplicaItems.id })
    .from(asReplicaItems)
    .where(
      and(
        eq(asReplicaItems.sessionId, sessionId),
        eq(asReplicaItems.kind, 'request'),
        sql`json_extract(${asReplicaItems.data}, '$.state') = 'pending'`,
        plans ? undefined : sql`coalesce(json_extract(${asReplicaItems.data}, '$.request.kind'), '') <> 'plan'`,
      ),
    )
    .get();
  return row !== undefined;
}

export function itemTable(tx: Tx, sessionId: string): ItemTable {
  return onDevice(tx, sessionId) ? REPLICA : sessionItems;
}

/** Whether the table is the replica's: its rows go through itemRow before they are read whole. */
export function isReplicaTable(table: ItemTable): boolean {
  return table === REPLICA;
}

/** The sessions by the table that holds their items, for a query over several of them. */
export function itemTablesOf(tx: Tx, sessionIds: string[]): { table: ItemTable; sessionIds: string[] }[] {
  if (!sessionIds.length) return [];
  const replica = new Set(
    tx
      .select({ id: asReplicaSync.sessionId })
      .from(asReplicaSync)
      .where(inArray(asReplicaSync.sessionId, sessionIds))
      .all()
      .map((row) => row.id),
  );
  const own = sessionIds.filter((id) => !replica.has(id));
  return [
    ...(own.length ? [{ table: sessionItems, sessionIds: own }] : []),
    ...(replica.size ? [{ table: REPLICA, sessionIds: [...replica] }] : []),
  ];
}

/** A row read whole from the table, as session_items has it: what toItemView and the readers take. */
export function itemRow(table: ItemTable, row: SessionItemRow): SessionItemRow {
  if (table !== REPLICA) return row;
  const replica = row as unknown as ReplicaItemRow;
  return {
    id: replica.id,
    sessionId: replica.sessionId,
    seq: replica.seq,
    kind: replica.kind,
    toolUseId: replica.toolUseId,
    requestId: replica.requestId,
    data: messageData(replica.data, replica.delivery, replica.origin),
    detail: replica.detail,
    issueItemVersionId: null,
    createdAt: replica.createdAt,
    updatedAt: replica.updatedAt,
  };
}

/** itemRow of a row that may not be there. */
export function itemRowOf(table: ItemTable, row: SessionItemRow | undefined): SessionItemRow | undefined {
  return row && itemRow(table, row);
}

/** A replica's user message with its delivery and origin where session_items keeps them; any other data as it is. */
function messageData(data: ItemData, delivery: ReplicaItemRow['delivery'], origin: string | null): ItemData {
  if (data.kind !== 'user_message') return data;
  return {
    ...data,
    delivery: delivery === 'queued' || delivery === 'sending' || delivery === null ? 'pending' : delivery,
    ...(origin !== null ? { origin: origin as Extract<ItemData, { kind: 'user_message' }>['origin'] } : {}),
  };
}

/** The item's data in a query that reads it alone (no whole row): a user message's with its delivery and origin. */
export function itemData(table: ItemTable): SQL<ItemData> {
  if (table !== REPLICA) return sql<string>`${table.data}`.mapWith((value: string) => JSON.parse(value) as ItemData);
  return sql<string>`json_object('data', json(${asReplicaItems.data}), 'delivery', ${asReplicaItems.delivery}, 'origin', ${asReplicaItems.origin})`.mapWith(
    (value: string) => {
      const { data, delivery, origin } = JSON.parse(value) as { data: ItemData; delivery: ReplicaItemRow['delivery']; origin: string | null };
      return messageData(data, delivery, origin);
    },
  );
}

/** A user message's delivery in SQL: 'pending', 'delivered', 'failed' or 'unknown', as session_items has it. */
export function deliveryOf(table: ItemTable): SQL<string> {
  if (table !== REPLICA) return sql<string>`json_extract(${table.data}, '$.delivery')`;
  return sql<string>`(CASE WHEN ${asReplicaItems.delivery} IN ('queued', 'sending') THEN 'pending' ELSE ${asReplicaItems.delivery} END)`;
}

/** A user message's origin in SQL; null for the user's own. */
export function originOf(table: ItemTable): SQL<string | null> {
  if (table !== REPLICA) return sql<string | null>`json_extract(${table.data}, '$.origin')`;
  return sql<string | null>`${asReplicaItems.origin}`;
}

/** A page of the timeline. Without a cursor, the newest one. */
export interface Page {
  after?: number;
  before?: number;
  limit: number;
}

/**
 * An item as it reads: a plan's request with its version on it (plans.ts); a question or permission request that
 * still waits reads cancelled when nothing can answer it any more (closed, isClosed): as the old ones of a dead
 * session are written at the switch (问题 3), and as the old way wrote those of an ended Issue.
 */
export function asRead(tx: Tx, item: ItemView, closed: boolean): ItemView {
  if (item.kind !== 'request') return item;
  if (item.request.kind === 'plan') return withPlan(tx, item);
  return closed && item.state === 'pending' ? { ...item, state: 'cancelled' } : item;
}

/**
 * Whether nothing can answer the session's questions and permission requests: it is on a device that has it no more
 * (facts.ts readOnly 'dead'), or its Issue has ended. The device keeps them pending, so reopening the Issue reads
 * them pending again, where the old way wrote them cancelled for good (决定 25(f)).
 */
export function isClosed(tx: Tx, sessionId: string): boolean {
  const session = tx.select().from(sessions).where(eq(sessions.id, sessionId)).get();
  if (!session) return false;
  const issue = session.issueId === null ? undefined : runStatus(tx, session.issueId);
  return (issue !== undefined && isEnded(issue)) || factsOf(tx, session).readOnly === 'dead';
}

export function listItems(tx: Tx, sessionId: string, page: Page): ItemPage {
  requireSession(tx, sessionId);
  const table = itemTable(tx, sessionId);
  const forward = page.after !== undefined;
  const cursor = forward
    ? gt(table.id, page.after!)
    : page.before !== undefined
      ? lt(table.id, page.before)
      : undefined;
  const rows = tx
    .select()
    .from(table)
    .where(and(eq(table.sessionId, sessionId), cursor))
    .orderBy(forward ? asc(table.id) : desc(table.id))
    .limit(page.limit + 1)
    .all();
  const closed = isClosed(tx, sessionId);
  const items = rows.slice(0, page.limit).map((row) => asRead(tx, toItemView(itemRow(table, row)), closed));
  if (!forward) items.reverse();
  return { items, hasMore: rows.length > page.limit, turnsBefore: turnsBefore(tx, sessionId, items[0]?.id) };
}

export function getItem(tx: Tx, sessionId: string, itemId: number): ItemDetailView {
  requireSession(tx, sessionId);
  const row = requireItem(tx, sessionId, itemId);
  return { ...asRead(tx, toItemView(row), isClosed(tx, sessionId)), detail: toItemDetailView(row).detail };
}

/** The item of a request: a question, or a request to leave plan mode. */
export function getRequest(tx: Tx, sessionId: string, requestId: string): ItemView {
  requireSession(tx, sessionId);
  const row = requestRow(findRequest(tx, sessionId, requestId));
  if (!row) throw notFound('请求');
  return asRead(tx, toItemView(row), isClosed(tx, sessionId));
}

/**
 * The kinds of item that end a block: the web begins a new block after each of them (`endsBlock` in
 * apps/web/src/lib/timeline.ts). A kind added to one goes into the other too, or the turn numbers the
 * web shows drift.
 */
const TURN_ENDING_KINDS = ['turn_end', 'session_ended', 'session_interrupted'] satisfies ItemKind[];

/**
 * Besides the ends, the kinds of item that are no turn's content: the session getting ready, the
 * user's interrupt, which can come when claude is idle, and the server stopping background tasks,
 * which it does once the turn is over. A block holding nothing else is not a turn and takes no
 * number. The web keeps the same rule (`isTurn` in apps/web/src/lib/turns.ts).
 */
const NOT_CONTENT_KINDS = [
  'session_started',
  'interrupt',
  'background_stopped',
  'context_cleared',
  'compaction',
] satisfies ItemKind[];

/**
 * How many turns of the session come before the first one a page from this item on holds content
 * of: the blocks with content that end before that content. 0 for an empty page. A page that
 * begins with what is left of a turn after its last message or step (an interrupt, its end) shows
 * nothing else of it, and the web draws that as lines; the turn is counted here, so that the turns
 * after it keep their numbers.
 */
function turnsBefore(tx: Tx, sessionId: string, firstId: number | undefined): number {
  if (firstId === undefined) return 0;
  const table = itemTable(tx, sessionId);
  const firstContent =
    tx
      .select({ id: min(table.id) })
      .from(table)
      .where(
        and(
          eq(table.sessionId, sessionId),
          gte(table.id, firstId),
          notInArray(table.kind, [...TURN_ENDING_KINDS, ...NOT_CONTENT_KINDS]),
        ),
      )
      .get()?.id ?? undefined;
  // Leaving out the items that are neither content nor an end, a block holds content when the item
  // before its end is not an end too.
  const held = tx
    .select({
      kind: table.kind,
      previous: sql<string | null>`lag(${table.kind}) over (order by ${table.id})`.as('previous'),
    })
    .from(table)
    .where(
      and(
        eq(table.sessionId, sessionId),
        firstContent === undefined ? undefined : lt(table.id, firstContent),
        notInArray(table.kind, NOT_CONTENT_KINDS),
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
