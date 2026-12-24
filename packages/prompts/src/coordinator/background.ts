import type { WorkerBackgroundTask } from '@vibench/http';

/** A span as the Router reads it: whole minutes, hours past an hour. */
export function spanText(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  if (minutes < 60) return unit(minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return unit(hours, 'hour') + (rest ? ' ' + unit(rest, 'minute') : '');
}

export interface BackgroundInput {
  /** quietMs: since its output last grew. */
  tasks: (WorkerBackgroundTask & { lastedMs: number; quietMs?: number })[];
}
type Task = BackgroundInput['tasks'][number];

export const waitingText = (since: string) => 'waiting for background tasks since ' + since;

const joined = (parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' · ');

function taskLine({ description, startedAt, timedOut, lastedMs }: Task, more?: string | false): string {
  return (
    '- ' +
    joined([
      description,
      `running for ${spanText(lastedMs)} (since ${startedAt})`,
      timedOut && 'exceeded its foreground time limit and was moved to the background',
      more,
    ])
  );
}

/** For who may look into it: what runs, and how far its output has got. A record from before the fields has neither. */
function evidenceLines({ taskType, command, outputPath, outputBytes, quietMs }: Task): string[] {
  const output =
    outputBytes === undefined
      ? 'unknown'
      : quietMs === undefined
        ? 'none since start'
        : `last ${spanText(quietMs)} ago`;
  return [
    ...(command ? ['  Command: ' + command] : []),
    ...(taskType === 'local_bash' ? ['  Output: ' + joined([output, outputPath])] : []),
  ];
}

function firstTasks({ tasks }: BackgroundInput, linesOf: (task: Task) => string[]): string[] {
  const lines = tasks.slice(0, 5).flatMap(linesOf);
  if (tasks.length > 5) lines.push(`- ${tasks.length - 5} more`);
  return lines;
}

/** For the Worker that started them: it knows its commands, not that one has printed nothing. */
export function ownBackgroundLines(input: BackgroundInput): string[] {
  return firstTasks(input, (task) => [taskLine(task, task.outputBytes === 0 && 'no output since it started')]);
}

export function backgroundLines(input: BackgroundInput): string[] {
  return firstTasks(input, (task) => [taskLine(task), ...evidenceLines(task)]);
}

/** The fields of read <Worker>. */
export function backgroundFields(input?: BackgroundInput) {
  return input ? { 'Background tasks': [input.tasks.length, ...backgroundLines(input)].join('\n') } : {};
}

export interface ProcessInput {
  pid: number;
  leaderAlive: boolean;
  members: number;
  cpuPercent: number | null;
  rssBytes: number;
  /** Since the sample was taken. */
  sampledMs: number;
}

/** A Worker's process group; a sample is at most half a minute old while its device is there. */
export function processText({ pid, leaderAlive, members, cpuPercent, rssBytes, sampledMs }: ProcessInput): string {
  const seconds = Math.max(0, Math.floor(sampledMs / 1000));
  const sampled = seconds < 120 ? `${seconds} second${seconds === 1 ? '' : 's'}` : spanText(sampledMs);
  return (
    joined([
      `pid ${pid}` + (leaderAlive ? '' : ' has exited'),
      `${members} process${members === 1 ? '' : 'es'}` + (leaderAlive ? '' : ' left'),
      cpuPercent !== null && `CPU ${Math.round(cpuPercent * 10) / 10}%`,
      `memory ${Math.round(rssBytes / 1024 / 1024)} MB`,
    ]) + ` (sampled ${sampled} ago)`
  );
}

export function backgroundText(input?: BackgroundInput): string[] {
  return input ? ['Background tasks: ' + input.tasks.length, ...backgroundLines(input)] : [];
}
