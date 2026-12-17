import type { CoordinatorQuestion, CoordinatorQuestionGroupAnswerInput } from './api/types.ts';
import { isBlank } from './forms.ts';
import { answerInput } from './coordinator-question.ts';
import { firstLine } from './coordinator-thread.ts';

// What the user has chosen on the answer panel and not submitted (grouped-questions.md「答题面板」):
// the changes the panel makes, what counts as answered, which Question opens next, and what a
// submission sends. Questions are named by `n`; only the group's open ones count.

export interface AnswerChoice {
  option?: string;
  /** As written; blank words are no words when sent. */
  text: string;
  skipped: boolean;
}

export type PanelDraft = Readonly<
  Record<number, AnswerChoice> & {
    note?: string;
    /** Last page on either screen. null is the review, absent in older drafts. */
    current?: number | null;
  }
>;

const NOTHING: AnswerChoice = { text: '', skipped: false };

export function choiceOf(draft: PanelDraft, n: number): AnswerChoice {
  return draft[n] ?? NOTHING;
}

const held = (draft: PanelDraft, n: number, fields: Partial<AnswerChoice>): PanelDraft => ({
  ...draft,
  [n]: { ...choiceOf(draft, n), ...fields },
});

export const pick = (draft: PanelDraft, n: number, option: string) => held(draft, n, { option, skipped: false });

export const write = (draft: PanelDraft, n: number, text: string) => held(draft, n, { text, skipped: false });

/** The user is not answering this one: what was chosen and written for it is dropped. */
export const skip = (draft: PanelDraft, n: number): PanelDraft => ({ ...draft, [n]: { text: '', skipped: true } });

export function isAnswered(draft: PanelDraft, n: number): boolean {
  const { option, text, skipped } = choiceOf(draft, n);
  return !skipped && answerInput(option, text) !== null;
}

const open = (questions: readonly CoordinatorQuestion[]) => questions.filter((question) => question.status === 'open');

export function progress(questions: readonly CoordinatorQuestion[], draft: PanelDraft): { answered: number; total: number } {
  const waiting = open(questions);
  return { answered: waiting.filter(({ n }) => isAnswered(draft, n)).length, total: waiting.length };
}

/**
 * The Question to open after `n`: the next one the user has neither answered nor skipped, else the
 * first such one before it; null when there is none.
 */
export function nextToExpand(questions: readonly CoordinatorQuestion[], draft: PanelDraft, n: number): number | null {
  const untouched = open(questions)
    .filter((question) => !choiceOf(draft, question.n).skipped && !isAnswered(draft, question.n))
    .map((question) => question.n);
  return untouched.find((each) => each > n) ?? untouched.find((each) => each < n) ?? null;
}

export function submission(
  questions: readonly CoordinatorQuestion[],
  draft: PanelDraft,
): CoordinatorQuestionGroupAnswerInput['answers'] {
  return open(questions).flatMap(({ n }) => {
    if (!isAnswered(draft, n)) return [];
    const { option, text } = choiceOf(draft, n);
    return [{ n, ...answerInput(option, text)! }];
  });
}

export function groupInput(
  questions: readonly CoordinatorQuestion[],
  draft: PanelDraft,
): CoordinatorQuestionGroupAnswerInput {
  const note = draft.note;
  return { answers: submission(questions, draft), ...(note && !isBlank(note) && { note }) };
}

/** A Question folded to one line, after its ID: what was chosen or written, or that it is skipped. */
export function collapsedWords(draft: PanelDraft, n: number): string | null {
  const { option, text, skipped } = choiceOf(draft, n);
  if (skipped) return '跳过';
  const answer = answerInput(option, text);
  if (!answer) return null;
  return [answer.option, answer.text === undefined ? null : firstLine(answer.text)]
    .filter((part) => part !== null && part !== undefined)
    .join('　');
}
