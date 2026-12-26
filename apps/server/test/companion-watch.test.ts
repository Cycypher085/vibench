import { it, expect } from '@vibench/test-kit';
import { summarize } from '../src/cli/companion-watch.ts';
it('does not classify sleep or a gap in local polling as a relay disconnect', () => {
  const rows = [true, false, true, false, true].map((online, i) => ({
    at: [10, 60010, 120010, 300010, 360010][i]!,
    online,
    active: i === 0,
  }));
  expect(summarize(rows)).toEqual({
    samples: 5,
    drops: 1,
    busy: 60000,
    offline: 120000,
    gaps: [180000],
    recovery: [60000],
  });
});

import { failureKind } from '../src/cli/companion-watch.ts';
import type { RelayStatus } from '../src/relay/state.ts';
it('separates local failure from network errors and never persists arbitrary text', () => {
  expect(failureKind()).toBe('control');
  const status = { connection: 'error', stale: false } as RelayStatus;
  expect(failureKind({ ...status, lastError: 'untrusted text' })).toBe('unknown');
  expect(failureKind({ ...status, lastError: 'http_429' })).toBe('http_429');
  expect(failureKind({ ...status, lastError: 'rate_limited' })).toBe('rate_limited');
  expect(failureKind({ ...status, stale: true })).toBe('stale');
});
