// What Bun 1.4.2's `vi` lacks, added onto Bun's own `vi` object in place: it is one shared object, so a test that
// still takes `vi` from 'vitest' (the two files with vi.mock, whose hoisting Vitest only does for that import) gets
// the same additions once this module has loaded.
import { vi as bunVi } from 'bun:test';
import { flush, stopwatch } from './wait.ts';

type WaitOptions = number | { timeout?: number; interval?: number };

// Bun throws for a single advance over 2^32 - 1 ms (tunnel-stream.test.ts moves 180 days); stay under 2^31.
const MAX_STEP = 2 ** 31 - 1;
// Keeps Bun's own advance across a second load of this module (one process can load it per test file).
const ORIGINAL = Symbol.for('@vibench/test-kit/advanceTimersByTime');

const store = bunVi as typeof bunVi & { [ORIGINAL]?: (ms: number) => unknown };
const advanceOnce: (ms: number) => unknown = (store[ORIGINAL] ??= bunVi.advanceTimersByTime.bind(bunVi));

function advanceTimersByTime(ms: number) {
  for (let left = ms; left > 0; left -= MAX_STEP) advanceOnce(Math.min(left, MAX_STEP));
  return vi;
}

/**
 * Vitest moves the clock timer by timer and lets promise callbacks run in between, so a timer set after an await
 * inside an earlier timer still fires within the same advance. Bun has no async advance: step 1 ms at a time,
 * flushing after each, and jump once no timer is pending.
 */
async function advanceTimersByTimeAsync(ms: number) {
  await flush();
  for (let left = ms; left > 0; ) {
    if (bunVi.getTimerCount() === 0) {
      advanceTimersByTime(left);
      await flush();
      return vi;
    }
    const step = Math.min(1, left);
    advanceOnce(step);
    left -= step;
    await flush();
  }
  return vi;
}

/** Vitest's vi.waitFor: retry until `check` stops throwing; with fake timers, move the clock by `interval` each time. */
async function waitFor<T>(check: () => T | Promise<T>, options: WaitOptions = {}): Promise<T> {
  const { timeout = 1000, interval = 50 } = typeof options === 'number' ? { timeout: options } : options;
  const time = stopwatch();
  for (;;) {
    try {
      return await check();
    } catch (error) {
      if (time.elapsed() >= timeout) throw error;
    }
    if (bunVi.isFakeTimers()) advanceTimersByTime(interval);
    await time.sleep(interval);
  }
}

const stubbed = new Map<string, string | undefined>();

function stubEnv(name: string, value: string | undefined) {
  if (!stubbed.has(name)) stubbed.set(name, process.env[name]);
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
  return vi;
}

function unstubAllEnvs() {
  for (const [name, value] of stubbed) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  stubbed.clear();
  return vi;
}

export const vi = Object.assign(bunVi, {
  advanceTimersByTime,
  advanceTimersByTimeAsync,
  waitFor,
  stubEnv,
  unstubAllEnvs,
  // Vitest hoists the call above the imports; Bun's mock.module patches modules already loaded, so running in place
  // is enough.
  hoisted: <T>(make: () => T): T => make(),
  mocked: <T>(value: T): T => value,
});
