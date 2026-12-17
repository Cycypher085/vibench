import { expect, it } from 'vitest';
import { offerCompaction } from '../src/lib/compaction.ts';
import { at, session } from './support/items.ts';

it('只在空闲或暂停连接时，提示已过期且至少十万 tokens 的上下文', () => {
  const idle = session({ busy: false, contextUsage: { percent: 50, usedTokens: 100_000, cacheTtlMinutes: 5 }, promptCacheExpiresAt: at(300) });
  const now = Date.parse(at(300));
  expect(offerCompaction(idle, now)).toBe(true);
  expect(offerCompaction({ ...idle, status: 'interrupted', paused: true, canResume: true }, now)).toBe(true);
  expect(offerCompaction(idle, now - 1)).toBe(false);
  for (const changed of [
    { busy: true }, { contextUsage: null }, { promptCacheExpiresAt: null }, { status: 'ended' },
    { waitingForUser: 'plan' as const }, { compaction: { since: at(0) } },
    { contextUsage: { ...idle.contextUsage!, usedTokens: 99_999 } },
  ]) expect(offerCompaction({ ...idle, ...changed }, now)).toBe(false);
});
