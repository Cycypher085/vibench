import type { ThreadEntry } from './coordinator-thread.ts';

// The records of Workers' processes that went away with the Dispatcher and came back, as the Thread says
// them. One restart writes a few, seconds apart: they read as one line. Nothing in them tells why the
// Dispatcher restarted (a release, the Mac, by hand), so the line does not say.

/** Records of one restart, next to each other, drawn as one line. */
export interface ThreadRestart {
  kind: 'restart';
  entries: ThreadEntry[];
}

/** How far apart two records next to each other can be and still be of one restart; seen on live: 12 s. */
const NEARBY_MS = 60_000;

/** The Worker a system record is about. The Server writes it `from` the system, the name first in `links`. */
export function workerOf(entry: ThreadEntry): string {
  return entry.from === 'system' ? (entry.links[0] ?? 'Worker') : entry.from;
}

type ProcessEvent = { event: 'ended'; reason: string } | { event: 'recovered'; lostTasks: number };

/** A record of a Worker's process gone or back; null for anything else. */
function processEvent(entry: ThreadEntry): ProcessEvent | null {
  if (entry.kind !== 'system.event') return null;
  const { content } = entry;
  return content.event === 'ended' || content.event === 'recovered' ? content : null;
}

/** One that can be of a restart: not a process that failed by itself, nor a preview, whose row offers the rest. */
function ofRestart(entry: ThreadEntry): boolean {
  const event = processEvent(entry);
  return event !== null && !entry.truncated && (event.event === 'recovered' || event.reason === 'lost');
}

/** Whether `next` goes on with the restart of `held`: soon after it, and its Worker not gone or back twice. */
function goesOn(held: readonly ThreadEntry[], next: ThreadEntry): boolean {
  if (Math.abs(Date.parse(next.at) - Date.parse(held.at(-1)!.at)) > NEARBY_MS) return false;
  const last = held.findLast((entry) => workerOf(entry) === workerOf(next));
  return !last || (processEvent(last)!.event === 'ended' && processEvent(next)!.event === 'recovered');
}

/** Rows as drawn: two or more records of one restart next to each other become one; the rest stay as they are. */
export function mergeRestarts<Row extends ThreadEntry | { kind: string }>(
  rows: readonly Row[],
): (Row | ThreadRestart)[] {
  const out: (Row | ThreadRestart)[] = [];
  let held: ThreadEntry[] = [];
  const flush = () => {
    if (held.length > 1) out.push({ kind: 'restart', entries: held });
    else out.push(...(held as Row[]));
    held = [];
  };
  for (const row of rows) {
    const entry = 'seq' in row ? (row as ThreadEntry) : null;
    if (!entry || !ofRestart(entry)) {
      flush();
      out.push(row);
      continue;
    }
    if (held.length > 0 && !goesOn(held, entry)) flush();
    held.push(entry);
  }
  flush();
  return out;
}

/**
 * What these records say together, one or several: who came back, with the background tasks each lost, then
 * who is gone with no record here of coming back.
 */
export function restartWords(entries: readonly ThreadEntry[]): string {
  const lost = new Map<string, number | null>();
  for (const entry of entries) {
    const event = processEvent(entry);
    if (event) lost.set(workerOf(entry), event.event === 'recovered' ? event.lostTasks : null);
  }
  const back = [...lost].flatMap(([name, tasks]) => (tasks === null ? [] : [{ name, tasks }]));
  const gone = [...lost].flatMap(([name, tasks]) => (tasks === null ? [name] : []));
  const parts: string[] = [];
  if (back.length === 1) {
    const { name, tasks } = back[0]!;
    parts.push(`${name} 的进程停过，已恢复${tasks > 0 ? `，丢了 ${tasks} 个后台任务` : ''}`);
  } else if (back.length > 1) {
    const names = back.map(({ name, tasks }) => (tasks > 0 ? `${name}（丢了 ${tasks} 个后台任务）` : name));
    parts.push(`${back.length} 个 Worker 的进程停过，已恢复：${names.join('、')}`);
  }
  if (gone.length === 1) parts.push(`${gone[0]} 的进程停了`);
  else if (gone.length > 1) parts.push(`${gone.length} 个 Worker 的进程停了：${gone.join('、')}`);
  return parts.join('；');
}
