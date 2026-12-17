// Submissions (提交, kb/plans/2026-11-10-submission-model/unified-submissions.md): what one session handed in, in
// one turn, for one purpose. Three kinds: a verification (a verdict, a report, evidence), a Code Review
// (a conclusion, a report, evidence) and an artifacts submission (a title and its files). Only an
// applied Reporter report writes them (reports.ts), at most one of each kind, each pointing back at
// the report (reportId). number counts the issue's submissions of one kind from 1: the "第 N 次" of an
// verification or a Code Review. The files of a submission are rows of submission_files, each in its
// role; a file of an artifacts submission is also a version of its artifact item. The checks a file
// passes before it is staged, and their limits, are here too.
import type { VerificationSubmission, ArtifactSubmission, FileRef, ReviewSubmission, Submission } from '@vibench/http';
import { and, asc, eq, inArray, isNull, max, sql } from 'drizzle-orm';
import { posix } from 'node:path';
import type { Tx } from '../../db/client.ts';
import {
  type SubmissionFileRole,
  type SubmissionKind,
  type SubmissionRow,
  sessionReports,
  submissionFiles,
  submissions,
} from '../../db/schema.ts';
import { AppError } from '../../errors.ts';
import { newId } from '../../ids.ts';
import { fileRefs } from '../files.ts';
import { requireIssue } from '../queries.ts';
import { isBlank } from '../text.ts';
import { reportSubmissionsOf, turnEndsOf } from '../turn-reports.ts';
import type { SessionRow, SessionSubmissions } from '../views.ts';

export const VERIFICATION_REPORT_NAME = 'verification-report.md';
export const REVIEW_REPORT_NAME = 'review-report.md';
const RESERVED_NAMES = new Set(['verification-list.md', VERIFICATION_REPORT_NAME, REVIEW_REPORT_NAME]);

const MB = 1024 * 1024;
/** The most files one submission holds, its report not counted. */
export const MAX_SUBMITTED_FILES = 20;
/** The largest a submitted file can be; a report has a smaller limit. */
const MAX_SUBMITTED_FILE_BYTES = 50 * MB;
export const MAX_REPORT_BYTES = MB;
/** The longest title of an artifacts submission, in characters. */
const MAX_TITLE_CHARACTERS = 80;
const REPORT_EXTENSION = '.md';

/** One submitted file: where it was, the name it was submitted under, its bytes when they came. */
export interface SubmittedFile {
  path: string;
  name: string;
  bytes: Uint8Array | null;
  size: number;
  sha256: string;
  modifiedAt: string | null;
}

/** A file to link to a new submission, in its role. */
export interface LinkedFile {
  fileId: string;
  role: SubmissionFileRole;
}

export type NewSubmission = Pick<
  SubmissionRow,
  | 'issueId'
  | 'sessionId'
  | 'kind'
  | 'reportId'
  | 'conclusion'
  | 'verdict'
  | 'confirmItems'
  | 'title'
  | 'createdAt'
>;

// ---- write ----

/**
 * Writes the next submission of its kind and links its files, in the order given: positions count
 * within a role (the evidence in its order, an artifacts submission's artifacts in theirs). Returns
 * its id and number.
 */
export function insertSubmission(
  tx: Tx,
  submission: NewSubmission,
  linked: LinkedFile[],
): { id: string; number: number } {
  const last = tx
    .select({ number: max(submissions.number) })
    .from(submissions)
    .where(and(eq(submissions.issueId, submission.issueId), eq(submissions.kind, submission.kind)))
    .get();
  const id = newId('sub');
  const number = (last?.number ?? 0) + 1;
  tx.insert(submissions)
    .values({ ...submission, id, number, invalidatedAt: null })
    .run();
  const positions = new Map<SubmissionFileRole, number>();
  for (const { fileId, role } of linked) {
    const position = positions.get(role) ?? 0;
    positions.set(role, position + 1);
    tx.insert(submissionFiles).values({ submissionId: id, fileId, role, position }).run();
  }
  return { id, number };
}

// ---- read ----

