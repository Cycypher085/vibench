import type { AskedQuestion as ListedQuestion, GivenAnswers } from '@vibench/prompts';
import type { AskedQuestion, QuestionSubmission } from './types.ts';

// A question card's questions and the user's answers in the shape @vibench/prompts takes them
// (composeReply), so that a check expects what the package writes instead of a copy of it. A question
// of claude is named by its index in input.questions, as the server names it.

export function listedQuestions(questions: AskedQuestion[]): ListedQuestion[] {
  return questions.map((question, index) => ({
    id: String(index),
    question: question.question,
    labels: question.options.map((option) => option.label),
    multiSelect: question.multiSelect === true,
  }));
}

export function givenAnswers(submission: QuestionSubmission): GivenAnswers {
  const answers = submission.answers.map((answer) => ({ ...answer, question: String(answer.question) }));
  return submission.comment === undefined ? { answers } : { answers, comment: submission.comment };
}
