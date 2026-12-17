import type { QuestionAnswer, RequestAnswer, RequestItem, Session } from './api/types.ts';
import { isBlank } from './forms.ts';
import { readOnlyRequestNote } from './session-state.ts';

// The question card: claude asked with AskUserQuestion, the user answers on the issue page. The
// web reads the questions from the request's input, keeps what the user chose and wrote, and sends
// that; the server turns it into what claude receives (kb/plans/2026-09-29-question-card.md).
// Nothing the user wrote is changed here: these functions only read and judge.

export type { Question } from './api/types.ts';
import type { Question } from './api/types.ts';

/** An answer that names its question by id: what the card builds, and a saved answer once read (readAnswer). */
type AnswerById = QuestionAnswer & { question: string };

interface AnswersById extends RequestAnswer {
  answers: AnswerById[];
}

// ---- filling in ----

/** What the user has chosen and written for one question. */
export interface QuestionDraft {
  /** Labels of the chosen options, in the order they were tapped. */
  labels: string[];
  /** "自己输入" is chosen: its field is open and what is in it counts. */
  customOn: boolean;
  /** Kept while the field is closed, so that opening it again brings the text back. */
  custom: string;
}

export interface AnswerDraft {
  /** One for each question, in the same order. */
  questions: QuestionDraft[];
  comment: string;
}

export function emptyDraft(questions: Question[]): AnswerDraft {
  return { questions: questions.map(() => ({ labels: [], customOn: false, custom: '' })), comment: '' };
}

/** Saved attempts are drafts until the server confirms delivery. */
export function submissionDraft(questions: Question[], raw: unknown): AnswerDraft | undefined {
  const submission = readAnswer(questions, raw);
  if (!submission) return undefined;
  return { comment: submission.comment ?? '', questions: questions.map(question => {
    const answer = submission.answers.find(answer => answer.question === question.id);
    return { labels: answer?.labels ?? [], customOn: answer?.custom !== undefined, custom: answer?.custom ?? '' };
  }) };
}

/** For viewing/copying only: keep even self-written text whose option is no longer selected. */
export function draftText(questions: Question[], draft: AnswerDraft): string {
  const parts = questions.flatMap((question, index) => {
    const held = draft.questions[index];
    if (!held || (held.labels.length === 0 && held.custom === '')) return [];
    return [[question.question, ...held.labels, ...(held.custom !== '' ? [held.custom] : [])].join('\n')];
  });
  if (draft.comment !== '') parts.push(`整体想法\n${draft.comment}`);
  return parts.join('\n\n');
}

/**
 * Tapping an option. Single choice: it replaces whatever was chosen, the user's own answer
 * included; tapping the chosen one again leaves the question unanswered. Multiple choice: it is
 * added or taken away.
 */
export function toggleOption(draft: AnswerDraft, questions: Question[], index: number, label: string): AnswerDraft {
  return changeQuestion(draft, index, (held) => {
    const chosen = held.labels.includes(label);
    if (questions[index]?.multiSelect) {
      return { ...held, labels: chosen ? held.labels.filter((other) => other !== label) : [...held.labels, label] };
    }
    return { ...held, labels: chosen ? [] : [label], customOn: false };
  });
}

/** Tapping "自己输入". On a single choice question it takes the place of the chosen option. */
export function toggleCustom(draft: AnswerDraft, questions: Question[], index: number): AnswerDraft {
  return changeQuestion(draft, index, (held) => {
    const customOn = !held.customOn;
    if (questions[index]?.multiSelect || !customOn) return { ...held, customOn };
    return { ...held, labels: [], customOn };
  });
}

export function writeCustom(draft: AnswerDraft, index: number, text: string): AnswerDraft {
  return changeQuestion(draft, index, (held) => ({ ...held, custom: text }));
}

export function writeComment(draft: AnswerDraft, text: string): AnswerDraft {
  return { ...draft, comment: text };
}

function changeQuestion(
  draft: AnswerDraft,
  index: number,
  change: (held: QuestionDraft) => QuestionDraft,
): AnswerDraft {
  return { ...draft, questions: draft.questions.map((held, at) => (at === index ? change(held) : held)) };
}

// ---- sending ----

/**
 * What the card sends: only the questions that were answered, the chosen labels in the order of
 * the options, the user's own answer and the comment exactly as typed. An open "自己输入" with
 * nothing in it is no answer.
 */
export function answerInput(questions: Question[], draft: AnswerDraft): AnswersById {
  const answers = questions.flatMap((question, index) => {
    const answer = answerOf(question, index, draft.questions[index]);
    return answer ? [answer] : [];
  });
  return draft.comment === '' ? { answers } : { answers, comment: draft.comment };
}

function answerOf(question: Question, index: number, held: QuestionDraft | undefined): AnswerById | undefined {
  if (!held) return undefined;
  const labels = question.options.map((option) => option.label).filter((label) => held.labels.includes(label));
  const custom = held.customOn && held.custom !== '' ? held.custom : undefined;
  if (labels.length === 0 && custom === undefined) return undefined;
  return custom === undefined ? { question: question.id, labels } : { question: question.id, labels, custom };
}

