import { and, eq, max, sql } from 'drizzle-orm';
import type { Ctx, Limits } from '../context.ts';
import { coordinatorRow } from '../context.ts';
import { userActivity } from '../notices.ts';
import type { Tx } from '../host.ts';
import { questions } from '../components/questions.ts';
import { crdNotices } from '../schema.ts';
import { recordNotice } from '../store.ts';

// kb/plans/2026-12-18-idle-reminder.md (D305): one reminder clock per Coordinator. Each new group
// resets the backoff. Reading or speaking only moves the base. Record at most one reminder at now,
// even after a long stop. Nothing goes in the Thread and nobody wakes the Router.
export function questionNextAt(
  base: string,
  k: number,
  reopenedAt: string | null,
  limits: Pick<Limits, 'questionRemindMs' | 'backoffCapMs'>,
): string {
  const doubled = Date.parse(base) + Math.min(limits.questionRemindMs * 2 ** k, limits.backoffCapMs);
  const reopened = reopenedAt === null ? -Infinity : Date.parse(reopenedAt) + limits.questionRemindMs;
  return new Date(Math.max(doubled, reopened)).toISOString();
}

function reminderBase(tx: Tx, coordinatorId: string, asked: string, last: string | null): string {
  const { acted, read } = userActivity(tx, coordinatorId);
  return [last, acted, read].reduce<string>((latest, at) => (at && at > latest ? at : latest), asked);
}

export function questionClock(ctx: Ctx, tx: Tx, coordinatorId: string, now: string): void {
  const rows = questions(tx, coordinatorId);
  const open = rows.filter((q) => q.status === 'open');
  const first = open[0];
  if (!first) return;

  const asked = rows.reduce((latest, q) => (q.createdAt > latest ? q.createdAt : latest), first.createdAt);
  // Only the backoff count resets. Keep numbering across groups, ignoring legacy question repeats.
  const reminders = tx
    .select({
      k: sql<number>`count(*) filter (where ${crdNotices.createdAt} > ${asked})`,
      last: max(crdNotices.createdAt),
      occurrence: max(crdNotices.occurrence),
    })
    .from(crdNotices)
    .where(and(eq(crdNotices.coordinatorId, coordinatorId), eq(crdNotices.event, 'question_reminder')))
    .get()!;
  const base = reminderBase(tx, coordinatorId, asked, reminders.last);
  const reopenedAt = coordinatorRow(tx, coordinatorId)?.reopenedAt ?? null;
  if (Date.parse(now) < Date.parse(questionNextAt(base, reminders.k, reopenedAt, ctx.limits))) return;

  // Questions are ordered by number. A cancellation can leave a group's second Question as its first open one.
  const group = rows.find((q) => q.askedEntry === first.askedEntry)!;
  recordNotice(tx, {
    coordinatorId,
    event: 'question_reminder',
    ref: 'Q' + group.n,
    occurrence: (reminders.occurrence ?? 0) + 1,
    payload: {
      question: first.question,
      forWorker: first.forWorker,
      askedEntry: first.askedEntry,
      count: open.length,
      waitedMs: Date.parse(now) - Date.parse(group.createdAt),
    },
    at: now,
  });
}
