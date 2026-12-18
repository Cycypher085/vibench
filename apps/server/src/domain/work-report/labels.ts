import type {
  CoordinatorWorkReport,
  CoordinatorWorkReportLabels,
  CoordinatorWorkReportLabelsInput,
  ReportSubject,
  ReportLabel,
} from '@vibench/http';
import { eq } from 'drizzle-orm';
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
    .map(({ coordinatorId, ...label }) => label);
  const row = tx.select().from(reportRewrites).where(eq(reportRewrites.coordinatorId, id)).get();
  const rewrite = row ? { state: row.state, asked: row.asked, error: row.error, startedAt: row.startedAt } : null;
  return { labels, rewrite };
}

export function writeLabel(tx: Tx, coordinatorId: string, label: ReportLabel) {
  tx.insert(reportLabels)
    .values({ coordinatorId, ...label })
    .onConflictDoUpdate({ target: [reportLabels.coordinatorId, reportLabels.subject], set: label })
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
    writeLabel(tx, id, {
      subject,
      text,
      hidden,
      allowed: !!text && allowed && previous.get(subject) === text,
      source: row.source,
      check: false,
      by: 'user',
      updatedAt,
    });
    previous.set(subject, text);
  }
  return readLabels(tx, id, report);
}