/** What Claude Code 2.1.283 accepts; the server refuses more, so the card does not send it. */
const ANSWER_MAX = 8192;
const TOTAL_MAX = 32_768;

export interface AnswerCheck {
  /** The card can be sent. */
  ok: boolean;
  /** How many questions the answer holds. */
  answered: number;
  total: number;
  /** A comment goes along: claude gets it with the answers instead of going on with the options. */
  withComment: boolean;
  /** What to mark invalid: questions by index, and the comment. */
  invalid: Array<number | 'comment'>;
  /** One line saying what stops the card, or undefined. */
  hint: string | undefined;
}

/**
 * The server's rules (the plan's "回答接口"): at least one answer or a comment; text the user
 * wrote holds more than whitespace; an answer and the comment hold at most 8192 characters each,
 * 32768 together. A multiple choice answer is measured the way Claude Code joins it, with ", ".
 */
export function checkAnswer(questions: Question[], draft: AnswerDraft): AnswerCheck {
  const { answers, comment } = answerInput(questions, draft);
  const blankComment = comment !== undefined && isBlank(comment);
  const counts = {
    answered: answers.filter((answer) => !isBlankAnswer(answer)).length,
    total: questions.length,
    withComment: comment !== undefined && !blankComment,
  };
  const stopped = (invalid: Array<number | 'comment'>, hint: string): AnswerCheck => ({
    ok: false,
    ...counts,
    invalid,
    hint,
  });

  const blank = answers.filter((answer) => answer.custom !== undefined && isBlank(answer.custom));
  if (blank.length > 0) {
    return stopped(
      blank.map((answer) => questions.findIndex(q => q.id === answer.question)),
      `${questionNumbers(questions, blank)}自己输入的答案不能只有空白，不填就清空。`,
    );
  }
  if (blankComment) return stopped(['comment'], '整体想法不能只有空白，不填就清空。');

  const long = answers.find((answer) => answerLength(answer) > ANSWER_MAX);
  if (long) {
    return stopped(
      [questions.findIndex(q => q.id === long.question)],
      `第 ${questions.findIndex(q => q.id === long.question) + 1} 题的答案有 ${answerLength(long)} 个字符，最多 ${ANSWER_MAX} 个。`,
    );
  }
  const commentLength = comment?.length ?? 0;
  if (commentLength > ANSWER_MAX) {
    return stopped(['comment'], `整体想法有 ${commentLength} 个字符，最多 ${ANSWER_MAX} 个。`);
  }
  const total = answers.reduce((sum, answer) => sum + answerLength(answer), commentLength);
  if (total > TOTAL_MAX) {
    return stopped([], `各题的答案和整体想法合计 ${total} 个字符，最多 ${TOTAL_MAX} 个。`);
  }

  if (counts.answered === 0 && !counts.withComment) {
    return stopped([], '选一个选项、自己输入，或者写下整体想法，就可以提交。可以只答一部分。');
  }
  return { ok: true, ...counts, invalid: [], hint: undefined };
}

/** What the send button says: how many answers go out, and whether the comment goes with them. */
export function submitLabel(check: AnswerCheck): string {
  const answers = `${check.answered} 题的回答`;
  if (check.withComment) return check.answered > 0 ? `提交整体想法和 ${answers}` : '提交整体想法';
  return check.answered > 0 ? `提交 ${answers}` : '提交回答';
}

/** Only the user's own answer, holding nothing but whitespace: not an answer that counts. */
function isBlankAnswer(answer: QuestionAnswer): boolean {
  return answer.labels.length === 0 && answer.custom !== undefined && isBlank(answer.custom);
}

function answerLength(answer: QuestionAnswer): number {
  const parts = answer.custom === undefined ? answer.labels : [...answer.labels, answer.custom];
  return parts.join(', ').length;
}

/** 第 2 题 / 第 2、3 题 */
function questionNumbers(questions: Question[], answers: AnswerById[]): string {
  return `第 ${answers.map((answer) => questions.findIndex(q => q.id === answer.question) + 1).join('、')} 题`;
}

// ---- one question at a time ----

// On a phone the card shows one question at a time, each on its own tab, and a last tab to send
// from; on a wide screen all questions are listed. What stands on the tabs is decided here.

/** How a question stands while the card is filled in. `invalid`: what is written in it cannot be sent. */
export type QuestionProgress = 'open' | 'answered' | 'invalid';

export function questionProgress(questions: Question[], draft: AnswerDraft): QuestionProgress[] {
  const { invalid } = checkAnswer(questions, draft);
  return reviewDraft(questions, draft).map((held, index) => {
    if (invalid.includes(index) || isBlankOwnAnswer(draft.questions[index])) return 'invalid';
    return held.answered ? 'answered' : 'open';
  });
}

/**
 * After an option was tapped: a single choice that is now made moves on to the next question, the
 * way Claude Code does in the terminal. Taking the choice back, the user's own answer and
 * multiple choice stay, since there is more to do on the question.
 */