/** Every submission of the issue, all kinds, oldest first; at the same moment in the order they were written. */
export function submissionsOf(tx: Tx, issueId: string): Submission[] {
  requireIssue(tx, issueId);
  const rows = tx
    .select()
    .from(submissions)
    .where(eq(submissions.issueId, issueId))
    .orderBy(asc(submissions.createdAt), asc(sql`${submissions}.rowid`))
    .all();
  if (rows.length === 0) return [];
  const links = tx
    .select()
    .from(submissionFiles)
    .where(
      inArray(
        submissionFiles.submissionId,
        rows.map((row) => row.id),
      ),
    )
    .orderBy(asc(submissionFiles.position))
    .all();
  const refs = new Map(
    fileRefs(
      tx,
      links.map((link) => link.fileId),
    ).map((ref) => [ref.id, ref]),
  );
  return rows.map((row) =>
    toSubmission(
      row,
      links
        .filter((link) => link.submissionId === row.id)
        .map((link) => ({ role: link.role, ref: refs.get(link.fileId)! })),
    ),
  );
}

function toSubmission(row: SubmissionRow, linked: { role: SubmissionFileRole; ref: FileRef }[]): Submission {
  const inRole = (role: SubmissionFileRole) => linked.filter((link) => link.role === role).map((link) => link.ref);
  const base = { id: row.id, number: row.number, sessionId: row.sessionId, submittedAt: row.createdAt };
  if (row.kind === 'artifacts')
    return {
      ...base,
      kind: 'artifacts',
      title: row.title ?? '',
      files: inRole('artifact'),
    } satisfies ArtifactSubmission;
  const report = inRole('report')[0] ?? null;
  if (row.kind === 'review') {
    if (!report) throw new Error(`review ${row.id} has no report`);
    return {
      ...base,
      kind: 'review',
      conclusion: row.conclusion,
      report,
      files: inRole('evidence'),
    } satisfies ReviewSubmission;
  }
  if (row.verdict === null) throw new Error(`verification ${row.id} has no verdict`);
  return {
    ...base,
    kind: 'verification',
    verdict: row.verdict,
    conclusion: row.conclusion,
    confirmItems: row.confirmItems ?? [],
    report,
    verificationPlan: inRole('verification_plan')[0] ?? null,
    invalidatedAt: row.invalidatedAt,
    files: inRole('evidence'),
  } satisfies VerificationSubmission;
}

/** The file of the submission in that role, the first when there are several; undefined without one. */
export function fileInRole(tx: Tx, submissionId: string, role: SubmissionFileRole): string | undefined {
  return tx
    .select({ fileId: submissionFiles.fileId })
    .from(submissionFiles)
    .where(and(eq(submissionFiles.submissionId, submissionId), eq(submissionFiles.role, role)))
    .orderBy(asc(submissionFiles.position))
    .get()?.fileId;
}

/** Whether the report made a submission of that kind. */
export function reportSubmitted(tx: Tx, reportId: string, kind: SubmissionKind): boolean {
  return !!tx
    .select({ id: submissions.id })
    .from(submissions)
    .where(and(eq(submissions.reportId, reportId), eq(submissions.kind, kind)))
    .get();
}

/**
 * Batch the session views' latest verification and Code Review, their latest applied report and its
 * submissions, and the turn of the latest Reporter attempt (even if no report has applied).
 */
