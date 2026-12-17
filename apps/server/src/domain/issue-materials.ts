import type { AgentIssueTree, AgentTreeArtifactFile, AgentTreeCheck, AgentTreeFiles, AgentTreeType } from '@vibench/http';
import { and, asc, count as rowCount, eq, inArray, isNull } from 'drizzle-orm';
import type { Tx } from '../db/client.ts';
import { type SubmissionFileRole, type SubmissionRow, files, issueItemVersions, issueItems, submissionFiles, submissions } from '../db/schema.ts';
import { attachmentFiles } from './issues/attachments.ts';
import { findPlanItem } from './issue-sessions/issue-items.ts';
import { requireIssue } from './queries.ts';
import { versionState } from './views.ts';

// The issue's materials by kind (kb/plans/2026-11-21-session-goals-and-issue-materials.md「材料目录的取数与
// 拼装」): what `vibench tree` reads as it is now and what the session note lists as it was when the
// session was created (domain/prompt-inputs.ts), both rendered by renderIssueTree. Metadata only: names,
// numbers, verdicts and how many files, never a file's bytes, a plan's text or where its file is. Only the
// kinds asked for are read; without full a submission's files are counted, not listed.

export interface TreeQuery {
  /** Each submission's files by name, in their order there; an artifact's with its version. */
  full: boolean;
  /** One kind; null: every kind. */
  type: AgentTreeType | null;
}

/** Every kind, folded: what a session note lists. */
export const WHOLE_TREE: TreeQuery = { full: false, type: null };

// Optional internal projection for the full tree. No IDs in the CLI response.
export type Material =
  | { role: 'plan'; id: string; version: number; state: string }
  | { role: 'attachment'; id: string; name: string }
  | { role: 'legacy'; id: string; name: string; version: number }
  | { role: SubmissionFileRole; id: string; name: string; kind: SubmissionRow['kind']; number: number };

type Collect = (leaf: Material) => void;

export function issueTree(tx: Tx, issueId: string, { full, type }: TreeQuery, collect?: Collect): AgentIssueTree {
  const asked = (kind: AgentTreeType) => type === null || type === kind;
  return {
    number: requireIssue(tx, issueId).number,
    full,
    type,
    attachments: asked('attachment') ? attachmentFiles(tx, issueId).map(({ name, fileId }) => {
      collect?.({ role: 'attachment', name, id: fileId });
      return name;
    }) : null,
    plan: asked('plan') ? planVersions(tx, issueId, collect) : null,
    artifacts: asked('artifact') ? artifactsOf(tx, issueId, full, collect) : null,
    verifications: asked('verification') ? checksOf(tx, issueId, 'verification', full, collect) : null,
    reviews: asked('review') ? checksOf(tx, issueId, 'review', full, collect) : null,
  };
}

function planVersions(tx: Tx, issueId: string, collect?: Collect): NonNullable<AgentIssueTree['plan']> {
  const plan = findPlanItem(tx, issueId);
  if (!plan) return [];
  return tx
    .select({ id: issueItemVersions.id, version: issueItemVersions.version, decision: issueItemVersions.decision, endedAs: issueItemVersions.endedAs })
    .from(issueItemVersions)
    .where(eq(issueItemVersions.issueItemId, plan.id))
    .orderBy(asc(issueItemVersions.version))
    .all()
    .map(({ id, version, decision, endedAs }) => {
      const state = versionState(decision, endedAs, 'plan');
      collect?.({ role: 'plan', id, version, state });
      return { version, state };
    });
}

/**
 * Each artifacts submission with the files it brought, and the artifact versions none brought (made
 * before Reporter, some with a verification), with the versions they really are.
 */
function artifactsOf(tx: Tx, issueId: string, full: boolean, collect?: Collect): NonNullable<AgentIssueTree['artifacts']> {
  const batches = submissionsOf(tx, issueId, 'artifacts');
  const shelf = filesOf(tx, batches, full, collect);
  return {
    submissions: batches.map((batch) => ({ number: batch.number, title: batch.title ?? '', files: shelf(batch.id, 'artifact') })),
    unsubmitted: unsubmittedOf(tx, issueId, full, collect),
  };
}

/** The artifact versions whose file no artifacts submission brought: counted, or listed oldest first. */
function unsubmittedOf(tx: Tx, issueId: string, full: boolean, collect?: Collect): AgentTreeFiles<AgentTreeArtifactFile> {
  const unsubmitted = and(eq(issueItems.issueId, issueId), eq(issueItems.type, 'artifact'), isNull(submissions.id));
  if (!full) {
    const { count } = tx
      .select({ count: rowCount() })
      .from(issueItemVersions)
      .innerJoin(issueItems, eq(issueItems.id, issueItemVersions.issueItemId))
      .leftJoin(submissionFiles, and(eq(submissionFiles.fileId, issueItemVersions.fileId), eq(submissionFiles.role, 'artifact')))
      .leftJoin(submissions, and(eq(submissions.id, submissionFiles.submissionId), eq(submissions.kind, 'artifacts')))
      .where(unsubmitted)
      .get()!;
    return { count, listed: null };
  }
  const listed = tx
    .select({ id: files.id, file: files.name, artifact: issueItems.name, version: issueItemVersions.version })
    .from(issueItemVersions)
    .innerJoin(issueItems, eq(issueItems.id, issueItemVersions.issueItemId))
    .leftJoin(files, eq(files.id, issueItemVersions.fileId))
    .leftJoin(submissionFiles, and(eq(submissionFiles.fileId, issueItemVersions.fileId), eq(submissionFiles.role, 'artifact')))
    .leftJoin(submissions, and(eq(submissions.id, submissionFiles.submissionId), eq(submissions.kind, 'artifacts')))
    .where(unsubmitted)
    .orderBy(asc(issueItemVersions.createdAt), asc(issueItems.createdAt), asc(issueItemVersions.version))
    .all()
    .map(({ id, file, artifact, version }) => {
      const entry = artifactFile(file, artifact, version);
      if (id) collect?.({ role: 'legacy', id, name: entry.name, version });
      return entry;
    });
  return { count: listed.length, listed };
}