export function movesOn(question: Question, held: QuestionDraft): boolean {
  return !question.multiSelect && !held.customOn && held.labels.length === 1;
}

/**
 * The tab the card opens on: the first question that is not answered yet, or the tab after the
 * last question, the one to send from, when all are.
 */
export function firstOpenTab(questions: Question[], draft: AnswerDraft): number {
  const open = questionProgress(questions, draft).findIndex((progress) => progress !== 'answered');
  return open === -1 ? questions.length : open;
}

/** The answers as they stand, in the shape an answered card shows them. */
export function reviewDraft(questions: Question[], draft: AnswerDraft): AnsweredQuestion[] {
  const { answers } = answerInput(questions, draft);
  return questions.map((question, index) => {
    const given = answers.find((held) => held.question === question.id && !isBlankAnswer(held));
    return { question, answered: given !== undefined, labels: given?.labels ?? [], custom: given?.custom };
  });
}

/** The user's own answer is open and holds nothing but whitespace. */
function isBlankOwnAnswer(held: QuestionDraft | undefined): boolean {
  return held !== undefined && held.customOn && held.custom !== '' && isBlank(held.custom);
}

// ---- showing ----

/** A question with what the user answered, for the read-only card. */
export interface AnsweredQuestion {
  question: Question;
  answered: boolean;
  /** Labels of the chosen options. */
  labels: string[];
  /** The user's own answer, exactly as typed. */
  custom: string | undefined;
}

export type CardView =
  /** Waiting for the user: the card can be filled in and sent. */
  | { kind: 'form'; questions: Question[] }
  | { kind: 'answered'; questions: AnsweredQuestion[]; comment: string | undefined }
  /**
   * Read-only, with the questions as they were asked: cancelled, in a state this version of the
   * web does not know, answered with an answer it cannot read, or waiting in a session that can
   * only be read (`readOnlyNote` says why it cannot be answered).
   */
  | { kind: 'closed'; state: string; questions: Question[]; readOnlyNote?: string; plate?: string; note?: string }
  /** Not a question, or not of the shape the card knows: shown as the request came. */
  | { kind: 'unknown' };

export function deliveryUnresolved(item: RequestItem): boolean {
  return item.answerDelivery === 'pending' || item.answerDelivery === 'unknown';
}

// Display names: kb/docs/glossary.md「提问与 plan」.
const closures = {
  user: { plate: '已取消', note: '你取消了这个提问。' },
  superseded: { plate: '已作废', note: 'Agent 重新问了这个问题，请回答新的提问。' },
  continued: { plate: '已作废', note: '会话已继续，这个旧提问已失效，不能再提交回答。' },
};

export function questionClosure(reason: RequestItem['closedReason']) {
  return reason ? closures[reason] : { plate: '已作废' };
}

/** Which card a request gets. Only a pending request can be filled in. */
export function cardView(item: RequestItem, readOnly: Session['readOnly'] = null): CardView {
  const questions = item.request.kind === 'question' ? item.request.questions : undefined;
  if (!questions) return { kind: 'unknown' };
  if (item.state === 'pending') {
    const readOnlyNote = readOnlyRequestNote(readOnly, 'question');
    return readOnlyNote ? { kind: 'closed', state: item.state, questions, readOnlyNote } : { kind: 'form', questions };
  }
  const answer = item.state === 'answered' ? readAnswer(questions, item.answer) : undefined;
  if (item.state === 'cancelled') {
    return { kind: 'closed', state: item.state, questions, ...questionClosure(item.closedReason) };
  }
  if (!answer) return { kind: 'closed', state: item.state, questions };
  return {
    kind: 'answered',
    comment: answer.comment,
    questions: questions.map((question, index) => {
      const given = answer.answers.find((held) => held.question === question.id);
      return { question, answered: given !== undefined, labels: given?.labels ?? [], custom: given?.custom };
    }),
  };
}

/**
 * The answer an answered request carries, or undefined when it is not what the web sends. Answers
 * saved by clients from before question ids name a question by its index: the number n stands for
 * the question whose id is "n". Read here, every answer names its question by id.
 */
function readAnswer(questions: Question[], raw: unknown): AnswersById | undefined {
  if (!isRecord(raw) || !Array.isArray(raw.answers)) return undefined;
  const { answers, comment } = raw;
  if (comment !== undefined && typeof comment !== 'string') return undefined;
  if (!answers.every((answer) => isQuestionAnswer(answer, questions))) return undefined;
  return { answers: answers.map((answer) => ({ ...answer, question: String(answer.question) })), comment };
}

function isQuestionAnswer(raw: unknown, questions: Question[]): raw is QuestionAnswer {
  if (!isRecord(raw)) return false;
  const { question, labels, custom } = raw;
  if (typeof question !== 'string' && typeof question !== 'number') return false;
  if (!questions.some(q => q.id === String(question))) return false;
  if (!Array.isArray(labels) || !labels.every((label) => typeof label === 'string')) return false;
  return custom === undefined || typeof custom === 'string';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
