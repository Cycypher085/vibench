import type { TurnReport } from '@vibench/http';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Tx } from '../db/client.ts';
import { sessionReports, submissions } from '../db/schema.ts';
import { itemTablesOf } from './issue-sessions/items.ts';

/** reportTurn and session_reports.turn both count all stored turn_end items from one, in id order. */
export function turnEndsOf(tx: Tx, sessionIds: string[]) {
  const ends: { id: number; sessionId: string }[] = itemTablesOf(tx, sessionIds).flatMap(({ table, sessionIds: ids }) => tx
    .select({ id: table.id, sessionId: table.sessionId })
    .from(table)
    .where(and(inArray(table.sessionId, ids), eq(table.kind, 'turn_end')))
    .orderBy(asc(table.sessionId), asc(table.id))
    .all());
  return Map.groupBy(ends, (end) => end.sessionId);
}

/** Keep each report's submissions in write order, including writes with identical timestamps. */
export function reportSubmissionsOf(tx: Tx, reportIds: string[]) {
  const byReport = new Map<string, TurnReport['submissions']>();
  if (!reportIds.length) return byReport;
  const written = tx
    .select({
      id: submissions.id,
      kind: submissions.kind,
      number: submissions.number,
      reportId: submissions.reportId,
    })
    .from(submissions)
    .where(inArray(submissions.reportId, reportIds))
    .orderBy(asc(submissions.createdAt), asc(sql`${submissions}.rowid`))
    .all();
  for (const { reportId, id, kind, number } of written) {
    const group = byReport.get(reportId!) ?? [];
    group.push({ id, kind, number });
    byReport.set(reportId!, group);
  }
  return byReport;
}

export function turnReportsOf(tx: Tx, sessionId: string): TurnReport[] {
  const applied = tx
    .select()
    .from(sessionReports)
    .where(and(eq(sessionReports.sessionId, sessionId), eq(sessionReports.status, 'applied')))
    .orderBy(asc(sessionReports.appliedAt), asc(sessionReports.id))
    .all();
  if (!applied.length) return [];
  const byTurn = new Map(applied.map((report) => [report.turn, report]));
  const ends = turnEndsOf(tx, [sessionId]).get(sessionId) ?? [];
  const written = reportSubmissionsOf(
    tx,
    [...byTurn.values()].map((report) => report.id),
  );
  return ends.flatMap((end, index) => {
    const report = byTurn.get(index + 1);
    if (!report?.appliedAt) return [];
    return [
      {
        id: report.id,
        turnItemId: end.id,
        development: report.development,
        verification: report.verification,
        verdict: report.verdict,
        confirmItems: report.confirmItems ?? [],
        conclusion: report.conclusion,
        outcome: report.outcome as TurnReport['outcome'],
        followUpAt: report.followUpAt,
        at: report.appliedAt,
        submissions: written.get(report.id) ?? [],
      },
    ];
  });
}
