import type {
  CoordinatorEntryVNext,
  CoordinatorQuestion,
  CoordinatorQuestionAnswerInput,
  CoordinatorQuestionGroupDetail,
  CoordinatorTaskVNext,
} from './api/types.ts';
import { isBlank } from './forms.ts';
import { firstLine } from './coordinator-thread.ts';
import { clockOn, dayLabel, formatSpan } from './format.ts';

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
    if (question.proposedEntry === question.askedEntry) continue;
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
      since:
        all[0]!.proposedEntry == null
          ? all[0]!.createdAt
          : (all.find((q) => q.status === 'open')?.statusSince ?? all[0]!.createdAt),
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

/** What of a group still waits, as the Server's summary has it: the first of them, and how many. */
export function groupWaiting({ questions, forWorker }: Pick<QuestionGroup, 'questions' | 'forWorker'>) {
  const open = questions.filter((question) => question.status === 'open');
  const { n, question, impact } = open[0]!;
  return { n, count: open.length, question, impact, forWorker };
}

/**
 * The one line of a group on the 「等你回答」 bar and the home page: who asked, how many when more than
 * one, and the first of them; of those that still wait (`groupWaiting`).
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

// Questions a Worker proposed (kb/plans/2026-12-21-worker-questions-and-artifact-loop/worker-questions.md
// 「你看到什么」): `proposed` until the Coordinator sends them as a group, which moves `askedEntry` off
// `proposedEntry`. The page never calls the sender the Router.

/** The Coordinator sent it to the user, whatever became of it since. */
function wasSent(question: CoordinatorQuestion): boolean {
  return question.proposedEntry !== null && question.askedEntry !== question.proposedEntry;
}

export interface Proposal {
  /** The turn's Questions the page has, by number. */
  questions: CoordinatorQuestion[];
  /** The tag beside the Worker's reply. */
  words: string;
  /** Once none waits to be sent and some were: the Question whose group the tag opens. Else the tag reads them. */
  go: number | null;
}

/** What a Worker's turn proposed (`content.proposed`), as it stands now; null when the page has none of them. */
export function proposalOf(
  ids: readonly string[] | undefined,
  questions: readonly CoordinatorQuestion[],
): Proposal | null {
  const wanted = new Set((ids ?? []).map(questionNumber));
  const mine = questions.filter((question) => wanted.has(question.n)).sort((a, b) => a.n - b.n);
  if (mine.length === 0) return null;
  const total = mine.length;
  const held = mine.filter((question) => question.status === 'proposed').length;
  const sent = mine.filter(wasSent);
  const words =
    held === total
      ? `提了 ${total} 道题，还没发给你`
      : held > 0
        ? `提了 ${total} 道题，${held} 道还没发给你`
        : sent.length === total
          ? `提的 ${total} 道题已发给你`
          : sent.length > 0
            ? `提的 ${total} 道题发给你 ${sent.length} 道，取消了 ${total - sent.length} 道`
            : `提的 ${total} 道题都取消了`;
  return { questions: mine, words, go: held === 0 && sent.length > 0 ? sent[0]!.n : null };
}

