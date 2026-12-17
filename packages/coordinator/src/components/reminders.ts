import { and, eq, lte } from 'drizzle-orm';
import type { Tx } from '../host.ts';
import { crdReminders } from '../schema.ts';

export const REMINDER_ID = /^R[1-9]\d*$/;
export const reminderId = (n: number): string => `R${n}`;

export function reminderRow(tx: Tx, coordinatorId: string, n: number) {
  return tx
    .select()
    .from(crdReminders)
    .where(and(eq(crdReminders.coordinatorId, coordinatorId), eq(crdReminders.n, n)))
    .get();
}

/** Pending reminders in due order; optionally just the ones due by this round's time. */
export function pendingReminders(tx: Tx, coordinatorId: string, dueBy?: string) {
  return tx
    .select()
    .from(crdReminders)
    .where(
      and(
        eq(crdReminders.coordinatorId, coordinatorId),
        eq(crdReminders.status, 'pending'),
        dueBy === undefined ? undefined : lte(crdReminders.dueAt, dueBy),
      ),
    )
    .orderBy(crdReminders.dueAt, crdReminders.n)
    .all();
}
