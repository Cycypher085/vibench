import { type AskedQuestion, type GivenAnswers, questionsAsked } from './answers.ts';

// What Codex gets in reply to a request that is not answered natively (kb/docs/agent-messages.md
// "拼进用户消息的"), and why a request of it cannot be answered here. The shape of the reply is the
// server's (agents/codex/ there).

/** In front of the answers to a question Codex no longer waits for: its request went away with a restart. */
export const CODEX_DETACHED_ANSWER_INTRO = 'The request_user_input request from before this session was interrupted is no longer active. Here are my answers; continue from them without asking the same questions again.';

/** In front of the annotations on a plan Codex no longer waits for. */
export const CODEX_DETACHED_REVISION_INTRO = 'The earlier plan is being revised. Use the following feedback to produce a new plan.';

/** The answers as a message: the comment when there is one, then every question with its answer, as for Claude. */
export function codexAnswerMessage(questions: AskedQuestion[], submission: GivenAnswers): string {
  return [...(submission.comment !== undefined ? [submission.comment] : []), '', ...questionsAsked(questions, submission)].join('\n');
}

// Why a request of Codex is not supported: shown in the timeline, and the error message of the
// request when it is declined.
export function codexUnsupportedRequest(name: string): string {
  return `暂不支持 Codex 请求：${name}`;
}
export const CODEX_QUESTION_FORMAT_UNKNOWN = 'Codex 提问格式无法识别';
export const CODEX_SECRET_QUESTION = '暂不支持秘密提问；已取消，请不要在普通消息中提交秘密答案';
export const CODEX_OPTION_FORMAT_UNKNOWN = 'Codex 选项格式无法识别';
export const CODEX_DUPLICATE_QUESTION_ID = 'Codex 题目 ID 重复';
