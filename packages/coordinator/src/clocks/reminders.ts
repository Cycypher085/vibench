import { pendingReminders, reminderId } from '../components/reminders.ts';
import type { Ctx } from '../context.ts';
import { appendEntry } from '../control/thread.ts';
import type { Tx } from '../host.ts';
import { settleReminder } from '../store.ts';
import type { ReminderDueContent } from '../types.ts';

/** Settle the due reminders and wake the Router with one entry, in the same transaction. */
export function reminderClock(ctx: Ctx, tx: Tx, coordinatorId: string, now: string): void {
  const reminders: ReminderDueContent['reminders'] = [];
  for (const { n, text, dueAt } of pendingReminders(tx, coordinatorId, now)) {
    if (settleReminder(tx, coordinatorId, n, 'fired', now)) reminders.push({ id: reminderId(n), text, dueAt });
  }
  if (!reminders.length) return;
  appendEntry(ctx, tx, coordinatorId, {
    at: now,
    kind: 'system.event',
    from: 'system',
    to: null,
    expects: 'act',
    links: [],
    content: { event: 'reminder_due', reminders } satisfies ReminderDueContent,
    byBatch: null,
    byAttempt: null,
    sessionId: null,
    turn: null,
    source: null,
  });
}
