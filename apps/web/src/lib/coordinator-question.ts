import type { CoordinatorEntryVNext, CoordinatorQuestion, CoordinatorQuestionAnswerInput } from './api/types.ts';
import { isBlank } from './forms.ts';
import { firstLine } from './coordinator-thread.ts';

// A group of Questions on the work page and the home page (kb/docs/coordinator/ui/02-work.md「答题卡」
// 「底部」): which wait, and the words of the 「等你回答」 bar, the group card, the user's answer in the
// Thread and what the server is sent. The Questions of one `ask_user` call are a group: they share
// `askedEntry`. The bar, the cards, the panel, the Workers column and the home page all read them here.

/** The 「等你回答」 bar never opens up (D140): this many rows, then only 「还有 N 组」. */
const BAR_ROWS = 3;

export function askLabel(links: readonly string[]) {
  return ['ask_user', ...links.filter((id) => !id.startsWith('E:'))].join(' ');
}

export interface QuestionGroup {
  /** The Thread entry that asked: the group's identity. */
  askedEntry: number;
  /** By `n`, whatever became of each. */
  questions: CoordinatorQuestion[];
  forWorker: string | null;
  /** When the group was asked. */
  since: string;
}

/** Every group, in the order they were asked. */
export function questionGroups(questions: readonly CoordinatorQuestion[]): QuestionGroup[] {
  const held = new Map<number, CoordinatorQuestion[]>();
  for (const question of [...questions].sort((a, b) => a.n - b.n)) {
    const group = held.get(question.askedEntry);
    if (group) group.push(question);
    else held.set(question.askedEntry, [question]);
  }
  return [...held]
    .sort(([a], [b]) => a - b)
    .map(([askedEntry, all]) => ({
      askedEntry,
      questions: all,
      forWorker: all[0]!.forWorker,
      since: all[0]!.createdAt,
    }));
}

/** A Worker shows only actionable rows, but opens the original group for shared drafts and submission. */
export function workerQuestionCards(asked: readonly QuestionGroup[], ended: boolean) {
  const history: QuestionGroup[] = [];
  const pending: { group: QuestionGroup; card: QuestionGroup }[] = [];
  let count = 0;
  for (const group of asked) {
    const open = ended ? [] : group.questions.filter((q) => q.status === 'open');
    const closed = ended ? group.questions : group.questions.filter((q) => q.status !== 'open');
    if (open.length) pending.push({ group, card: { ...group, questions: open } });
    if (closed.length) history.push({ ...group, questions: closed });
    count += closed.length;
  }
  return { history, pending, count };
}

/** Some of it still waits for the user. */
export function groupWaits(group: QuestionGroup): boolean {
  return group.questions.some((question) => question.status === 'open');
}

/** Every one of them was withdrawn: nothing was submitted and nothing can be. */
export function groupCancelled(group: QuestionGroup): boolean {
  return group.questions.every((question) => question.status === 'cancelled');
}

/** The groups still waiting, the one that waited longest first. */
export function openGroups(questions: readonly CoordinatorQuestion[]): QuestionGroup[] {
  return questionGroups(questions)
    .filter(groupWaits)
    .sort((a, b) => a.since.localeCompare(b.since) || a.askedEntry - b.askedEntry);
}

export function askBar(questions: readonly CoordinatorQuestion[]): { rows: QuestionGroup[]; more: number } {
  const open = openGroups(questions);
  const rows = open.slice(0, BAR_ROWS);
  return { rows, more: open.length - rows.length };
}

/** Who a Question is asked for; the Router's own have no Worker. */
function asker(forWorker: string | null): string {
  return forWorker ?? 'Coordinator';
}

/**
 * The one line of a group on the 「等你回答」 bar and the home page: who asked, how many when more than
 * one, and the first of them. `count` is all of the group's, cancelled ones too.
 */
export function groupHead({
  forWorker,
  count,
  question,
}: {
  forWorker: string | null;
  count: number;
  question: string;
}): { who: string; question: string } {
  const asked = count > 1 ? `问了 ${count} 个问题` : '问';
  return { who: `${asker(forWorker)} ${asked}：`, question };
}

/** The group card's first line; the Worker it was asked for is written after it. */
export function cardHead(count: number): string {
  return `Coordinator 问了 ${count} 个问题`;
}

