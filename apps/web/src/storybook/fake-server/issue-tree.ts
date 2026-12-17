import type { AgentIssueTree, AgentTreeCheck } from '@vibench/http';
import type { Issue, Submission } from '@/lib/api/types.ts';
import { submissionsOf } from './submissions.ts';
import type { Stage } from './stage.ts';

// The issue's materials as the server lists them in a new session's note (apps/server's
// domain/issue-materials.ts issueTree with WHOLE_TREE; kb/plans/2026-11-21-session-goals-and-issue-materials.md
// 「会话说明和 CLI 中的 Issue 材料树」): every kind, folded, oldest first. Only what the stories show is
// worked out: names and numbers from the issue's items and submissions, files counted.

/** The whole tree of the issue, folded: what composeSessionNote renders as {{issueMaterials}}. */
export function issueTree(stage: Stage, issue: Issue): AgentIssueTree {
  const items = stage.world.issueItems.filter((item) => item.issueId === issue.id);
  const plan = items.find((item) => item.type === 'plan');
  const batches = submissionsOf(stage, issue, 'artifacts');
  const submitted = new Set(
    batches.flatMap((batch) => batch.files.flatMap(({ artifact }) => (artifact ? [`${artifact.itemId}:${artifact.version}`] : []))),
  );
  const unsubmitted = items
    .filter((item) => item.type === 'artifact')
    .flatMap((item) => item.versions.filter((version) => !submitted.has(`${item.id}:${version.version}`)));
  return {
    number: issue.number,
    full: false,
    type: null,
    attachments: issue.attachments.map((attachment) => attachment.name),
    plan: (plan?.versions ?? []).map((version) => ({ version: version.version, state: stage.stateOf(version) })),
    artifacts: {
      submissions: batches.map((batch) => ({ number: batch.number, title: batch.title, files: counted(batch.files.length) })),
      unsubmitted: counted(unsubmitted.length),
    },
    verifications: submissionsOf(stage, issue, 'verification').map(checkOf),
    reviews: submissionsOf(stage, issue, 'review').map(checkOf),
  };
}

/** A verification or a Code Review: its verdict, and how many files it has in each role. */
function checkOf(submission: Extract<Submission, { kind: 'verification' | 'review' }>): AgentTreeCheck {
  const verification = submission.kind === 'verification' ? submission : undefined;
  return {
    number: submission.number,
    verdict: verification?.verdict ?? null,
    invalidated: verification?.invalidatedAt != null,
    report: counted(submission.report ? 1 : 0),
    verificationPlan: counted(verification?.verificationPlan ? 1 : 0),
    evidence: counted(submission.files.length),
  };
}

function counted(count: number) {
  return { count, listed: null };
}
