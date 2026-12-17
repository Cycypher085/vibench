import { and, asc, eq, inArray, lte } from 'drizzle-orm';
import type { Ctx } from './context.ts';
import type { Tx } from './host.ts';
import { asOutbox, type OutboxRow } from './schema.ts';
import type { OutboxKind, OutboxState, SessionsEvent } from './types.ts';

// The events the package hands to its users, written in the transaction of what caused them (K20).
// A user takes one in its own transaction: consume first, then its own writes, so that each is
// handled exactly once whatever restarts. Per session only the oldest open one (waiting or ready) is
// looked at: a later one waits until it is consumed or void.

/** The body of an event: what is not a column. */
type Body<Kind extends OutboxKind> = Omit<
  Extract<SessionsEvent, { kind: Kind }>,
  'id' | 'sessionId' | 'owner' | 'kind'
>;

export function writeEvent<Kind extends OutboxKind>(
  tx: Tx,
  session: { id: string; owner: string },
  kind: Kind,
  dedupeKey: string,
  body: Body<Kind>,
  now: string,
  hold?: { until: string },
): number | undefined {
  return tx
    .insert(asOutbox)
    .values({
      sessionId: session.id,
      owner: session.owner,
      kind,
      payload: body as Record<string, unknown>,
      dedupeKey,
      state: hold ? 'waiting' : 'ready',
      holdUntil: hold?.until ?? null,
      createdAt: now,
    })
    .onConflictDoNothing()
    .returning({ id: asOutbox.id })
    .get()?.id;
}

function toEvent(row: OutboxRow): SessionsEvent {
  return { ...row.payload, id: row.id, sessionId: row.sessionId, owner: row.owner, kind: row.kind } as SessionsEvent;
}

/** Changes an event's state if it is still in one of `from`; whether it did. */
export function moveEvent(
  tx: Tx,
  id: number,
  from: OutboxState[],
  to: OutboxState,
  payload?: Record<string, unknown>,
): boolean {
  return (
    tx
      .update(asOutbox)
      .set({ state: to, ...(payload ? { payload } : {}) })
      .where(and(eq(asOutbox.id, id), inArray(asOutbox.state, from)))
      .returning({ id: asOutbox.id })
      .get() !== undefined
  );
}

/** consume(tx, id): ready → consumed; false when it is not ready (handled already, or void). */
export function consume(tx: Tx, id: number): boolean {
  return moveEvent(tx, id, ['ready'], 'consumed');
}

export function eventsOf(tx: Tx, sessionId: string, kind: OutboxKind, states: OutboxState[]): OutboxRow[] {
  return tx
    .select()
    .from(asOutbox)
    .where(and(eq(asOutbox.sessionId, sessionId), eq(asOutbox.kind, kind), inArray(asOutbox.state, states)))
    .orderBy(asc(asOutbox.id))
    .all();
}

export function waitingDue(tx: Tx, now: string): OutboxRow[] {
  return tx
    .select()
    .from(asOutbox)
    .where(and(eq(asOutbox.state, 'waiting'), lte(asOutbox.holdUntil, now)))
    .orderBy(asc(asOutbox.id))
    .all();
}

/** The handler of every owner without one of its own (sessions-on-device.md: the device's sync). */
export const ANY_OWNER = '*';

/**
 * Hands each session's oldest open event to its owner's handler (or to the one of every owner), while they
 * are consumed. A handler that throws or does not consume ends its session's round: the next tick, or the
 * consume that comes later (the device's sync consumes once the server acknowledged), goes on. Other
 * sessions go on.
 */
export function deliver(ctx: Ctx): void {
  if (ctx.closed) return;
  const db = ctx.host.db;
  const open = db
    .select()
    .from(asOutbox)
    .where(inArray(asOutbox.state, ['waiting', 'ready']))
    .orderBy(asc(asOutbox.id))
    .all();
  const firsts = new Map<string, OutboxRow>();
  for (const row of open) if (!firsts.has(row.sessionId)) firsts.set(row.sessionId, row);
  for (const first of firsts.values()) {
    let row: OutboxRow | undefined = first;
    while (row && row.state === 'ready' && !ctx.closed) {
      const handler = ctx.handlers.get(row.owner) ?? ctx.handlers.get(ANY_OWNER);
      if (!handler) break;
      ctx.delivering = true;
      try {
        handler(toEvent(row));
      } catch (error) {
        // The device's sync is the handler there: its failure is its store's (SessionsHost.onFailure).
        if (ctx.host.onFailure) return ctx.host.onFailure(error);
        ctx.log.warn('a sessions event handler failed', { sessionId: row.sessionId, id: row.id, error: String(error) });
        break;
      } finally {
        ctx.delivering = false;
      }
      const after = db.select({ state: asOutbox.state }).from(asOutbox).where(eq(asOutbox.id, row.id)).get();
      if (after?.state === 'ready' || after?.state === 'waiting') break;
      row = db
        .select()
        .from(asOutbox)
        .where(and(eq(asOutbox.sessionId, row.sessionId), inArray(asOutbox.state, ['waiting', 'ready'])))
        .orderBy(asc(asOutbox.id))
        .limit(1)
        .get();
    }
  }
}
