import type { Annotation, Plan } from '@vibench/http';
import type { Review } from '@vibench/sessions';
import { invalidRequest } from '../../errors.ts';
import { isBlank } from '../text.ts';
import { composeReply } from '@vibench/prompts';

// The review of a plan claude asks to carry out (ExitPlanMode): the rules for what the user
// annotated and wrote (kb/plans/2026-09-30-plan-review.md, PRD 5.6). Where a plan, its versions and
// what the user wrote on them are kept is in issue-items.ts.
//
// Sending the annotations to claude: deny the request without interrupt, so the turn goes on and
// claude revises the same plan file, then asks again (E10 in kb/docs/claude-code-behavior.md). The
// reason is the revision reply of @vibench/prompts (composeReply). Executing the plan starts a new
// session whose first message is the execute prompt (sessions/launch.ts prepareExecution); its default
// and the terminal's words it matches are in the package too.


/** Limits of what the user writes, the same as for answers to questions. */
export const MAX_PLAN_COMMENT_CHARS = 8192;
/**
 * Limit of the message that goes to claude. Claude Code was not tested for a limit of its own on a
 * rejection; this keeps an accident from getting there.
 */
export const MAX_MESSAGE_BYTES = 64 * 1024;

export type { Annotation, Plan };

/** What the user has written on one version of the plan: the review the web sends (@vibench/sessions' type). */
export type { Review };

/** Why a review is checked: a draft may be empty, what is sent may not. */
export type ReviewPurpose = 'draft' | 'send';

interface Problem {
  path: string;
  message: string;
}

/** Refuses a review that breaks a rule, naming every place that is wrong. */
export function checkReview(review: Review, purpose: ReviewPurpose): void {
  const problems = findProblems(review, purpose);
  if (problems.length === 0) return;
  // The format of the messages for a request body that does not match its schema.
  throw invalidRequest(problems.map(({ path, message }) => `✖ ${message}\n  → at ${path}`).join('\n'));
}

function findProblems(review: Review, purpose: ReviewPurpose): Problem[] {
  const problems: Problem[] = [];
  const ids = new Set<string>();
  review.annotations.forEach((annotation, index) => {
    const path = `annotations[${index}]`;
    if (ids.has(annotation.id)) problems.push({ path: `${path}.id`, message: '批注的 id 重复了' });
    ids.add(annotation.id);
    if (isBlank(annotation.quote)) problems.push({ path: `${path}.quote`, message: '引用不能为空或只有空白' });
    if (annotation.end <= annotation.start) problems.push({ path: `${path}.end`, message: 'end 要大于 start' });
    if (isBlank(annotation.comment)) problems.push({ path: `${path}.comment`, message: '评论不能为空或只有空白' });
    if (annotation.comment.length > MAX_PLAN_COMMENT_CHARS) {
      problems.push({ path: `${path}.comment`, message: `评论不能超过 ${MAX_PLAN_COMMENT_CHARS} 个字符` });
    }
  });

  const { comment } = review;
  if (comment !== undefined && isBlank(comment)) {
    problems.push({ path: 'comment', message: '整体意见不能为空或只有空白，不写就不要带上' });
  }
  if (comment !== undefined && comment.length > MAX_PLAN_COMMENT_CHARS) {
    problems.push({ path: 'comment', message: `整体意见不能超过 ${MAX_PLAN_COMMENT_CHARS} 个字符` });
  }
  if (purpose === 'send' && review.annotations.length === 0 && comment === undefined) {
    problems.push({ path: 'annotations', message: '至少写一条批注，或者写下整体意见' });
  }
  if (problems.length === 0 && Buffer.byteLength(composeReply({ kind: 'revision', agent: 'claude', native: true, detached: false, review })) > MAX_MESSAGE_BYTES) {
    problems.push({ path: 'annotations', message: `批注和整体意见拼起来不能超过 ${MAX_MESSAGE_BYTES / 1024} KiB` });
  }
  return problems;
}
