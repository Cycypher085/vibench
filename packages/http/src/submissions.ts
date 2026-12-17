// Submissions (提交): what one session handed in, in one turn, for one purpose
// (kb/plans/2026-11-10-submission-model/unified-submissions.md). Three kinds: a verification (a verdict, a report,
// evidence), a Code Review (a conclusion, a report, evidence) and an artifacts submission (a title
// and its files). One applied report (Reporter) makes at most one submission of each kind.
//
// number counts the issue's submissions of one kind from 1, oldest first: a verification's or a
// Code Review's "第 N 次". It is not a version: versions are only an item's (a plan's, an
// artifact's).
//
// A file has no type of its own. What it is in a submission is its role (FileRole): the report, an
// evidence file, an artifact, or an old verification plan. A file can also be a version of an
// artifact item (FileRef.artifact), as every file of an artifacts submission is.
//
// kb/docs/glossary.md lists the values of the types here: a change goes there in the same commit.

import type { VerificationVerdict } from './verification.ts';
import type { Open } from './common.ts';

export type SubmissionKind = 'verification' | 'review' | 'artifacts';

/**
 * What a file is in its submission. verification_plan: only on verifications from before Reporter,
 * which submitted their plan separately.
 */
export type FileRole = 'report' | 'evidence' | 'artifact' | 'verification_plan';

/**
 * A stored file: GET /api/issues/:issueId/files/:id gives its bytes, …/state whether its device
 * still has it. name: as it was submitted. mime: what the server took it for by its extension, and
 * what downloading it answers with. size: in bytes.
 */
export interface FileRef {
  /** fil_… */
  id: string;
  name: string;
  mime: string;
  size: number;
  /** The server keeps its bytes (up to 1 MiB); otherwise only its device has it. */
  stored: boolean;
  /** The device it was submitted from; null for an attachment. */
  deviceId: string | null;
  /** Where it was on that device, absolute; only shown. null for an attachment. */
  path: string | null;
  /** When the file is also a version of an artifact: what 全部产物 shows as "第 N 版". null otherwise. */
  artifact: { itemId: string; version: number } | null;
}

interface SubmissionBase {
  /** sub_…; submissions from before API 28 keep their acs_… or aup_… id. */
  id: string;
  /** From 1 within the issue and the kind. */
  number: number;
  /** The session that submitted it. */
  sessionId: string;
  submittedAt: string;
  /**
   * A verification's and a Code Review's evidence (the report and the verification plan not among
   * them); an artifacts submission's artifacts. In the order they were submitted.
   */
  files: FileRef[];
}

export interface VerificationSubmission extends SubmissionBase {
  kind: 'verification';
  verdict: Open<VerificationVerdict>;
  conclusion: string | null;
  /** What the user has to confirm: only with needs_user, otherwise empty. */
  confirmItems: string[];
  /** The Markdown report; null when the verification submitted only evidence. */
  report: FileRef | null;
  /** Only on verifications from before Reporter that had one. */
  verificationPlan: FileRef | null;
  /** Non-null: the verification was voided and its verdict never applied (未生效). */
  invalidatedAt: string | null;
}

export interface ReviewSubmission extends SubmissionBase {
  kind: 'review';
  conclusion: string | null;
  report: FileRef;
}

export interface ArtifactSubmission extends SubmissionBase {
  kind: 'artifacts';
  /** The submission's name, exactly as the agent gave it. */
  title: string;
}

export type Submission = VerificationSubmission | ReviewSubmission | ArtifactSubmission;

/**
 * GET /api/issues/:issueId/submissions: every submission of the issue, all kinds, oldest first. A
 * page filters by kind (验证记录, Code Review 记录, the artifacts).
 */
export interface SubmissionList {
  submissions: Submission[];
}

/**
 * GET /api/issues/:issueId/files/:fileId/state. stored: the server has the bytes. same / changed: the
 * device has the file, as submitted or changed since (size and modifiedAt are the current file's).
 * gone: the device no longer has it. offline: the device is offline. unreadable: reading it failed.
 */
export interface FileState {
  state: 'stored' | 'same' | 'changed' | 'gone' | 'offline' | 'unreadable';
  size: number | null;
  modifiedAt: string | null;
  message?: string;
}
