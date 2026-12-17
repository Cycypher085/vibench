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
  tasks: (WorkerBackgroundTask & { lastedMs: number })[];
}

export const waitingText = (since: string) => 'waiting for background tasks since ' + since;

export function backgroundLines({ tasks }: BackgroundInput): string[] {
  const lines = tasks.slice(0, 5).map(({ description, startedAt, timedOut, lastedMs }) => {
    const duration = spanText(lastedMs);
    return (
      '- ' +
      [
        description,
        `running for ${duration} (since ${startedAt})`,
        timedOut && 'exceeded its foreground time limit and was moved to the background',
      ]
        .filter(Boolean)
        .join(' · ')
    );
  });
  if (tasks.length > 5) lines.push(`- ${tasks.length - 5} more`);
  return lines;
}

/** The fields of read <Worker>. */
export function backgroundFields(input?: BackgroundInput) {
  return input ? { 'Background tasks': [input.tasks.length, ...backgroundLines(input)].join('\n') } : {};
}

export function backgroundText(input?: BackgroundInput): string[] {
  return input ? ['Background tasks: ' + input.tasks.length, ...backgroundLines(input)] : [];
}
