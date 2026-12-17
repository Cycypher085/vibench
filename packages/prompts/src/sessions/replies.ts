import type { AgentId } from '@vibench/protocol';
import { type AskedQuestion, type GivenAnswer, type GivenAnswers, answerText } from '../blocks/answers.ts';
import { backgroundTimeoutMessage } from '../blocks/background.ts';
import { composeDetachedAnswer, composeDetachedRevision, permissionRejection, questionRejection } from '../blocks/claude-replies.ts';
import {
  CODEX_DETACHED_ANSWER_INTRO,
  CODEX_DETACHED_REVISION_INTRO,
  CODEX_DUPLICATE_QUESTION_ID,
  CODEX_OPTION_FORMAT_UNKNOWN,
  CODEX_QUESTION_FORMAT_UNKNOWN,
  CODEX_SECRET_QUESTION,
  codexAnswerMessage,
  codexUnsupportedRequest,
} from '../blocks/codex-replies.ts';
import { type Revision, composeRevision } from '../blocks/plan-review.ts';
import { CONTINUE_PROMPT, USAGE_LIMIT_CONTINUE_PROMPT } from '../blocks/resume.ts';

// What the server sends an agent while a session goes on (kb/docs/agent-messages.md「拼进用户消息的」
// 「Server 代发的整条消息」): answers, a plan sent back, a denied permission, a declined request,
// Continue., the words to go on after a usage limit, and that background tasks ran too long and were
// stopped. Which words depend on the agent and on
// whether it still waits for the request (native and not detached); the shape of the reply (allow,
// deny, a message, an error) is the server's adapters' (agents/claude/, agents/codex/ there).

/** Why a request of Codex is declined: shown in the timeline and sent as the error of the request. */
export type CodexDeclined =
  | { kind: 'unsupported_request'; name: string }
  | { kind: 'question_format' }
  | { kind: 'secret_question' }
  | { kind: 'option_format' }
  | { kind: 'duplicate_question_id' };

export type ReplyInput =
  | { kind: 'question_cancelled'; agent: AgentId; questions: AskedQuestion[] }
  /**
   * The answers to a question as text: to one the agent no longer waits for (detached), sent as a
   * message; or, with the user's comment on all of them, to one it waits for (Claude: the reason the
   * question is denied with; Codex: a message after an interrupt). Every question is listed.
   */
  | ({ kind: 'answers'; agent: AgentId; questions: AskedQuestion[] } & (
      | { detached: true; answers: GivenAnswers }
      | { detached: false; answers: GivenAnswers & { comment: string } }
    ))
  /** One question's answer, as the agent's own answer to the request carries it. */
  | { kind: 'answer'; question: Pick<AskedQuestion, 'labels' | 'multiSelect'>; answer: Pick<GivenAnswer, 'labels' | 'custom'> }
  /**
   * A plan sent back with the user's annotations. native: the agent asked for review itself (not a
   * plan the Reporter submitted); detached: it no longer waits for that request.
   */
  | { kind: 'revision'; agent: AgentId; native: boolean; detached: boolean; review: Revision }
  /** Claude asked to use a tool and the user denied it, with their reason or without. */
  | { kind: 'permission_denied'; reason?: string }
  | { kind: 'declined'; agent: 'codex'; why: CodexDeclined }
  /** A session that was working when its dispatcher restarted, resumed (origin auto_resume). */
  | { kind: 'continue' }
  /** A Claude session going on after its usage limit reset (origin usage_limit_auto, usage_limit_manual). */
  | { kind: 'usage_limit_continue' }
  /**
   * A Claude session whose background tasks still ran `minutes` after its turn ended: the server
   * stops them and tells the agent (origin background_timeout). tasks: how the server names each one.
   */
  | { kind: 'background_timeout'; minutes: number; tasks: string[] };

export function composeReply(input: ReplyInput): string {
  switch (input.kind) {
    case 'question_cancelled':
      return [
        'The user cancelled this question without answering it.',
        '',
        'Questions cancelled:',
        ...input.questions.map((q) => `- "${q.question}"`),
      ].join('\n');
    case 'answers':
      return answers(input);
    case 'answer':
      return answerText(input.question, input.answer);
    case 'revision': {
      const intro = input.native && input.detached;
      if (input.agent === 'agy')
        return (
          'Revise the earlier plan using this feedback and submit the updated plan for review.\n' +
          composeRevision(input.review)
        );
      if (input.agent === 'claude')
        return intro ? composeDetachedRevision(input.review) : composeRevision(input.review);
      return (intro ? CODEX_DETACHED_REVISION_INTRO + '\n' : '') + composeRevision(input.review);
    }
    case 'permission_denied':
      return permissionRejection(input.reason);
    case 'declined':
      return declined(input.why);
    case 'continue':
      return CONTINUE_PROMPT;
    case 'usage_limit_continue':
      return USAGE_LIMIT_CONTINUE_PROMPT;
    case 'background_timeout':
      return backgroundTimeoutMessage(input.minutes, input.tasks);
  }
}

function answers(input: Extract<ReplyInput, { kind: 'answers' }>): string {
  if (input.agent === 'claude')
    return input.detached ? composeDetachedAnswer(input.questions, input.answers) : questionRejection(input.questions, input.answers, input.answers.comment);
  const message = codexAnswerMessage(input.questions, input.answers);
  if (input.agent === 'agy' && input.detached)
    return 'The earlier question is no longer active. Continue from these answers without asking again.\n' + message;
  return input.detached ? CODEX_DETACHED_ANSWER_INTRO + '\n' + message : message;
}

function declined(why: CodexDeclined): string {
  switch (why.kind) {
    case 'unsupported_request':
      return codexUnsupportedRequest(why.name);
    case 'question_format':
      return CODEX_QUESTION_FORMAT_UNKNOWN;
    case 'secret_question':
      return CODEX_SECRET_QUESTION;
    case 'option_format':
      return CODEX_OPTION_FORMAT_UNKNOWN;
    case 'duplicate_question_id':
      return CODEX_DUPLICATE_QUESTION_ID;
  }
}
