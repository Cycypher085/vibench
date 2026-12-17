// What the Router reads of the records the clocks write (kb/plans/coordinator/clocks-and-recovery.md「时钟」
// 「四种系统记录」, 10b): facts only, no advice (what to do is the system prompt's, B5). How long is worked out
// by the coordinator package from the record's time and since, and given here in ms.

import { backgroundText, spanText, type BackgroundInput } from './background.ts';
export { spanText } from './background.ts';
import { reminderLine, type ReminderTextInput } from './board.ts';

/** reminder_due: the scheduled time and original note of every reminder due in this round. */
export function reminderDueText(reminders: readonly ReminderTextInput[]): string {
  const heading = reminders.length === 1 ? 'Reminder due:' : `${reminders.length} reminders due:`;
  return [heading, ...reminders.map(reminderLine)].join('\n');
}

const taskList = (tasks: string[]) => (tasks.length ? tasks.join(', ') : 'none');

export interface WorkerStalledInput {
  worker: string;
  session: number;
  line: 'silent' | 'turn';
  /** The how-manyth time this stall is told. */
  count: number;
  since: string;
  /** From since to the record's time. */
  lastedMs: number;
  lastOutputAt: string | null;
  activity: string | null;
  usedTokens: number | null;
  tasks: string[];
  backgroundOnly: boolean;
  background?: BackgroundInput;
}

/** worker_stalled: which line, for how long; a turn past its length is said to have run that long, not to have stopped. */
export function workerStalledText(s: WorkerStalledInput): string {
  const lasted = spanText(s.lastedMs);
  const head =
    s.line === 'turn'
      ? s.backgroundOnly
        ? `Worker ${s.worker}: its turn ended ${lasted} ago (${s.since}) and its background tasks are still running.`
        : `Worker ${s.worker}: its current turn has been running for ${lasted} (since ${s.since}).`
      : `Worker ${s.worker} has shown no output for ${lasted} (since ${s.since}).` +
        (s.backgroundOnly ? ' Its turn has ended; only background tasks are running.' : '');
  return [
    head + (s.count > 1 ? ` This is reminder ${s.count}.` : ''),
    `Session ${s.session}. Last output: ${s.lastOutputAt ?? 'none'}. Current step: ${s.activity ?? 'unknown'}. ` +
      `Tokens used: ${s.usedTokens ?? 'unknown'}. Its Tasks: ${taskList(s.tasks)}.` +
      (s.backgroundOnly ? '' : ' Its turn can be interrupted with interrupt_worker.'),
    ...backgroundText(s.background),
  ].join('\n');
}

export interface WorkerIdleInput {
  worker: string;
  since: string;
  /** From since to the record's time. */
  lastedMs: number;
  tasks: string[];
}

/** worker_idle: how long it has had nothing to do, and its Tasks. */
export function workerIdleText(s: WorkerIdleInput): string {
  return `Worker ${s.worker} has been idle for ${spanText(s.lastedMs)} (since ${s.since}). Its Tasks: ${taskList(s.tasks)}.`;
}

export function conversationIdleText(s: WorkerIdleInput): string {
  return `Worker ${s.worker} has been waiting while taken over by the user for ${spanText(s.lastedMs)} (since ${s.since}). Its Tasks: ${taskList(s.tasks)}.`;
}

export interface QuietInput {
  /** The how-manyth time the Router is woken with nothing moving. */
  count: number;
  /** The Tasks not done. */
  tasks: { id: string; status: string }[];
  /** Every active Worker's state. */
  workers: { name: string; state: string }[];
}

/** quiet: Tasks not done and the ball nowhere; which Tasks, and where the Workers are. */
export function quietText(q: QuietInput): string {
  const workers = q.workers.length ? q.workers.map((w) => `${w.name} (${w.state})`).join(', ') : 'none';
  return [
    'Nothing is moving: no Worker is working or waiting, no Question or blocking Flag is open, no reminder is set and nothing is on ' +
      'its way to you, yet some Tasks are not done.' +
      (q.count > 1 ? ` This is reminder ${q.count}; nothing has moved since the last one.` : ''),
    `Not done: ${q.tasks.map((t) => `${t.id} (${t.status})`).join(', ')}.`,
    `Active Workers: ${workers}.`,
  ].join('\n');
}