/** Where one proposed Question stands, on the read-only list. */
export function proposedState(question: CoordinatorQuestion): string {
  if (question.status === 'cancelled') return '已取消';
  return question.status === 'proposed' ? '还没发给你' : '已发给你';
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

// Every Question asked, to look back at (kb/plans/2026-12-22-question-history/index.md): the left column's
// groups, what a number says on hover, and what a detail tells of how it went. One group is what was asked
// at one time; Questions a Worker proposed and the Coordinator has not sent are a group too.

/** Where a Question stands; `left`, `unsent`: it was still open, or not sent, when the Coordinator ended. */
export type QuestionState = CoordinatorQuestion['status'] | 'left' | 'unsent';

export const STATE_WORDS: Record<QuestionState, string> = {
  open: '等你回答',
  proposed: '还没发给你',
  answered: '已答',
  left: 'end 时还没回答',
  unsent: 'end 时还没发给你',
  skipped: '没回答',
  cancelled: '已取消',
};

/** What a group with several of them goes by is the first here. */
const PRESSING = Object.keys(STATE_WORDS) as QuestionState[];

export function questionState({ status }: CoordinatorQuestion, ended: boolean): QuestionState {
  if (!ended) return status;
  return status === 'open' ? 'left' : status === 'proposed' ? 'unsent' : status;
}

/** A group's state, and how it is said: 「已答，其中 1 题没回答」. */
export function groupState(questions: readonly CoordinatorQuestion[], ended: boolean) {
  const states = questions.map((question) => questionState(question, ended));
  const [state, ...rest] = PRESSING.filter((each) => states.includes(each));
  const others = rest.map((each) => `${states.filter((one) => one === each).length} 题${STATE_WORDS[each]}`);
  const mixed = state === 'answered' && others.length > 0 ? `，其中 ${others.join('，')}` : '';
  return { state: state!, words: STATE_WORDS[state!] + mixed };
}

export interface BoardGroup {
  askedEntry: number;
  /** By `n`, whatever became of each. */
  questions: CoordinatorQuestion[];
  /** The Question the row writes: the first that waits, as on the bar; the first of all once none does. */
  title: string;
  state: ReturnType<typeof groupState>;
  /** What the row's time counts from: when it was asked, proposed, or over. */
  at: string;
}

export interface QuestionBoard {
  /** Waiting for the user, the one that waited longest first. */
  waiting: BoardGroup[];
  /** Proposed by a Worker and not sent yet, by number. */
  held: BoardGroup[];
  /** The latest `limit` of those that are over, under the day each ended on. */
  days: { label: string; groups: BoardGroup[] }[];
  /** How many are over, those listed among them, and how many are not listed. */
  ended: number;
  more: number;
  total: number;
}

const latest = (questions: readonly CoordinatorQuestion[]) =>
  questions.reduce((at, { statusSince }) => (statusSince > at ? statusSince : at), '');

/** The left column's Questions, a row for each group. Once the Coordinator `ended`, nothing waits. */
export function questionBoard(
  questions: readonly CoordinatorQuestion[],
  { now, limit, ended }: { now: Date; limit: number; ended: boolean },
): QuestionBoard {
  const byEntry = Map.groupBy(
    [...questions].sort((a, b) => a.n - b.n),
    ({ askedEntry }) => askedEntry,
  );
  const groups = [...byEntry].map(([askedEntry, all]): BoardGroup => {
    const state = groupState(all, ended);
    const { question: first, forWorker } = all[0]!;
    const title = state.state === 'open' ? groupWaiting({ questions: all, forWorker }).question : first;
    const at =
      state.state === 'open'
        ? all.find(({ status }) => status === 'open')!.statusSince
        : state.state === 'proposed'
          ? all[0]!.createdAt
          : latest(all);
    return { askedEntry, questions: all, title, state, at };
  });
  const waiting = groups.filter(({ state }) => state.state === 'open');
  const held = groups.filter(({ state }) => state.state === 'proposed');
  const over = groups.filter(({ state }) => state.state !== 'open' && state.state !== 'proposed');
  over.sort((a, b) => b.at.localeCompare(a.at) || b.askedEntry - a.askedEntry);
  const listed = over.slice(0, limit);
  return {
    waiting: waiting.sort((a, b) => a.at.localeCompare(b.at) || a.askedEntry - b.askedEntry),
    held: held.sort((a, b) => a.questions[0]!.n - b.questions[0]!.n),
    days: [...Map.groupBy(listed, ({ at }) => dayLabel(new Date(at), now))].map(([label, day]) => ({
      label,
      groups: day,
    })),
    ended: over.length,
    more: over.length - listed.length,
    total: groups.length,
  };
}

type TaskTitle = Pick<CoordinatorTaskVNext, 'n' | 'title'>;

/**
 * Whose a group is and what work it was about. The Coordinator's own names the Worker whose reply it read,
 * when that is known; what is not known is not written.
 */
export function groupLines(questions: readonly CoordinatorQuestion[], tasks: readonly TaskTitle[]) {
  const { forWorker, about } = questions[0]!;
  const title = tasks.find(({ n }) => `T${n}` === about.task)?.title;
  const task = about.task && [about.task, title].filter(Boolean).join(' ');
  return {
    ids: answerRange(questions.map(({ n }) => `Q${n}`)),
    who: asker(forWorker),
    work: [forWorker ? null : about.worker, task].filter(Boolean).join(' · '),
  };
}

/** What became of a Question, in a line. */
function resultWords(question: CoordinatorQuestion, ended: boolean): string {
  const state = questionState(question, ended);
  const { forWorker } = question;
  if (state === 'open') return forWorker ? `${STATE_WORDS.open} · 来自 ${forWorker}` : STATE_WORDS.open;
  if (state === 'proposed') return forWorker ? `${STATE_WORDS.proposed} · ${forWorker} 提的` : STATE_WORDS.proposed;
  if (state === 'cancelled') return [STATE_WORDS.cancelled, cancelWords(question)].filter(Boolean).join(' · ');
  return state === 'unsent' ? STATE_WORDS.unsent : closedWords(question, ended)!;
}

/**
 * When it was asked and when that was over. One a Worker proposed says when it was proposed once it is over:
 * when it was sent is read with the detail only.
 */
function timeWords(question: CoordinatorQuestion, now: Date): string {
  const { status, statusSince, createdAt, proposedEntry } = question;
  const clock = (at: string) => clockOn(at, now);
  if (status === 'open') return `${clock(statusSince)} 问的`;
  const made = `${clock(createdAt)} ${proposedEntry === null ? '问的' : '提出'}`;
  return status === 'proposed' ? made : `${made} · ${clock(statusSince)} ${status === 'cancelled' ? '取消' : '提交'}`;
}

/** A Question's number under the mouse. */
export function questionPreview(question: CoordinatorQuestion, now: Date, ended: boolean) {
  const { status, forWorker, recommend } = question;
  const waits = status === 'open' && !ended;
  const over = status !== 'open' && status !== 'proposed';
  const parts = [
    over ? forWorker : null,
    timeWords(question, now),
    waits ? `建议 ${optionWords(question, recommend)}` : null,
  ];
  return {
    title: question.question,
    summary: resultWords(question, ended),
    when: parts.filter(Boolean).join(' · '),
    waits,
  };
}

/** A row of the left column under the mouse: each of its Questions and what became of it. */
export function groupPreview(
  questions: readonly CoordinatorQuestion[],
  { tasks, now, ended }: { tasks: readonly TaskTitle[]; now: Date; ended: boolean },
) {
  const { who, work } = groupLines(questions, tasks);
  const { state } = groupState(questions, ended);
  const line = (question: CoordinatorQuestion) => {
    const each = questionState(question, ended);
    // Whose it is is said once, above.
    return each === 'open' || each === 'proposed' ? STATE_WORDS[each] : resultWords(question, ended);
  };
  return {
    who,
    work,
    lines: questions.map((question) => ({ n: question.n, question: question.question, words: line(question) })),
    when: timeWords(questions.find((question) => questionState(question, ended) === state)!, now),
  };
}

export interface QuestionStep {
  words: string;
  /** Null while the time is not known. */
  at: string | null;
  why: string | null;
  /** Where in the Thread it can be seen: the card that asked, or the entry with the answer. */
  go: { to: 'card' } | { to: 'answer'; seq: number } | null;
}

/**
 * How the Questions shown, one or a whole group, went. `detail` is read when they are opened: without it the
 * page still knows when those asked directly were, and that the others were sent.
 */
export function questionSteps(
  questions: readonly CoordinatorQuestion[],
  detail: CoordinatorQuestionGroupDetail | undefined,
): QuestionStep[] {
  const { forWorker, proposedEntry, askedEntry, createdAt } = questions[0]!;
  const waiting = questions.find(({ status }) => status === 'open');
  const proposed = proposedEntry !== null;
  const steps: QuestionStep[] = [];
  if (proposed) steps.push({ words: `${forWorker ?? 'Worker'} 提出`, at: createdAt, why: null, go: null });
  const asked = detail?.askedAt ?? (proposed ? (waiting?.statusSince ?? null) : createdAt);
  if (proposedEntry !== askedEntry) {
    const words = proposed ? 'Coordinator 发给你' : forWorker ? `Coordinator 替 ${forWorker} 问你` : 'Coordinator 问你';
    steps.push({ words, at: asked, why: null, go: { to: 'card' } });
  }
  const over: (QuestionStep & { at: string })[] = [];
  const submitted =
    questions.find(({ status }) => status === 'answered') ?? questions.find(({ status }) => status === 'skipped');
  if (submitted) {
    const none = questions.length === 1 ? '你提交时没回答这题' : '你提交时都没回答';
    over.push({
      words: submitted.status === 'skipped' ? none : '你回答了',
      at: submitted.statusSince,
      why: asked && `等了 ${formatSpan(Date.parse(submitted.statusSince) - Date.parse(asked))}`,
      go: detail?.answer ? { to: 'answer', seq: detail.answer.seq } : null,
    });
  }
  const cancelled = questions.filter(({ status }) => status === 'cancelled');
  for (const [by, off] of Map.groupBy(cancelled, ({ cancelledBy }) => cancelledBy)) {
    // All of those shown need no numbers.
    const which = off.length < questions.length ? ` ${answerRange(off.map(({ n }) => `Q${n}`))}` : '';
    over.push({
      words: `${by === 'system' ? '程序取消' : 'Coordinator 取消'}${which}`,
      at: latest(off),
      why: null,
      go: null,
    });
  }
  return [...steps, ...over.sort((a, b) => a.at.localeCompare(b.at))];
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
