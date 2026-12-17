import type {
  VerificationSubmission,
  ArtifactSubmission,
  FileRef,
  Issue,
  IssueRun,
  ReviewSubmission,
  Session,
  Submission,
} from './api/types.ts';
import { artifactSubmissions } from './artifact-submissions.ts';

// 待你处理 shows the report that raised it (kb/plans/2026-11-12-pending-shows-its-report.md): the
// conclusion, the items to confirm, the start of a report, the evidence and the artifacts, all of
// that one report. The attention names it (`reportId`); the session gives its latest applied report
// with the submissions it wrote. A turn without a report (no tool called, the Reporter failed) shows
// none of an earlier report's.

/** A session's report as the server gives it. */
export type SessionReport = NonNullable<Session['report']>;

/**
 * The report that raised the issue's attention: the session's latest applied report when the
 * attention names that very report. null when no report raised it, or the two are not the same.
 */
export function attentionReport(issue: { run: Pick<IssueRun, 'attention' | 'session'> }): SessionReport | null {
  const id = issue.run.attention?.reportId;
  const report = issue.run.session?.report;
  if (!id || !report || report.id !== id) return null;
  return report;
}

/** What one report handed in, picked out of the issue's submissions. */
export interface ReportParts {
  verification: VerificationSubmission | undefined;
  review: ReviewSubmission | undefined;
  /** Its artifacts submissions, newest first as the 产物 block lists them. */
  artifacts: ArtifactSubmission[];
  /** The ids it wrote that the list does not have (read before the report took effect, or not read yet). */
  missing: string[];
}

/** The submissions `report` wrote, out of the issue's submissions as read (`list`). */
export function reportParts(report: Pick<SessionReport, 'submissions'>, list: Submission[] | undefined): ReportParts {
  const found = report.submissions.map(({ id }) => ({ id, held: list?.find((submission) => submission.id === id) }));
  const held = found.flatMap(({ held }) => (held ? [held] : []));
  return {
    verification: held.find((submission) => submission.kind === 'verification'),
    review: held.find((submission) => submission.kind === 'review'),
    artifacts: artifactSubmissions(held),
    missing: found.flatMap(({ id, held }) => (held ? [] : [id])),
  };
}

/** Every file of the report: the verification's report and evidence, the Code Review's, the artifacts. */
export function reportFiles(parts: ReportParts): FileRef[] {
  return [
    ...(parts.verification?.report ? [parts.verification.report] : []),
    ...(parts.verification?.files ?? []),
    ...(parts.review ? [parts.review.report] : []),
    ...(parts.review?.files ?? []),
    ...parts.artifacts.flatMap((submission) => submission.files),
  ];
}

/**
 * The file a path in claude's words names (inline code): the one file of `files` whose path is the
 * text, or ends with it after a `/` (a relative path). None when it names no file, more than one,
 * or a directory; a file without a path (an attachment) is never named.
 */
export function pathTarget(text: string, files: FileRef[]): FileRef | undefined {
  if (text === '') return undefined;
  const named = files.filter(({ path }) => path !== null && namesPath(text, path));
  return named.length === 1 ? named[0] : undefined;
}

/**
 * Whether a path as it was written names the file at `path` (absolute): it is that path, or a
 * relative one that is its end, after a `/`. The one rule for 待你处理 (`pathTarget`) and for the
 * artifacts a plan names (plan-artifacts.ts).
 */
export function namesPath(text: string, path: string): boolean {
  return path === text || (!text.startsWith('/') && path.endsWith(`/${text}`));
}