/**
 * A file under the name it was submitted with, and the artifact version it is under the artifact's
 * name now (a migration may have renamed the artifact since); a file that is no artifact's version has
 * no artifact. A version without its file keeps the artifact's name.
 */
function artifactFile(file: string | null, artifact: string | null, version: number | null): AgentTreeArtifactFile {
  const name = file ?? artifact ?? '';
  return { name, artifact: version === null ? null : { name: artifact ?? name, version } };
}

function checksOf(tx: Tx, issueId: string, kind: 'verification' | 'review', full: boolean, collect?: Collect): AgentTreeCheck[] {
  const rows = submissionsOf(tx, issueId, kind);
  const shelf = filesOf(tx, rows, full, collect);
  const names = (files: AgentTreeFiles<AgentTreeArtifactFile>): AgentTreeFiles => ({
    count: files.count,
    listed: files.listed?.map(({ name }) => name) ?? null,
  });
  return rows.map((row) => ({
    number: row.number,
    verdict: kind === 'verification' ? row.verdict : null,
    invalidated: row.invalidatedAt !== null,
    report: names(shelf(row.id, 'report')),
    verificationPlan: names(shelf(row.id, 'verification_plan')),
    evidence: names(shelf(row.id, 'evidence')),
  }));
}

/** What the tree shows of a submission. */
type Shown = Pick<SubmissionRow, 'id' | 'kind' | 'number' | 'title' | 'verdict' | 'invalidatedAt'>;

function submissionsOf(tx: Tx, issueId: string, kind: SubmissionRow['kind']): Shown[] {
  return tx
    .select({ id: submissions.id, kind: submissions.kind, number: submissions.number, title: submissions.title, verdict: submissions.verdict, invalidatedAt: submissions.invalidatedAt })
    .from(submissions)
    .where(and(eq(submissions.issueId, issueId), eq(submissions.kind, kind)))
    .orderBy(asc(submissions.number))
    .all();
}

type Shelf = (submissionId: string, role: SubmissionFileRole) => AgentTreeFiles<AgentTreeArtifactFile>;

/**
 * The files of the submissions by role: counted, or listed in their order there under the names they
 * were submitted with. A file that is an artifact's version also carries that artifact and version.
 */
function filesOf(tx: Tx, rows: Shown[], full: boolean, collect?: Collect): Shelf {
  const ids = rows.map(({ id }) => id);
  const found = new Map<string, AgentTreeFiles<AgentTreeArtifactFile>>();
  const key = (submissionId: string, role: SubmissionFileRole) => `${submissionId}\n${role}`;
  if (ids.length && full) {
    const linked = tx
      .select({
        submissionId: submissionFiles.submissionId,
        role: submissionFiles.role,
        fileId: files.id,
        file: files.name,
        artifact: issueItems.name,
        version: issueItemVersions.version,
      })
      .from(submissionFiles)
      .innerJoin(submissions, eq(submissions.id, submissionFiles.submissionId))
      .innerJoin(files, eq(files.id, submissionFiles.fileId))
      .leftJoin(issueItemVersions, eq(issueItemVersions.fileId, submissionFiles.fileId))
      .leftJoin(issueItems, eq(issueItems.id, issueItemVersions.issueItemId))
      .where(inArray(submissionFiles.submissionId, ids))
      .orderBy(asc(submissions.number), asc(submissionFiles.position))
      .all();
    const batches = collect && new Map(rows.map((row) => [row.id, row]));
    for (const each of linked) {
      if (batches && collect) {
        const { kind, number } = batches.get(each.submissionId)!;
        collect({ role: each.role, id: each.fileId, name: each.file, kind, number });
      }
      const entry = found.get(key(each.submissionId, each.role)) ?? { count: 0, listed: [] };
      entry.count += 1;
      entry.listed!.push(artifactFile(each.file, each.artifact, each.version));
      found.set(key(each.submissionId, each.role), entry);
    }
  } else if (ids.length) {
    const counted = tx
      .select({ submissionId: submissionFiles.submissionId, role: submissionFiles.role, count: rowCount() })
      .from(submissionFiles)
      .where(inArray(submissionFiles.submissionId, ids))
      .groupBy(submissionFiles.submissionId, submissionFiles.role)
      .all();
    for (const each of counted) found.set(key(each.submissionId, each.role), { count: each.count, listed: null });
  }
  return (submissionId, role) => found.get(key(submissionId, role)) ?? { count: 0, listed: full ? [] : null };
}
