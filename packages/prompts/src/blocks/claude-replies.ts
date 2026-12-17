import { type AskedQuestion, type GivenAnswers, questionsAsked } from './answers.ts';
import { type Revision, composeRevision } from './plan-review.ts';

// What claude gets in reply to a request, in the words of Claude Code's terminal or of the server
// (kb/docs/agent-messages.md "拼进用户消息的"). The shape of the reply (allow, deny) is the
// server's (agents/claude/ there); the words are here.

// What the terminal sends claude when the user rejects a tool use (Claude Code 2.1.311): without
// feedback it is told to stop and wait; with feedback the user's words follow, exactly as written.
const REJECTED =
  "The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file).";
export const REJECT_MESSAGE = `${REJECTED} STOP what you are doing and wait for the user to tell you how to proceed.`;
/** What Claude Code 2.1.283 tells claude when the user rejects a tool and says why; the words follow on the next line. */
export const REJECTED_WITH_REASON = `${REJECTED} To tell you how to proceed, the user said:`;
const REJECT_WITH_REASON_PREFIX = `${REJECTED_WITH_REASON}\n`;

/** The message of a denied permission request: the terminal's words, and the reason when the user gave one. */
export function permissionRejection(reason: string | undefined): string {
  return reason === undefined ? REJECT_MESSAGE : `${REJECT_WITH_REASON_PREFIX}${reason}`;
}

/**
 * What the server tells claude in front of an answer to a question it no longer waits for. The
 * server's words, not the user's: listed in AGENTS.md under 用户写的内容原样发送.
 */
export const CLAUDE_DETACHED_ANSWER_INTRO =
  'The AskUserQuestion call you made before this session was interrupted never got its result. Here are my answers to those questions; continue from them and do not ask the same questions again.';

/**
 * What the server tells claude in front of the annotations on a plan it no longer waits for: the
 * process that asked to leave plan mode went away with its dispatcher, and the annotations go to
 * the resumed claude as an ordinary message. The server's words, not the user's: listed in
 * AGENTS.md under 用户写的内容原样发送.
 */
export const CLAUDE_DETACHED_REVISION_INTRO =
  'The ExitPlanMode call you made before this session was interrupted never got its result. Here is my feedback on the plan you submitted with it. Revise the plan file accordingly, then call ExitPlanMode again.';

/** The reason a question is denied with when the user wrote a comment: the terminal's words, the comment, then every question with its answer. */
export function questionRejection(questions: AskedQuestion[], submission: GivenAnswers, comment: string): string {
  return [REJECTED_WITH_REASON, comment, '', ...questionsAsked(questions, submission)].join('\n');
}

/**
 * The message for a submission that has passed checkSubmission, when claude no longer waits for
 * the question: the process that asked went away with its dispatcher, and the answer goes to the
 * resumed claude as an ordinary message. The sentence in front says what the message is, the
 * comment and the list of questions follow in the format of the rejection above.
 */
export function composeDetachedAnswer(questions: AskedQuestion[], submission: GivenAnswers): string {
  const comment = submission.comment === undefined ? [] : [submission.comment];
  return [CLAUDE_DETACHED_ANSWER_INTRO, ...comment, '', ...questionsAsked(questions, submission)].join('\n');
}

/** The message for a review that has passed checkReview, when claude no longer waits for the plan. */
export function composeDetachedRevision(review: Revision): string {
  return `${CLAUDE_DETACHED_REVISION_INTRO}\n\n${composeRevision(review)}`;
}
