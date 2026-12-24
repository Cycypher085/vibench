import type { CoordinatorDetail } from './api/types.ts';
import { formatClock } from './format.ts';

// The bar of the Router's pending reminders under the middle column's head (ui/02-work.md「头部」,
// D296): only to look at; the Router sets and cancels them, the user asks it to.

export type Reminder = Pick<CoordinatorDetail['reminders'][number], 'id' | 'dueAt' | 'text'>;

export interface ReminderRow {
  id: string;
  /** When it is due: the clock today, the date before it on another day. */
  at: string;
  /** Open: its words as written, every line (review B4). Folded: its lines joined into one, ` / ` between. */
  text: string;
}

export interface ReminderBarView {
  open: boolean;
  /** The Coordinator is ended; its reminders stay and wake the Router once it is reopened (review B3). */
  ended?: boolean;
  /**
   * The folded line was cut off where the page drew it, as measured there (review B4): how much fits
   * depends on the column's width and the font, not on how many characters the words have.
   */
  clipped?: boolean;
}

/**
 * What the bar shows, or null when there is no reminder. One: its line. Several: the soonest (the Server
 * sends them soonest first) and 「还有 N 个」, which opens the rest under it and then reads 「收起」. One
 * whose words do not read whole on one line (several lines, or cut off at this width) has 「展开」 to
 * show them. Ended, the bar stays and says so.
 */
export function reminderBar(
  reminders: readonly Reminder[],
  now: Date,
  { open, ended = false, clipped = false }: ReminderBarView,
): { rows: ReminderRow[]; toggle: string | null; note: string | null } | null {
  if (reminders.length === 0) return null;
  const shown = open ? reminders : reminders.slice(0, 1);
  const rest = reminders.length - 1;
  const folds = rest > 0 || clipped || lines(reminders[0]!.text).length > 1;
  return {
    rows: shown.map((reminder) => ({
      id: reminder.id,
      at: dueClock(reminder.dueAt, now),
      text: open ? reminder.text : oneLine(reminder.text),
    })),
    toggle: !folds ? null : open ? '收起' : rest > 0 ? `还有 ${rest} 个` : '展开',
    note: ended ? '已经 end，这些提醒先不触发；Reopen 之后，到点的会叫醒 Coordinator' : null,
  };
}

/** The lines that are not blank, joined into one. */
function oneLine(text: string): string {
  return lines(text).join(' / ');
}

/** The lines that are not blank. */
export function lines(text: string): string[] {
  return text.split('\n').filter((line) => line.trim() !== '');
}

/** When a reminder is due: the clock today, the date before it on another day. */
export function dueClock(iso: string, now: Date): string {
  const date = new Date(iso);
  if (date.toDateString() === now.toDateString()) return formatClock(iso);
  const day = `${date.getMonth() + 1}月${date.getDate()}日`;
  return `${date.getFullYear() === now.getFullYear() ? day : `${date.getFullYear()}年${day}`} ${formatClock(iso)}`;
}
