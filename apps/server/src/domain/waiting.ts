import { and, eq, gt, inArray, isNotNull, sql } from 'drizzle-orm';
import type { Tx } from '../db/client.ts';
import { factsOfMany, type SessionFacts } from './issue-sessions/facts.ts';
import { type ItemTable, deliveryOf, isReplicaTable, itemTable, itemTablesOf, originOf } from './issue-sessions/items.ts';
import { plansStillWaiting, wasRemoved } from './issue-sessions/plans.ts';
import type { ItemData } from '@vibench/sessions';
import type { WaitingForUser } from '@vibench/http';
import type { SessionItemRow, SessionRow } from './views.ts';

/**
 * The kinds of item that show a session going on. A literal list, which matches the partial index on
 * session_items (session_items_continuation) also when the session IDs are parameters.
 */
const goingOn = (items: ItemTable) => sql`${items.kind} IN ('user_message', 'session_started', 'session_interrupted', 'session_ended')`;

export function isBlockingRequest(data: ItemData): boolean {
  if (data.kind !== 'request') return false;
  const request = data.request;
  return request.kind !== 'question' || (request.questions?.some(question => question.isBlocking) ?? true);
}

/**
 * Only pending requests cross the DB boundary. The statements it takes do not grow with the sessions (review rl-p6-rev8
 * B3), save one lookup for each plan no process waits on (continuedPlans). facts: the sessions' facts, when the caller
 * read them already (factsOfMany).
 */
export class SessionWaiting extends Map<string, WaitingForUser> {
  readonly questions = new Map<string, string>();
}

export function waitingForSessions(tx: Tx, sessions: SessionRow[], facts?: Map<string, SessionFacts>): SessionWaiting {
  const result = new SessionWaiting();
  if (!sessions.length) return result;
  const byId = new Map(sessions.map(session => [session.id, session]));
  const tables = itemTablesOf(tx, [...byId.keys()]);
  // A session on the device: the server does not write its timeline, a plan's request reads with its version on it.
  const onDevice = new Set(tables.flatMap(({ table, sessionIds }) => isReplicaTable(table) ? sessionIds : []));
  const rows = tables.flatMap(({ table, sessionIds }) => tx.select({
    id: table.id, sessionId: table.sessionId, seq: table.seq, requestId: table.requestId,
    // Avoid returning plan text, raw tool input, or the user's saved answer in list projections.
    // The input left out stands as {}.
    data: sql<string>`json_remove(${table.data}, '$.input', '$.request.plan', '$.answer', '$.submission')`.mapWith((value: string) => ({ ...JSON.parse(value), input: {} }) as ItemData),
  }).from(table).where(and(
    inArray(table.sessionId, sessionIds), isNotNull(table.requestId),
    eq(table.kind, 'request'), sql`json_extract(${table.data}, '$.state') = 'pending'`,
  )).all());
  const continued = continuedPlans(tx, rows);
  const withRows = [...new Set(rows.map(row => row.sessionId))].map(id => byId.get(id)!);
  const factsById = facts ?? factsOfMany(tx, withRows);
  const stillWaits = plansStillWaiting(tx, rows.filter(row => onDevice.has(row.sessionId)).map(row => ({ sessionId: row.sessionId, data: row.data as never })));
  const latestQuestion = new Map<string, number>();
  const rank = { question: 3, plan: 2, other: 1 };
  for (const row of rows) {
    const data = row.data;
    const session = byId.get(row.sessionId)!;
    const facts = factsById.get(session.id)!;
    if (data.kind !== 'request' || !isBlockingRequest(data)) continue;
    // A read-only session's question or permission request: nothing can answer it (items.ts asRead reads a dead
    // session's cancelled; the switch's migration cancelled those of the sessions from before it).
    if (facts.readOnly !== null && data.request.kind !== 'plan') continue;
    if (onDevice.has(row.sessionId) && !stillWaits(row.sessionId, data)) continue;
    // A session from before the device engine: its rows are read only, a plan the user deleted is told by its mark (审阅组 5 B2).
    if (!onDevice.has(row.sessionId) && row.requestId !== null && wasRemoved(tx, row.sessionId, row.requestId)) continue;
    if (continued.has(continuedKey(row))) continue;
    // A plan no process waits on waits for the user whatever became of its session.
    if (!data.detached && !isUnattachedPlan(data) && facts.status !== 'running' && facts.status !== 'starting') continue;
    // Its tool call went away with the process: there is nothing left to decide.
    if (data.detached && data.request.kind === 'permission') continue;
    const kind = data.request.kind;
    const waiting = kind === 'question' || kind === 'plan' ? kind : 'other';
    if (waiting === 'question' && row.requestId !== null && row.id > (latestQuestion.get(session.id) ?? -1)) {
      latestQuestion.set(session.id, row.id);
      result.questions.set(session.id, row.requestId);
    }
    const previous = result.get(session.id);
    if (!previous || rank[waiting] > rank[previous]) result.set(session.id, waiting);
  }
  return result;
}

/** A plan no process waits on: the Reporter's, one Codex wrote in plan mode, or a detached one. */
export function isUnattachedPlan(data: ItemData): boolean {
  return data.kind === 'request' && data.request.kind === 'plan' && (!data.request.native || data.detached === true);
}

/**
 * Of the pending requests given, the plans no process waits on that their session went on from: a
 * message to it came later (kb/plans/2026-11-11-plan-as-issue-data.md). The plan still waits for the
 * user's review, its session no more. One indexed lookup for each such plan. Each by continuedKey: the numbers of
 * items repeat between sessions (审阅组 5 B2).
 */
export function continuedPlans(tx: Tx, rows: Pick<SessionItemRow, 'id' | 'sessionId' | 'data'>[]): Set<string> {
  const continued = new Set<string>();
  for (const row of rows) {
    if (!isUnattachedPlan(row.data)) continue;
    const table = itemTable(tx, row.sessionId);
    const later = tx.select({ id: table.id }).from(table).where(and(
      eq(table.sessionId, row.sessionId), gt(table.id, row.id), goingOn(table), eq(table.kind, 'user_message'),
      sql`coalesce(${originOf(table)}, '') <> 'plan_review'`,
      sql`${deliveryOf(table)} <> 'failed'`,
    )).limit(1).get();
    if (later) continued.add(continuedKey(row));
  }
  return continued;
}

/** An item of continuedPlans: its session and number. */
export function continuedKey(row: Pick<SessionItemRow, 'id' | 'sessionId'>): string {
  return `${row.sessionId}/${row.id}`;
}
