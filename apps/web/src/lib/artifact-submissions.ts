import type { ArtifactSubmission, FileRef, IssueActivity, IssueItem, Submission } from './api/types.ts';

// The issue's 产物 block (artifact batches plan「产物区」): the artifacts submissions of the issue's
// sessions (submissions of kind artifacts, 一批 on the page), newest first, each named by
// the agent. The verifications' and the Code Reviews' evidence stays in their records
// (submissions.ts); the server gives every kind in one list, and the block picks its own.

/**
 * The issue's artifacts submissions out of all its submissions, newest first (submitted at the same
 * moment: the later in the list first). Nothing read yet: none.
 */
export function artifactSubmissions(submissions: Submission[] | undefined): ArtifactSubmission[] {
  return (submissions ?? [])
    .flatMap((submission, index) => (submission.kind === 'artifacts' ? [{ submission, index }] : []))
    .sort(
      (a, b) => Date.parse(b.submission.submittedAt) - Date.parse(a.submission.submittedAt) || b.index - a.index,
    )
    .map(({ submission }) => submission);
}

/** How much of the artifacts submissions the block shows: the latest few, each with its first few files. */
const SHOWN = { submissions: 3, files: 4 };

/**
 * What the block shows of `submissions` (newest first): the first `limits.submissions`, and of each,
 * every file when it has no more than `limits.files`, otherwise one fewer and how many more there
 * are (还有 N 个文件). `hidden`: how many submissions are left out; `total`: all of them (全部产物（共 N 批）).
 */
export function visibleSubmissions(
  submissions: ArtifactSubmission[],
  limits = SHOWN,
): { groups: { submission: ArtifactSubmission; files: FileRef[]; more: number }[]; total: number; hidden: number } {
  const groups = submissions.slice(0, limits.submissions).map((submission) => {
    const files =
      submission.files.length <= limits.files ? submission.files : submission.files.slice(0, limits.files - 1);
    return { submission, files, more: submission.files.length - files.length };
  });
  return { groups, total: submissions.length, hidden: submissions.length - groups.length };
}

/**
 * What deleting a batch does to the artifacts in it (kb/plans/2026-11-24-delete-plan-version-and-artifact-batch.md),
 * by name in the order of its files, from the issue's items the page holds: `gone`, the artifacts all
 * of whose versions came with it, leave the block; `kept` fall back to the latest version left. A file
 * that is no version of an artifact, or of one the items do not have, is in neither. The items not
 * read yet: undefined.
 */
export function batchRemoval(
  submission: ArtifactSubmission,
  items: IssueItem[] | undefined,
): { gone: string[]; kept: string[] } | undefined {
  if (!items) return undefined;
  const brought = new Set(submission.files.flatMap((f) => (f.artifact ? [`${f.artifact.itemId}:${f.artifact.version}`] : [])));
  const gone: string[] = [];
  const kept: string[] = [];
  for (const file of submission.files) {
    const item = file.artifact && items.find((held) => held.id === file.artifact?.itemId);
    if (!item || gone.includes(item.name ?? file.name) || kept.includes(item.name ?? file.name)) continue;
    const all = item.versions.every((version) => brought.has(`${item.id}:${version.version}`));
    (all ? gone : kept).push(item.name ?? file.name);
  }
  return { gone, kept };
}

/** Whether the issue has artifacts submissions to read: its activity says one was submitted. */
export function artifactsSubmittedAny(activities: IssueActivity[] | undefined): boolean {
  return (activities ?? []).some((activity) => activity.kind === 'artifacts_submitted');
}
