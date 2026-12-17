import { describe, expectTypeOf, it } from '@vibench/test-kit';
import type { Session } from '../src/index.ts';

// The contract of a session's context usage (kb/plans/2026-10-26-issue-column-redesign/session-context-usage.md).
// The web builds against it while the server implements it, so its shape is pinned here.

describe('session context usage HTTP contract', () => {
  it('gives the occupied tokens, percentage and cache TTL together when known', () => {
    expectTypeOf<Session['contextUsage']>().toEqualTypeOf<{
      percent: number;
      usedTokens: number;
      cacheTtlMinutes: number;
    } | null>();
  });

  it('can omit a cache deadline even with a token estimate', () => {
    expectTypeOf<Session['promptCacheExpiresAt']>().toEqualTypeOf<string | null>();
  });
});