export function latestSubmissionsOf(tx: Tx, sessions: SessionRow[]): Map<string, SessionSubmissions> {
  if (sessions.length === 0) return new Map();
  const sessionIds = sessions.map(s => s.id);
  const rows = tx
    .select()
    .from(submissions)
    .where(
      and(
        inArray(submissions.sessionId, sessionIds),
        inArray(submissions.kind, ['verification', 'review']),
        isNull(submissions.invalidatedAt),
      ),
    )
    .orderBy(asc(submissions.number))
    .all();
  const result = new Map<string, SessionSubmissions>();
  const attempts = sessions.filter(s => s.reportTurn !== null && s.reportStatus !== null);
  const ends = turnEndsOf(tx, attempts.map(s => s.id));
  for (const session of attempts) {
    const turnItemId = ends.get(session.id)?.[session.reportTurn! - 1]?.id;
    if (turnItemId !== undefined) result.set(session.id, { turnItemId });
  }
  for (const row of rows) result.set(row.sessionId, { ...result.get(row.sessionId), [row.kind]: row });
  const reports = tx
    .select()
    .from(sessionReports)
    .where(and(inArray(sessionReports.sessionId, sessionIds), eq(sessionReports.status, 'applied')))
    .orderBy(asc(sessionReports.appliedAt), asc(sessionReports.id))
    .all();
  for (const report of reports) result.set(report.sessionId, { ...result.get(report.sessionId), report });
  const latest = [...result.values()].flatMap((entry) => (entry.report ? [entry.report.id] : []));
  const written = reportSubmissionsOf(tx, latest);
  for (const entry of result.values())
    if (entry.report) entry.reportSubmissions = written.get(entry.report.id);
  return result;
}

// ---- checks before a report is staged ----

function megabytes(bytes: number): string {
  return `${(bytes / MB).toFixed(1)} MB`;
}

/**
 * Refuses files over a limit (413), a report that is not Markdown (415), or a name a file cannot be
 * submitted under (422), naming every file that is wrong. report: a verification's or a Code Review's.
 */
export function checkSubmittedFiles(files: SubmittedFile[], report?: SubmittedFile): void {
  const all = report ? [report, ...files] : files;
  const tooLarge = (message: string) => new AppError(413, 'file_too_large', message);
  if (files.length > MAX_SUBMITTED_FILES)
    throw tooLarge(`文件最多 ${MAX_SUBMITTED_FILES} 个，这次有 ${files.length} 个（报告不算在内）`);
  const large = all.filter((file) => file.size > MAX_SUBMITTED_FILE_BYTES);
  if (large.length)
    throw tooLarge(
      large
        .map((file) => `${file.path} 有 ${megabytes(file.size)}，单个文件不能超过 ${MAX_SUBMITTED_FILE_BYTES / MB} MB`)
        .join('；'),
    );
  if (report && report.size > MAX_REPORT_BYTES) throw tooLarge('报告不能超过 1 MB');

  if (report && posix.extname(report.path).toLowerCase() !== REPORT_EXTENSION)
    throw new AppError(415, 'file_type_not_allowed', `${report.path}：报告要是 markdown 文件（${REPORT_EXTENSION}）`);

  const names: string[] = [];
  for (const file of files)
    if (RESERVED_NAMES.has(file.name))
      names.push(
        `${file.path} 的文件名 ${file.name} 是保留名：证据文件不能使用 verification-list.md、verification-report.md 或 review-report.md`,
      );
  for (const file of all) {
    if (isBlank(file.name)) names.push(`${file.path} 的文件名不能为空或只有空白`);
    else if (/[\r\n]/.test(file.name)) names.push(`${file.path} 的文件名不能有换行`);
    // A URL takes them for path segments (%2e too), so `vibench artifact` could never read them back by name.
    else if (file.name === '.' || file.name === '..') names.push(`${file.path} 的文件名不能是 . 或 ..`);
  }
  for (const [name, same] of Map.groupBy(all, (file) => file.name))
    if (same.length > 1 && !isBlank(name))
      names.push(`一次只能交一个同名的文件，${same.map((file) => file.path).join('、')} 的文件名都是 ${name}`);
  if (names.length) throw new AppError(422, 'invalid_file_name', names.join('；'));
}

/** Refuses the title of an artifacts submission that is blank, has a line break or is too long (422). */
export function checkArtifactTitle(title: string): void {
  if (isBlank(title) || /[\r\n]/.test(title) || [...title].length > MAX_TITLE_CHARACTERS)
    throw new AppError(
      422,
      'invalid_file_name',
      `产物的标题（--title）不能为空或只有空白、不能有换行，最多 ${MAX_TITLE_CHARACTERS} 个字符`,
    );
}
