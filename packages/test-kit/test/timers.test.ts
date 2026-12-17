// Runs under Vitest (the reference) and under bun test (src/timers.ts): both must pass.
import { afterEach, describe, expect, it, vi } from '@vibench/test-kit';

afterEach(() => {
  vi.useRealTimers();
});

describe('advanceTimersByTimeAsync', () => {
  it('fires a timer set after an await inside an earlier timer, within the same advance', async () => {
    vi.useFakeTimers();
    const seen: string[] = [];
    setTimeout(async () => {
      await Promise.resolve();
      seen.push('first');
      setTimeout(() => seen.push('second'), 10);
    }, 10);
    await vi.advanceTimersByTimeAsync(19);
    expect(seen).toEqual(['first']);
    await vi.advanceTimersByTimeAsync(1);
    expect(seen).toEqual(['first', 'second']);
  });

  it('moves the clock by the whole amount when nothing is pending', async () => {
    vi.useFakeTimers();
    const start = Date.now();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(Date.now() - start).toBe(60_000);
  });
});

describe('advanceTimersByTime', () => {
  it('moves the clock past 2^32 - 1 ms in one call', () => {
    vi.useFakeTimers();
    const start = Date.now();
    const days180 = 180 * 24 * 60 * 60 * 1000;
    vi.advanceTimersByTime(days180);
    expect(Date.now() - start).toBe(days180);
  });
});

describe('waitFor', () => {
  it('retries until the check stops throwing and returns its value', async () => {
    let calls = 0;
    const value = await vi.waitFor(
      () => {
        calls += 1;
        if (calls < 3) throw new Error('not yet');
        return 'ready';
      },
      { interval: 5 },
    );
    expect(value).toBe('ready');
    expect(calls).toBe(3);
  });

  it('fails with the last error once the timeout has passed', async () => {
    let caught: unknown;
    try {
      await vi.waitFor(
        () => {
          throw new Error('still not');
        },
        { timeout: 30, interval: 5 },
      );
    } catch (error) {
      caught = error;
    }
    expect((caught as Error).message).toBe('still not');
  });

  it('moves a fake clock by the interval on each retry', async () => {
    vi.useFakeTimers();
    let done = false;
    setTimeout(() => (done = true), 200);
    await vi.waitFor(
      () => {
        if (!done) throw new Error('not yet');
      },
      { timeout: 1000, interval: 50 },
    );
    expect(done).toBe(true);
  });
});

describe('stubEnv', () => {
  it('sets and removes variables, and unstubAllEnvs puts the first values back', () => {
    process.env.TEST_KIT_A = 'original';
    delete process.env.TEST_KIT_B;
    vi.stubEnv('TEST_KIT_A', 'stubbed');
    vi.stubEnv('TEST_KIT_A', undefined);
    vi.stubEnv('TEST_KIT_B', 'new');
    expect(process.env.TEST_KIT_A).toBeUndefined();
    expect(process.env.TEST_KIT_B).toBe('new');
    vi.unstubAllEnvs();
    expect(process.env.TEST_KIT_A).toBe('original');
    expect('TEST_KIT_B' in process.env).toBe(false);
    delete process.env.TEST_KIT_A;
  });
});

describe('hoisted and mocked', () => {
  it('hoisted returns what the factory makes; mocked returns its argument', () => {
    // Not written as a direct call on `vi`: Vitest would try to hoist it, and refuses to when `vi` is imported from
    // another module than 'vitest' (the two Server files with vi.mock keep that import for this reason).
    const utils = vi;
    const made = utils.hoisted(() => ({ made: true }));
    expect(made).toEqual({ made: true });
    const fn = () => 1;
    expect(utils.mocked(fn)).toBe(fn);
  });
});
