import { and, asc, eq, inArray, isNotNull, isNull, lt, ne, or } from 'drizzle-orm';
import { replyLookupKey } from '../files/reply-files.ts';
import { waitingEntry } from '../entries.ts';
import type { Ctx } from '../context.ts';
import type { Tx } from '../host.ts';
import { crdEntries, type EntryRow } from '../schema.ts';
import { insertEntry, type NewEntry, updateCoordinator } from '../store.ts';

// The Thread (kb/docs/coordinator/foundation/08-thread.md): written only through appendEntry, read in seq order.

/**
 * Writes an entry in the caller's transaction, with the next seq, and registers a look (K11). Every
 * part of the package that puts something on the Thread comes here.
 */
export function appendEntry(ctx: Ctx, tx: Tx, coordinatorId: string, entry: NewEntry): number {
  const seq = insertEntry(tx, coordinatorId, entry);
  updateCoordinator(tx, coordinatorId, { updatedAt: ctx.now() });
  ctx.kick(coordinatorId);
  return seq;
}

/** Shared by delivery and host reads, including info entries that do not wake the Router. */
export function pendingPredicate(coordinatorId: string) {
  return and(
    eq(crdEntries.coordinatorId, coordinatorId),
    isNull(crdEntries.inBatch),
    isNotNull(crdEntries.expects),
    // Dropped words are never sent (9b): they do not hold the watermark or count as pending.
    or(isNull(crdEntries.held), ne(crdEntries.held, 'dropped')),
  );
}

export interface Pending {
  /** The entries for the next batch: the earliest not sent yet that have expects, up to the limit. */
  entries: EntryRow[];
  /** Among those that can go, one to reply to or act on: the Router is to be woken. */
  wakes: boolean;
  /** The first entry still waiting for delivery or a reply file check: it and all after it wait (9b); null: none. */
  blockedBy: number | null;
}

/**
 * What is to go to the Router: the one place pump and tick ask (phase 9 makes it pendingForRouter with
 * what is dropped and what is held). Only entries for reference: no batch. More than the limit: the
 * earliest first, the rest in the next batch.
 */
export function pendingForRouter(ctx: Ctx, tx: Tx, coordinatorId: string): Pending {
  const held =
    tx
      .select({ seq: crdEntries.seq })
      .from(crdEntries)
      .where(and(eq(crdEntries.coordinatorId, coordinatorId), waitingEntry()))
      .orderBy(asc(crdEntries.seq))
      .limit(1)
      .get()?.seq ?? null;
  const checking = tx
    .select({ seq: crdEntries.seq })
    .from(crdEntries)
    .where(
      and(
        pendingPredicate(coordinatorId),
        eq(crdEntries.kind, 'worker.turn_end'),
        isNull(crdEntries.filesCheckedAt),
        held === null ? undefined : lt(crdEntries.seq, held),
      ),
    )
    .orderBy(asc(crdEntries.seq))
    .all()
    .find(({ seq }) => !ctx.pending.lookupAfter.has(replyLookupKey(coordinatorId, seq)));
  const blockedBy = checking?.seq ?? held;
  const unsent = and(pendingPredicate(coordinatorId), blockedBy === null ? undefined : lt(crdEntries.seq, blockedBy));
  const wakes =
    tx
      .select({ seq: crdEntries.seq })
      .from(crdEntries)
      .where(and(unsent, inArray(crdEntries.expects, ['reply', 'act'])))
      .limit(1)
      .get() !== undefined;
  if (!wakes) return { entries: [], wakes, blockedBy };
  const entries = tx.select().from(crdEntries).where(unsent).orderBy(asc(crdEntries.seq)).limit(ctx.limits.batch).all();
  return { entries, wakes, blockedBy };
}
