import { expect, it, vi } from 'vitest';
import { markAgentCheck } from '../src/live-browser-usage.ts';

it('只给本次走查的站点写统计标记', () => {
  const setItem = vi.fn();
  vi.stubGlobal('localStorage', { setItem });
  vi.stubGlobal('location', { origin: 'https://example.test' });
  try {
    markAgentCheck({ origin: 'https://other.test', key: 'usage' });
    expect(setItem).not.toHaveBeenCalled();
    markAgentCheck({ origin: location.origin, key: 'usage' });
    expect(setItem).toHaveBeenCalledWith('usage', '1');
  } finally {
    vi.unstubAllGlobals();
  }
});
