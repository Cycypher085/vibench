import { type IssueFacts, issueNumber } from '../blocks/facts.ts';
import { type Requester, requesterValues } from '../blocks/requester.ts';
import { VERIFICATION_PROMPT_DEFAULT } from '../defaults/verification.ts';
import { NONE, joinSegments, renderSegments } from '../render.ts';
import type { Message } from './message.ts';

// The first message of a verification session: the verification prompt with the issue, its latest plan
// file, and the session that asked for it, with its Code Review report when that session is a Code
// Review. Started by the server after a report (origin verification); the same text is the draft of
// the verification session template (sessions/drafts.ts).

export interface VerificationInput {
  kind: 'verification';
  issue: IssueFacts;
  planVersion: number | null;
  /** Which verification of the issue this is, from 1. */
  number: number;
  /** The report the requester submitted, when it is a Code Review session that submitted one; null otherwise. */
  reviewReport: string | null;
  /** The session that asked; null in a preview for an issue that has no session yet. */
  requester: Requester | null;
  /** The user's verification prompt; the default without one. */
  template?: string;
}

export function composeVerification(input: VerificationInput): Message {
  const { issue } = input;
  const segments = renderSegments(input.template ?? VERIFICATION_PROMPT_DEFAULT, {
    issueId: issue.id,
    issueNumber: issueNumber(issue),
    issueTitle: issue.title,
    issueDescription: issue.description,
    extraRequirements: issue.extraRequirements ?? NONE,
    planVersion: input.planVersion === null ? NONE : `version ${input.planVersion}`,
    verificationNumber: String(input.number),
    reviewReport: input.reviewReport ?? '',
    ...requesterValues(input.requester),
  });
  return { text: joinSegments(segments), images: [], origin: 'verification', segments };
}
