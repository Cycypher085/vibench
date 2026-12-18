import type { ApiClient } from '@/lib/api/client.ts';
import type {
  CoordinatorWorkReport,
  CoordinatorWorkReportCommits,
  CoordinatorWorkReportResponse,
  ReportLabel,
  ReportSubject,
} from '@vibench/http';
import { checkReportLabels } from '@vibench/work-report/check.ts';
import { apiError, notFound, type Stage } from './stage.ts';

// The work report's calls, as kb/docs/server-api.md describes them: the report and its labels, the
// commits on their own, a rewrite that only starts when a title has no label yet (the story moves it on),
// the user's edits, which may add a title that had none, and confirming titles for the command line and
// taking them back. A commits entry the story replaces between reads is what a second read finds (再读一次).

export interface WorkReportScene {
  response: CoordinatorWorkReportResponse;
  commits: CoordinatorWorkReportCommits;
  /** What the next reads of the commits find, one each, the last one kept. */
  commitsNext?: CoordinatorWorkReportCommits[];
}

/** The titles a report has, by subject, with their source text (the server's work-report/labels.ts). */
function sources(report: CoordinatorWorkReport) {
  const rows = new Map<ReportSubject, string>([['coordinator', report.title]]);
  for (const task of report.tasks) rows.set(`task:${task.n}`, task.title);
  for (const { role } of report.workers) if (role) rows.set(`role:${role}`, role);
  return rows;
}

export function workReportCalls(
  stage: Stage,
): Pick<
  ApiClient,
  | 'getWorkReport'
  | 'getWorkReportCommits'
  | 'rewriteWorkReportLabels'
  | 'saveWorkReportLabels'
  | 'confirmWorkReportLabels'
  | 'revokeWorkReportConfirmations'
> {
  const held = (id: string) => {
    const scene = stage.world.workReports?.[id];
    if (!scene) throw notFound();
    return scene;
  };
  return {
    getWorkReport: (id) => stage.answer('getWorkReport', () => held(id).response),
    getWorkReportCommits: (id) =>
      stage.answer('getWorkReportCommits', () => {
        const scene = held(id);
        const commits = scene.commits;
        const next = scene.commitsNext?.shift();
        if (next) scene.commits = next;
        return commits;
      }),
    rewriteWorkReportLabels: (id) =>
      stage.answer('rewriteWorkReportLabels', () => {
        const { response } = held(id);
        if (response.rewrite?.state === 'running')
          throw apiError({ status: 409, code: 'rewrite_running', message: '正在改写公开标题' });
        const have = new Set(response.labels.map((l) => l.subject));
        const missing = [...sources(response.report).keys()].filter((subject) => !have.has(subject));
        // Every title has one already: no session, and a failed or partial run before it is forgotten.
        response.rewrite = missing.length ? { state: 'running', asked: 0, error: null, startedAt: stage.now() } : null;
        return { labels: response.labels, rewrite: response.rewrite };
      }),
    saveWorkReportLabels: (id, input) =>
      stage.answer('saveWorkReportLabels', () => {
        const { response } = held(id);
        const current = sources(response.report);
        for (const { subject, text, hidden, allowed } of input.labels) {
          const source = current.get(subject);
          if (source === undefined || (!hidden && !text?.trim()))
            throw apiError({ status: 400, code: 'invalid_request', message: '请选择现有标题，填写文字或隐藏它' });
          const before = response.labels.find((l) => l.subject === subject);
          const label: ReportLabel = {
            subject,
            text,
            hidden,
            // Let through only as it was: a changed text is checked again.
            allowed: !!text && allowed && before?.text === text,
            source,
            check: false,
            by: 'user',
            // Kept while the title stays shown with the same text, as the Server's writeLabel does.
            confirmedText: !hidden && before?.text === text ? (before?.confirmedText ?? null) : null,
            updatedAt: stage.now(),
          };
          if (before) Object.assign(before, label);
          else response.labels.push(label);
        }
        return { labels: response.labels, rewrite: response.rewrite };
      }),
    // Only a title in 「可以放出」 whose text is the one the page showed; the rest are left as they are.
    confirmWorkReportLabels: (id, input) =>
      stage.answer('confirmWorkReportLabels', () => {
        const { response } = held(id);
        const { titles } = checkReportLabels(response);
        for (const { subject, text } of input.labels) {
          const label = response.labels.find((l) => l.subject === subject);
          if (label && text === titles.get(subject)) label.confirmedText = text;
        }
        return { labels: response.labels, rewrite: response.rewrite };
      }),
    revokeWorkReportConfirmations: (id) =>
      stage.answer('revokeWorkReportConfirmations', () => {
        const { response } = held(id);
        for (const label of response.labels) label.confirmedText = null;
        return { labels: response.labels, rewrite: response.rewrite };
      }),
  };
}