/** The questions still waiting, the one that waited longest first. */
export function openQuestions(questions: readonly CoordinatorQuestion[]): CoordinatorQuestion[] {
  return questions
    .filter((question) => question.status === 'open')
    .sort((a, b) => a.statusSince.localeCompare(b.statusSince) || a.n - b.n);
}

/** A, B, C … by the option's place. */
export function optionKey(index: number): string {
  return String.fromCharCode(65 + index);
}

/** 「B：分词扩展」; just the name while the Question is not at hand. */
function optionWords(question: CoordinatorQuestion | undefined, name: string): string {
  const index = question?.options.findIndex((option) => option.name === name) ?? -1;
  return index < 0 ? name : `${optionKey(index)}：${name}`;
}

/** What the user answered, whole: the option, then the words as written. */
export function answerWords(question: CoordinatorQuestion | undefined, answer: CoordinatorQuestionAnswerInput): string {
  return [answer.option === undefined ? null : optionWords(question, answer.option), answer.text ?? null]
    .filter((part) => part !== null)
    .join('\n');
}

type AnswerContent = Extract<CoordinatorEntryVNext, { kind: 'user.answer' }>['content'];

/**
 * The user's bubble in the Thread: a line for each Question a submission covered. An answer from
 * before groups is one line without its number, its Question being the one in `links`.
 */
export function answerLines(
  content: AnswerContent,
  questions: readonly CoordinatorQuestion[],
  links: readonly string[] = [],
): { n: number | null; words: string }[] {
  const of = (n: number) => questions.find((question) => question.n === n);
  if (!('answers' in content)) return [{ n: null, words: answerWords(of(questionNumber(links[0])), content) }];
  return content.answers.map((item) => ({
    n: item.n,
    words: item.skipped ? '没回答' : answerWords(of(item.n), item),
  }));
}

/** 2 of 「Q2」; NaN for anything else. */
export function questionNumber(link: string | undefined): number {
  const match = /^Q([1-9]\d*)$/.exec(link ?? '');
  return match ? Number(match[1]) : Number.NaN;
}

/** The Questions a submission covered: 「Q1–Q3」 when they run on, else 「Q1、Q3」. */
export function answerRange(links: readonly string[]): string {
  const refs = links.filter((link) => !Number.isNaN(questionNumber(link)));
  const runsOn = refs.every((ref, index) => questionNumber(ref) === questionNumber(refs[0]) + index);
  return refs.length > 1 && runsOn ? `${refs[0]}–${refs.at(-1)}` : refs.join('、');
}

/** What the group card writes after a Question that can no longer be answered; null while it can. */
export function closedWords(question: CoordinatorQuestion, ended: boolean): string | null {
  if (question.status === 'cancelled') return '已取消';
  if (question.status === 'skipped') return '没回答';
  if (question.status !== 'answered') return ended ? 'end 时还没回答' : null;
  const { option, text } = question.answer ?? {};
  const written = text === undefined ? null : firstLine(text);
  if (option === undefined) return `你回答：${written ?? ''}`;
  const chosen = `你选了 ${optionWords(question, option)}`;
  return written === null ? chosen : `${chosen}，另外写了：${written}`;
}

/**
 * Why a cancelled Question was cancelled, under it on its card. The Router's reason as it wrote it. The system
 * cancels only when the user talks with the Worker it was asked for in its session (D248): its reason is
 * written for the Agents, the page says it in its own words.
 */
export function cancelWords(question: CoordinatorQuestion): string | null {
  if (question.status !== 'cancelled') return null;
  if (question.cancelledBy === 'system')
    return question.forWorker ? `你直接对 ${question.forWorker} 说了话，程序取消了这个问题` : '程序取消了这个问题';
  return question.cancelReason;
}

/**
 * What goes to the server for one Question: the chosen option, and the words exactly as written unless
 * there is nothing but blanks in them. Null when that leaves nothing to send.
 */
export function answerInput(option: string | undefined, text: string): CoordinatorQuestionAnswerInput | null {
  const input: CoordinatorQuestionAnswerInput = {};
  if (option !== undefined) input.option = option;
  if (!isBlank(text)) input.text = text;
  return option === undefined && input.text === undefined ? null : input;
}

/** The Worker's latest reply the Router had when it asked: the `E:seq` among the links. */
export function replySeq(links: readonly string[]): number | null {
  for (const link of links) {
    const match = /^E:([1-9]\d*)$/.exec(link);
    if (match && Number.isSafeInteger(Number(match[1]))) return Number(match[1]);
  }
  return null;
}
