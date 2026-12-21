import type { CoordinatorDetail } from './api/types.ts';
import type { WorkerView } from './coordinator-view.ts';
import { formatSpan, formatWhen } from './format.ts';

// What the title menu says of the session a Coordinator is on (kb/plans/2026-12-16-title-menu-config/index.md):
// the effort it really runs at, how full its context is, how long it has been there and since it last said
// or heard anything. The seconds are counted in the browser; the server pushes the two times they start from.

export type CoordinatorSession = NonNullable<CoordinatorDetail['router']['session']>;

/** Whole millions as M (1M), any other size in K (400K). */
export function windowWords(tokens: number): string {
  return tokens > 0 && tokens % 1_000_000 === 0 ? `${tokens / 1_000_000}M` : `${Math.round(tokens / 1000)}K`;
}

/** 5% (1M); without a window the share alone, and nothing measured yet says so. */
export function contextWords(usage: CoordinatorSession['contextUsage']): string {
  if (usage?.percent == null) return usage?.usedTokens != null ? '—' : '还没有';
  const used = `${Math.round(usage.percent)}%`;
  return usage.windowTokens ? `${used} (${windowWords(usage.windowTokens)})` : used;
}

export const thresholdWords = (tokens: number) => `${tokens / 1000}K`;

export function maxThreshold(capacity: number | null) {
  return Math.max(0, Math.ceil((capacity ?? 0) / 1000) - 1) * 1000;
}

/** x is the handle centre, excluding the dashed extension from the track width. */
export function dragThreshold(x: number, width: number, capacity: number, baseline: number, saved: number) {
  if (x > width && saved > capacity) return saved;
  if (x <= 0) return 1000;
  const max = maxThreshold(capacity);
  if (x >= width) return max;
  if (baseline > 0 && baseline < capacity && Math.abs(x - (width * baseline) / capacity) <= 3) return baseline;
  return Math.min(max, Math.max(1000, Math.round((x * capacity) / width / 1000) * 1000));
}

export function keyThreshold(key: string, tokens: number, max: number) {
  switch (key) {
    case 'Home':
      return 1000;
    case 'End':
      return max;
    case 'ArrowLeft':
    case 'ArrowDown':
      return Math.min(max, Math.max(1000, (Math.ceil(tokens / 1000) - 1) * 1000));
    case 'ArrowRight':
    case 'ArrowUp':
      return tokens >= max ? tokens : (Math.floor(tokens / 1000) + 1) * 1000;
    default:
      return null;
  }
}

export function contextMeter(
  usage: CoordinatorSession['contextUsage'],
  tokens: number | null,
  now?: Date,
  measured = true,
) {
  const capacity = usage?.windowTokens && usage.windowTokens > 0 ? usage.windowTokens : null;
  const percent = usage?.percent == null ? null : Math.min(100, Math.max(0, usage.percent));
  const used = usage?.usedTokens;
  const hasReading = used != null || percent !== null;
  return {
    percent,
    marker: percent !== null && tokens !== null && capacity && tokens <= capacity ? (tokens / capacity) * 100 : null,
    outside: tokens !== null && capacity !== null && tokens > capacity,
    above: measured && tokens !== null && used != null && used > tokens,
    amount:
      used != null
        ? `上下文${measured ? '已用' : '估算用量'} ${used.toLocaleString('en-US')} token`
        : hasReading
          ? ''
          : '暂时没有读数',
    updated: usage && hasReading ? `${formatWhen(usage.at, now)}更新` : '',
    limit: tokens === null ? null : tokens % 1000 ? tokens.toLocaleString('en-US') : windowWords(tokens),
  };
}

const UNITS: [seconds: number, name: string][] = [
  [86_400, '天'],
  [3600, '小时'],
  [60, '分'],
  [1, '秒'],
];

/** To the second, from the largest unit there is: 2 分 13 秒, 1 小时 0 分 5 秒. Never below 0 秒, a browser's clock can be behind. */
export function exactSpan(ms: number): string {
  let left = Math.max(0, Math.floor(ms / 1000));
  const parts: string[] = [];
  for (const [seconds, name] of UNITS) {
    const count = Math.floor(left / seconds);
    left -= count * seconds;
    if (count > 0 || parts.length > 0 || seconds === 1) parts.push(`${count} ${name}`);
  }
  return parts.join(' ');
}

/** The effort it runs at: as the Agent told, else as it was asked for; null when neither is known. */
export function sessionEffort(session: CoordinatorSession): string | null {
  return session.observedEffort ?? session.choice.effort;
}

/** Total and Last at `now`. After an End the total stands still and there is no Last. */
export function sessionTimes(
  session: Pick<CoordinatorSession, 'startedAt' | 'lastActivityAt'>,
  now: number,
  endedAt: string | null,
): { total: string; last: string | null } {
  const until = endedAt === null ? now : Date.parse(endedAt);
  return {
    total: formatSpan(until - Date.parse(session.startedAt)),
    last:
      endedAt !== null || session.lastActivityAt === null
        ? null
        : `${exactSpan(now - Date.parse(session.lastActivityAt))}前`,
  };
}

export function workerTimes(
  worker: Pick<WorkerView, 'sessions' | 'currentSession' | 'lastActivityAt'>,
  now: number,
  endedAt: string | null,
) {
  const session = worker.currentSession
    ? worker.sessions.find(({ id }) => id === worker.currentSession?.id)
    : worker.sessions.findLast((item) => item.endedAt !== null);
  if (!session) return { total: '—', last: null };
  return sessionTimes(
    { startedAt: session.startedAt, lastActivityAt: worker.lastActivityAt },
    now,
    session.endedAt ?? endedAt,
  );
}
