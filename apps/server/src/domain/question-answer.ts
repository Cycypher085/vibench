import type { Answers, Question, QuestionAnswer, Submission } from '@vibench/sessions';
import { invalidRequest } from '../errors.ts';
import { isBlank } from './text.ts';
import { composeReply } from '@vibench/prompts';

const MAX_ANSWER_CHARS = 8192;
const MAX_COMMENT_CHARS = 8192;
const MAX_TOTAL_CHARS = 32768;

// A question, its answers and what the user submitted are @vibench/sessions' types (kb/plans/coordinator/adapter-move.md).
export type { Answers, Question, Submission };

/**
 * The submission with every question named by its id. Clients from before question ids, and the
 * answers they left on items, name a question by its index: the number n stands for the question
 * whose id is "n", the way Claude's questions are numbered. The submission is kept as it came.
 */
export function answersById(submission: Submission): Answers {
  return { ...submission, answers: submission.answers.map((answer) => ({ ...answer, question: String(answer.question) })) };
}

interface Problem {
  path: string;
  message: string;
}


/** Refuses a submission that breaks a rule, naming every place that is wrong. */
export function checkSubmission(questions: Question[], submission: Answers): void {
  const problems = findProblems(questions, submission);
  if (problems.length === 0) return;
  // The format of the messages for a request body that does not match its schema.
  throw invalidRequest(problems.map(({ path, message }) => `✖ ${message}\n  → at ${path}`).join('\n'));
}

function findProblems(questions: Question[], submission: Answers): Problem[] {
  const problems: Problem[] = [];
  const seen = new Set<string>();
  let total = 0;
  submission.answers.forEach((answer, index) => {
    const path = `answers[${index}]`;
    const question = questions.find(q => q.id === answer.question);
    if (!question) {
      problems.push({ path: `${path}.question`, message: `没有这一题，这次提问只有 ${questions.length} 题` });
      return;
    }
    if (seen.has(answer.question)) problems.push({ path: `${path}.question`, message: '同一题出现了两次' });
    seen.add(answer.question);
    problems.push(...answerProblems(question, answer, path));
    total += receivedLength(question, answer);
  });

  const { comment } = submission;
  if (comment !== undefined) {
    if (isBlank(comment)) problems.push({ path: 'comment', message: '整体想法不能为空或只有空白，不写就不要带上' });
    if (comment.length > MAX_COMMENT_CHARS) {
      problems.push({ path: 'comment', message: `整体想法不能超过 ${MAX_COMMENT_CHARS} 个字符` });
    }
    total += comment.length;
  }
  if (submission.answers.length === 0 && comment === undefined) {
    problems.push({ path: 'answers', message: '至少回答一题，或者写下整体想法' });
  }
  if (problems.length === 0 && total > MAX_TOTAL_CHARS) {
    problems.push({ path: 'answers', message: `各题的答案和整体想法合计不能超过 ${MAX_TOTAL_CHARS} 个字符` });
  }
  return problems;
}

function answerProblems(question: Question, answer: QuestionAnswer, path: string): Problem[] {
  const problems: Problem[] = [];
  answer.labels.forEach((label, index) => {
    const at = `${path}.labels[${index}]`;
    if (!question.labels.includes(label)) problems.push({ path: at, message: '这一题没有这个选项' });
    else if (answer.labels.indexOf(label) !== index) problems.push({ path: at, message: '同一个选项出现了两次' });
  });
  if (answer.custom !== undefined && isBlank(answer.custom)) {
    problems.push({ path: `${path}.custom`, message: '自己输入的答案不能为空或只有空白，不写就不要带上' });
  }

  const count = answer.labels.length + (answer.custom === undefined ? 0 : 1);
  if (count === 0) problems.push({ path, message: '这一题没有答案，没答的题不要放进来' });
  if (count > 1 && !question.multiSelect) {
    problems.push({ path, message: '单选题只能有一个答案：选一个选项，或者自己输入' });
  }
  if (receivedLength(question, answer) > MAX_ANSWER_CHARS) {
    problems.push({ path, message: `这一题的答案不能超过 ${MAX_ANSWER_CHARS} 个字符` });
  }
  return problems;
}

/** Length of what claude receives as the answer to this question. */
function receivedLength(question: Question, answer: QuestionAnswer): number {
  return composeReply({ kind: 'answer', question, answer }).length;
}
