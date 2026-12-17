import { type IssueFacts, issueNumber } from '../blocks/facts.ts';
import { type Requester, requesterValues } from '../blocks/requester.ts';
import { REVIEW_PROMPT_DEFAULT } from '../defaults/review.ts';
import { NONE, joinSegments, renderSegments } from '../render.ts';
import type { Message } from './message.ts';

// The first message of a Code Review session: the Code Review prompt with the issue and the session
// that asked for it. Started by the server after a report (origin review); the same text is the
// draft of the Code Review session template (sessions/drafts.ts), which the user sends as their own.

export interface ReviewInput {
  kind: 'review';
  issue: IssueFacts;
  /** The commit the worktree was made from; null for a main-branch issue. */
  baseCommit: string | null;
  /** Which Code Review session of the issue this is, from 1. */
  number: number;
  /** The session that asked; null in a preview for an issue that has no session yet. */
  requester: Requester | null;
  /** The user's Code Review prompt; the default without one. */
  template?: string;
}

export function composeReview(input: ReviewInput): Message {
  const { issue } = input;
  const segments = renderSegments(input.template ?? REVIEW_PROMPT_DEFAULT, {
    issueId: issue.id,
    issueNumber: issueNumber(issue),
    issueTitle: issue.title,
    issueDescription: issue.description,
    extraRequirements: issue.extraRequirements ?? NONE,
    baseCommit: input.baseCommit ?? '',
    reviewNumber: String(input.number),
    ...requesterValues(input.requester),
  });
  return { text: joinSegments(segments), images: [], origin: 'review', segments };
}
