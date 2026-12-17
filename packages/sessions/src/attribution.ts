import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { inputIdOf, setDelivery } from './context.ts';
import type { Tx } from './host.ts';
import { moveEvent } from './outbox.ts';
import { asItems, asOutbox, type SessionRow } from './schema.ts';

// An input's two separate facts (kb/plans/coordinator/sessions-package.md「送达状态」「这个回合处理了哪几条输入」):
// whether the harness took it, and which turn handled it. A native message that mentions an input's
// id proves it was taken; only a turn's end tells which turn handled it, by its list or, without one,
// by inference. An input is attributed once.

/** The inputs a native message mentions were taken: sending and unknown become delivered; an unclaimed input_unknown of theirs is void. */
export function markTaken(tx: Tx, sessionId: string, uuids: string[], now: string): number[] {
  if (uuids.length === 0) return [];
  const rows = tx
    .select()
    .from(asItems)
    .where(
      and(
        eq(asItems.sessionId, sessionId),
        inArray(asItems.inputUuid, uuids),
        inArray(asItems.delivery, ['sending', 'unknown']),
      ),
    )
    .all();
  for (const row of rows) {
    setDelivery(tx, row, 'delivered', now);
    voidUnknown(tx, sessionId, row.id);
  }
  return rows.map((row) => row.id);
}

/** The input_unknown of an input that turned out delivered, unless its user took it already. */
function voidUnknown(tx: Tx, sessionId: string, itemId: number): void {
  const event = tx
    .select({ id: asOutbox.id })
    .from(asOutbox)
    .where(
      and(
        eq(asOutbox.sessionId, sessionId),
        eq(asOutbox.kind, 'input_unknown'),
        eq(asOutbox.dedupeKey, `item:${itemId}`),
      ),
    )
    .get();
  if (event) moveEvent(tx, event.id, ['waiting', 'ready'], 'void');
}

/**
 * A run ends: the inputs it handed to its harness that no turn handled are nobody's from now on (review
 * cb-p4-rv R1), as with an inference that cannot tell. The next run's harness does not handle them (F7)
 * and does not list them; the end lists them as handed (lastEnd.handed). Left open, they would hold the
 * session at work for good, and be candidates of a later turn's inference.
 */
export function closeHanded(tx: Tx, sessionId: string, now: string): number[] {
  const open = tx
    .select({ id: asItems.id })
    .from(asItems)
    .where(
      and(
        eq(asItems.sessionId, sessionId),
        eq(asItems.kind, 'user_message'),
        inArray(asItems.delivery, ['sending', 'delivered', 'unknown']),
        isNull(asItems.turn),
        eq(asItems.turnUnknown, false),
      ),
    )
    .all()
    .map((item) => item.id);
  if (open.length)
    tx.update(asItems).set({ turnUnknown: true, updatedAt: now }).where(inArray(asItems.id, open)).run();
  return open;
}

/** For the turn_ended event, by the inputs' ids (D10); changed: the items it changed, by number, for the screens. */
export interface Attribution {
  inputs: string[];
  inferred: string[];
  unattributed: string[];
  changed: number[];
}

/**
 * The inputs the turn that ends now handled. handled: the ids its end lists; undefined when it lists
 * none, and then the one candidate there is, if exactly one: an input handed to the harness that no
 * turn has. Two or more are nobody's from now on, a later list that names one of them included. An
 * interrupted turn takes none of the inputs that were sent after the interrupt.
 */
export function attribute(tx: Tx, row: SessionRow, handled: string[] | undefined, now: string): Attribution {
  const turn = row.turnCount + 1;
  const open = and(
    eq(asItems.sessionId, row.id),
    eq(asItems.kind, 'user_message'),
    isNull(asItems.turn),
    eq(asItems.turnUnknown, false),
  );
  if (handled !== undefined) {
    const listed = handled.length
      ? tx
          .select()
          .from(asItems)
          .where(and(open, inArray(asItems.inputUuid, handled)))
          .orderBy(asc(asItems.ord))
          .all()
      : [];
    for (const item of listed) {
      tx.update(asItems)
        .set({ turn, turnInferred: false, updatedAt: now })
        .where(eq(asItems.id, item.id))
        .run();
      if (item.delivery !== 'delivered') setDelivery(tx, { ...item, turn }, 'delivered', now);
    }
    return { inputs: listed.map(inputIdOf), inferred: [], unattributed: [], changed: listed.map((item) => item.id) };
  }
  const interrupted = row.interruptTurn === turn && row.interruptAfter !== null ? row.interruptAfter : undefined;
  const candidates = tx
    .select()
    .from(asItems)
    .where(and(open, inArray(asItems.delivery, ['sending', 'delivered', 'unknown'])))
    .orderBy(asc(asItems.ord))
    .all()
    .filter((item) => interrupted === undefined || item.ord! <= interrupted);
  if (candidates.length === 1) {
    const [only] = candidates;
    tx.update(asItems).set({ turn, turnInferred: true, updatedAt: now }).where(eq(asItems.id, only!.id)).run();
    return { inputs: [inputIdOf(only!)], inferred: [inputIdOf(only!)], unattributed: [], changed: [only!.id] };
  }
  for (const item of candidates)
    tx.update(asItems).set({ turnUnknown: true, updatedAt: now }).where(eq(asItems.id, item.id)).run();
  return {
    inputs: [],
    inferred: [],
    unattributed: candidates.map(inputIdOf),
    changed: candidates.map((item) => item.id),
  };
}
