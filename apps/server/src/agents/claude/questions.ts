type RequestDecision = { behavior: 'allow'; updatedInput: Record<string, unknown> } | { behavior: 'deny'; message: string };
import type { Answers, Question } from '../../domain/question-answer.ts';
import { composeReply } from '@vibench/prompts';
type Json = Record<string, unknown>;

/** The decision for a submission that has passed checkSubmission. input is the input of the request. */
export function composeDecision(input: Json, questions: Question[], submission: Answers): RequestDecision {
  if (submission.comment === undefined) {
    return { behavior: 'allow', updatedInput: { ...input, answers: answersByQuestion(questions, submission) } };
  }
  return { behavior: 'deny', message: composeReply({ kind: 'answers', agent: 'claude', detached: false, questions, answers: { ...submission, comment: submission.comment } }) };
}

function answersByQuestion(questions: Question[], submission: Answers): Record<string, string> {
  const answers: Record<string, string> = {};
  questions.forEach((question) => {
    const answer = submission.answers.find((candidate) => candidate.question === question.id);
    if (answer) answers[question.question] = composeReply({ kind: 'answer', question, answer });
  });
  return answers;
}
