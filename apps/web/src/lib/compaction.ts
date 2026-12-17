import type { Session } from './api/types.ts';
import { formatSpan } from './format.ts';
import { canCompactSession } from './session-state.ts';

export function offerCompaction(session: Session, now: number): boolean {
  return canCompactSession(session) && (session.contextUsage?.usedTokens ?? 0) >= 100_000 &&
    session.promptCacheExpiresAt !== null && now >= Date.parse(session.promptCacheExpiresAt);
}

export function formatTokens(tokens: number): string {
  return `${Number((tokens / 10_000).toFixed(1))} 万`;
}

export function cacheNotice(session: Session, now: number): string {
  const usage = session.contextUsage!;
  const ttl = usage.cacheTtlMinutes * 60_000;
  const elapsed = now - Date.parse(session.promptCacheExpiresAt!) + ttl;
  return `距上次调用已过 ${formatSpan(elapsed)}，提示词缓存（${formatSpan(ttl)}）已过期。上下文约 ${formatTokens(usage.usedTokens)} tokens，直接发送要全部重新读入。要先压缩吗？输入的内容会保留，压缩完成后再点发送。`;
}
