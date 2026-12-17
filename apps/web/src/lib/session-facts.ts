import type { CoordinatorDetail } from './api/types.ts';
import { formatSpan } from './format.ts';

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
  if (usage === null || usage.percent === null) return '还没有';
  const used = `${Math.round(usage.percent)}%`;
  return usage.windowTokens ? `${used} (${windowWords(usage.windowTokens)})` : used;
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
  session: CoordinatorSession,
  now: number,
  endedAt: string | null,
): { total: string; last: string | null } {
  const until = endedAt === null ? now : Date.parse(endedAt);
  return {
    total: formatSpan(until - Date.parse(session.startedAt)),
    last:
      endedAt !== null || session.lastActivityAt === null ? null : `${exactSpan(now - Date.parse(session.lastActivityAt))}前`,
  };
}
