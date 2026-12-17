// How an answer to a question reaches the agent (kb/notes/2026-09-29-ask-user-question-answer-format.md):
// one question's answer as text, and every question with its answer, which Claude and Codex get alike.

/** A question as its answer is written: its text, the labels of its options in their order, and whether several may be chosen. */
export interface AskedQuestion {
  id: string;
  question: string;
  labels: string[];
  multiSelect: boolean;
}

/** What the user chose and wrote for one question, which it names by id. */
export interface GivenAnswer {
  question: string;
  labels: string[];
  custom?: string;
}

/** What the user submitted: the answers, and the comment on all of them. */
export interface GivenAnswers {
  answers: GivenAnswer[];
  comment?: string;
}

/** The answer to one question as claude reads it. */
export function answerText(question: Pick<AskedQuestion, 'labels' | 'multiSelect'>, answer: Pick<GivenAnswer, 'labels' | 'custom'>): string {
  const selected = question.labels.filter((label) => answer.labels.includes(label));
  if (!question.multiSelect) return answer.custom ?? selected[0] ?? '';
  const parts = selected.map(listed);
  return (answer.custom === undefined ? parts : [...parts, answer.custom]).join(', ');
}

/** A label as an item of a list joined with ", ", in the way of the terminal of Claude Code 2.1.283. */
function listed(label: string): string {
  return label.includes(', ') || label.includes('"') ? JSON.stringify(label) : label;
}

/** What the list says under a question the user did not answer. */
export const NO_ANSWER = '(No answer provided)';

/** Every question with its answer, the ones without an answer too, as "Chat about this" lists them in the terminal. */
export function questionsAsked(questions: AskedQuestion[], submission: GivenAnswers): string[] {
  const asked = questions.flatMap((question) => {
    const answer = submission.answers.find((candidate) => candidate.question === question.id);
    const answered = answer ? `  Answer: ${answerText(question, answer)}` : `  ${NO_ANSWER}`;
    return [`- "${question.question}"`, answered];
  });
  return ['Questions asked:', ...asked];
}
