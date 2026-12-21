import type { CoordinatorQuestion } from './api/types.ts';
import { answerLines, answerRange, questionNumber } from './coordinator-question.ts';
import { isCancelled, sentDirectTo, talkedInSession, type ThreadEntry } from './coordinator-thread.ts';
import { firstMessage } from './deck-work.ts';

// 「我的消息」 (kb/docs/coordinator/ui/02-work.md「跳到我的消息」): what the user said in the Thread and the
// answers they gave, among the entries read so far. The rail on the desktop and the list share it.

export interface MyMessage {
  seq: number;
  at: string;
  /** An answer to Questions rather than words of their own. */
  answer: boolean;
  /** The words as written; an answer one line per Question, 「Q1 …」. Empty for files alone. */
  text: string;
  /** The Questions an answer covered, 「Q1–Q2」; null for words. */
  range: string | null;
  files: number;
  /** The Worker the words went straight to. */
  to: string | null;
}

/** Said by the user to the Thread: not cancelled, not a command, not talked in a Worker's session. */
function mine(entry: ThreadEntry): boolean {
  if (entry.kind === 'user.answer') return true;
  if (entry.kind !== 'user.message' || isCancelled(entry) || talkedInSession(entry)) return false;
  return !entry.content.recap && !entry.content.overview;
}

function answerText(entry: ThreadEntry & { kind: 'user.answer' }, questions: readonly CoordinatorQuestion[]): string {
  const links = entry.links.filter((link) => !Number.isNaN(questionNumber(link)));
  const lines = answerLines(entry.content, questions, links).map(({ n, words }) =>
    n === null ? words : `Q${n} ${words}`,
  );
  const note = 'answers' in entry.content ? entry.content.note : undefined;
  return [...lines, ...(note ? [`整组补充 ${note}`] : [])].join('\n');
}

/** The user's messages among `entries`, oldest first. `questions` give an answer's options their letters. */
export function myMessages(
  entries: readonly ThreadEntry[],
  questions: readonly CoordinatorQuestion[] = [],
): MyMessage[] {
  const seen = new Set<number>();
  return [...entries]
    .sort((a, b) => a.seq - b.seq)
    .filter((entry) => mine(entry) && !seen.has(entry.seq) && seen.add(entry.seq))
    .map((entry) => {
      const answer = entry.kind === 'user.answer';
      return {
        seq: entry.seq,
        at: entry.at,
        answer,
        text: answer
          ? answerText(entry, questions)
          : (firstMessage(entry)?.text ?? (entry.kind === 'user.message' ? entry.content.text : '')),
        range: answer ? answerRange(entry.links) || null : null,
        files: entry.attachments?.length ?? 0,
        to: sentDirectTo(entry),
      };
    });
}

/** What the list writes under a message: what it answered, its files, whom it went straight to. */
export function mineNote(item: MyMessage): string {
  return [
    item.range ? `回答 ${item.range}` : '',
    item.files > 0 ? `${item.files} 个附件` : '',
    item.to ? `直接发给了 ${item.to}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** A message found, with where in its text each hit is, `[start, end)`. */
export interface MineFound {
  item: MyMessage;
  hits: [number, number][];
}

/** The messages whose text or note holds `query`, any case. A blank query finds them all, marking nothing. */
export function findMine(list: readonly MyMessage[], query: string): MineFound[] {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return list.map((item) => ({ item, hits: [] }));
  return list.flatMap((item) => {
    const text = item.text.toLowerCase();
    const hits: [number, number][] = [];
    for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + wanted.length))
      hits.push([at, at + wanted.length]);
    return hits.length > 0 || mineNote(item).toLowerCase().includes(wanted) ? [{ item, hits }] : [];
  });
}

/**
 * The rail's slots in `room` px: 11 px each, pressed down to 5 px for many, then only the latest that fit.
 * `more`: some are left out for want of room.
 */
export function railSlots(count: number, room: number): { slot: number; shown: number; more: boolean } {
  const slot = Math.max(5, Math.min(11, Math.floor(room / Math.max(1, count))));
  const shown = Math.min(count, Math.max(0, Math.floor(room / slot)));
  return { slot, shown, more: shown < count };
}

/** Whether anything not said by the user came after `mark`: what turns 「回到最新」 into 「有新内容」. */
export function newBelow(entries: readonly ThreadEntry[], mark: number): boolean {
  return entries.some((entry) => entry.seq > mark && entry.kind !== 'user.message' && entry.kind !== 'user.answer');
}
