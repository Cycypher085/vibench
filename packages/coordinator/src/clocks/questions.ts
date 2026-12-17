import { and, desc, eq } from 'drizzle-orm';
import type { Ctx, Limits } from '../context.ts';
import { coordinatorRow } from '../context.ts';
import type { Tx } from '../host.ts';
import { questions } from '../components/questions.ts';
import { crdNotices, type QuestionRow } from '../schema.ts';
import { recordNotice } from '../store.ts';

// kb/plans/coordinator/clocks-and-recovery.md「时钟」「Question」(B4, D305). By group (the Questions one ask_user
// asked, the same asked_entry): while one of them is open, a notice again in crd_notices at doubling spans.
// The count and the last time are the group's notices themselves (event question, ref the group's first
// Question whatever its state, as the notice made when it was asked): no column of its own to keep in step.
// The new row is at now, so a long stop costs one row, the next counted from it. Not the Router's: nothing
// in the Thread, nobody woken. Delivering the notices is 11b's.

/**
 * When the group's next notice is due, after its n-th at last: last plus questionRemindMs times two to the
 * n less one (capped), and not before a time limit after the reopen.
 */
export function questionNextAt(
  n: number,
  last: string,
  reopenedAt: string | null,
  limits: Pick<Limits, 'questionRemindMs' | 'backoffCapMs'>,
): string {
  const doubled = Date.parse(last) + Math.min(limits.questionRemindMs * 2 ** (n - 1), limits.backoffCapMs);
  const reopened = reopenedAt === null ? -Infinity : Date.parse(reopenedAt) + limits.questionRemindMs;
  return new Date(Math.max(doubled, reopened)).toISOString();
}

/** The Questions in groups, each in the order they were asked. */
function groups(rows: QuestionRow[]): QuestionRow[][] {
  const byEntry = new Map<number, QuestionRow[]>();
  for (const row of rows) byEntry.set(row.askedEntry, [...(byEntry.get(row.askedEntry) ?? []), row]);
  return [...byEntry.values()];
}

export function questionClock(ctx: Ctx, tx: Tx, coordinatorId: string, now: string): void {
  const reopenedAt = coordinatorRow(tx, coordinatorId)?.reopenedAt ?? null;
  for (const group of groups(questions(tx, coordinatorId))) {
    const open = group.filter((q) => q.status === 'open');
    const first = open[0];
    if (!first) continue;
    const ref = 'Q' + group[0]!.n;
    const asked = group[0]!.createdAt;
    const last = tx
      .select({ occurrence: crdNotices.occurrence, at: crdNotices.createdAt })
      .from(crdNotices)
      .where(
        and(eq(crdNotices.coordinatorId, coordinatorId), eq(crdNotices.event, 'question'), eq(crdNotices.ref, ref)),
      )
      .orderBy(desc(crdNotices.occurrence))
      .limit(1)
      .get();
    const n = last?.occurrence ?? 1;
    if (Date.parse(now) < Date.parse(questionNextAt(n, last?.at ?? asked, reopenedAt, ctx.limits))) continue;
    recordNotice(tx, {
      coordinatorId,
      event: 'question',
      ref,
      occurrence: n + 1,
      payload: {
        question: first.question,
        forWorker: first.forWorker,
        askedEntry: first.askedEntry,
        count: open.length,
        waitedMs: Date.parse(now) - Date.parse(asked),
      },
      at: now,
    });
  }
}
