import type {
  CoordinatorWorkReport,
  CoordinatorWorkReportConfirmationInput,
  CoordinatorWorkReportResponse,
  CoordinatorWorkReportLabels,
  CoordinatorWorkReportLabelsInput,
  ReportSubject,
  ReportLabel,
} from '@vibench/http';
import { checkReportLabels } from '@vibench/work-report/check.ts';
import { and, eq } from 'drizzle-orm';
import { reportLabels, reportRewrites } from '../../db/schema.ts';
import type { Tx } from '../../db/client.ts';
import { invalidRequest } from '../../errors.ts';

export function sources(report: CoordinatorWorkReport) {
  const rows = new Map<ReportSubject, { id: string; source: string }>();
  rows.set('coordinator', { id: 'C', source: report.title });
  for (const task of report.tasks) rows.set(`task:${task.n}`, { id: 'T' + task.n, source: task.title });
  const roles = new Set(report.workers.map((w) => w.role));
  let n = 0;
  for (const role of roles) if (role) rows.set(`role:${role}`, { id: 'R' + ++n, source: role });
  return rows;
}

export function readLabels(tx: Tx, id: string, report: CoordinatorWorkReport): CoordinatorWorkReportLabels {
  const current = sources(report);
  const labels = tx
    .select()
    .from(reportLabels)
    .where(eq(reportLabels.coordinatorId, id))
    .all()
    .filter((row) => current.get(row.subject)?.source === row.source)
    .map(({ coordinatorId, confirmedAt, ...label }) => label);
  const row = tx.select().from(reportRewrites).where(eq(reportRewrites.coordinatorId, id)).get();
  const rewrite = row ? { state: row.state, asked: row.asked, error: row.error, startedAt: row.startedAt } : null;
  return { labels, rewrite };
}

const cleared = { confirmedText: null, confirmedAt: null };

export function confirmLabels(
  tx: Tx,
  id: string,
  data: CoordinatorWorkReportResponse,
  input: CoordinatorWorkReportConfirmationInput,
  at: string,
): CoordinatorWorkReportLabels {
  const { titles } = checkReportLabels(data);
  const requested = new Map(input.labels.map(({ subject, text }) => [subject, text]));
  for (const { subject, confirmedText } of data.labels) {
    const text = requested.get(subject);
    if (text === undefined || text !== titles.get(subject) || text === confirmedText) continue;
    tx.update(reportLabels)
      .set({ confirmedText: text, confirmedAt: at })
      .where(and(eq(reportLabels.coordinatorId, id), eq(reportLabels.subject, subject)))
      .run();
  }
  return readLabels(tx, id, data.report);
}

export function revokeLabels(tx: Tx, id: string, report: CoordinatorWorkReport): CoordinatorWorkReportLabels {
  // Include stale rows which readLabels no longer shows after a rename.
  tx.update(reportLabels).set(cleared).where(eq(reportLabels.coordinatorId, id)).run();
  return readLabels(tx, id, report);
}

export function writeLabel(
  tx: Tx,
  coordinatorId: string,
  label: Omit<ReportLabel, 'confirmedText'>,
  keepConfirmation = false,
) {
  tx.insert(reportLabels)
    .values({ coordinatorId, ...label })
    .onConflictDoUpdate({
      target: [reportLabels.coordinatorId, reportLabels.subject],
      set: keepConfirmation ? label : { ...label, ...cleared },
    })
    .run();
}

export function saveLabels(
  tx: Tx,
  id: string,
  report: CoordinatorWorkReport,
  input: CoordinatorWorkReportLabelsInput,
  updatedAt: string,
) {
  const current = sources(report);
  const previous = new Map(readLabels(tx, id, report).labels.map((label) => [label.subject, label.text]));
  for (const { subject, text, hidden, allowed } of input.labels) {
    const row = current.get(subject);
    if (!row || (!hidden && !text?.trim())) throw invalidRequest('请选择现有标题，填写文字或隐藏它');
    writeLabel(
      tx,
      id,
      {
        subject,
        text,
        hidden,
        allowed: !!text && allowed && previous.get(subject) === text,
        source: row.source,
        check: false,
        by: 'user',
        updatedAt,
      },
      !hidden && previous.get(subject) === text,
    );
    previous.set(subject, text);
  }
  return readLabels(tx, id, report);
}
