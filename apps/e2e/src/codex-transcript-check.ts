// What Codex received, compared with what @vibench/prompts composes from the same input.
import { composeReply } from '@vibench/prompts';
import { givenAnswers } from './answers.ts';
import type { ItemOf, PlanReview, QuestionSubmission } from './types.ts';
import type { ToolResult } from './transcript.ts';

type Check = (ok: boolean, what: string, details?: string[]) => void;

export function checkCodexQuestion(question: ItemOf<'request'>, result: ToolResult | undefined, message: string | undefined, received: string[], check: Check): void {
  if (question.state !== 'answered' || !question.answer) return;
  const questions = question.request?.questions;
  if (!questions?.length) throw new Error(`无法识别 Codex 提问 ${question.requestId} 的题目`);
  const submission = question.answer;
  const asked = questions.map(q => ({ id: q.id, question: q.question, labels: q.options.map(o => o.label), multiSelect: q.multiSelect === true }));
  if (question.detached || submission.comment !== undefined) {
    const given = givenAnswers(submission);
    // A comment interrupts the request and leaves it detached, but its first send has no intro.
    // A later retry uses the detached intro. The stored final request cannot distinguish these.
    const interrupted = given.comment === undefined ? [] : [composeReply({ kind: 'answers', agent: 'codex', detached: false, questions: asked, answers: { ...given, comment: given.comment } })];
    const expected = question.detached ? [composeReply({ kind: 'answers', agent: 'codex', detached: true, questions: asked, answers: given }), ...interrupted] : interrupted;
    check(message !== undefined && received.includes(message), `codex 收到了对提问 ${question.requestId} 的回答（作为一条消息）`);
    check(message !== undefined && expected.includes(message), `提问 ${question.requestId}：消息与模板逐字相同`, [`预期：${JSON.stringify(expected)}`, `实际：${JSON.stringify(message)}`]);
    return;
  }
  const expected = Object.fromEntries(asked.map(q => {
    const answer = submission.answers.find(a => String(a.question) === q.id);
    if (!answer) throw new Error(`Codex 常规回答缺少题目 ${q.id}`);
    return [q.id, { answers: [composeReply({ kind: 'answer', question: q, answer })] }];
  }));
  check(result !== undefined, `codex 收到了对提问 ${question.requestId} 的回答`);
  if (!result) return;
  const actual = JSON.parse(result.text);
  const same = actual && typeof actual === 'object' && Object.keys(actual).length === 1 && actual.answers &&
    Object.keys(actual.answers).length === questions.length && questions.every(q => JSON.stringify(actual.answers[q.id]) === JSON.stringify(expected[q.id]));
  check(Boolean(same), `提问 ${question.requestId}：原生回答按题目 ID 与答案逐字相同`, [`预期：${JSON.stringify({ answers: expected })}`, `实际：${result.text}`]);
}

export function codexPlanRevision(request: ItemOf<'request'>, review: PlanReview): string {
  return composeReply({ kind: 'revision', agent: 'codex', native: request.request?.native === true, detached: request.detached === true, review });
}
