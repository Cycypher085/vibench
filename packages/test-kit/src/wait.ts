// Real time on Bun while a test fakes the clock. Bun's vi.useFakeTimers works natively and goes further than
// Vitest's: setTimeout (even one taken before the test faked it), Bun.sleep, node:timers/promises, and every clock
// (Date, Bun.nanoseconds, performance.now, process.hrtime) stop. setImmediate, process.nextTick and the blocking
// Bun.sleepSync stay real (Bun 1.4.2).
import { vi } from 'bun:test';

const tick = () => new Promise<void>((done) => setImmediate(done));
const clock = () => Number(Bun.nanoseconds()) / 1e6;

/** Lets pending promise callbacks and I/O callbacks run. */
export async function flush(): Promise<void> {
  for (let i = 0; i < 3; i++) await tick();
}

/** Waits `ms` of real time. With a faked clock: 1 ms blocking sleeps, letting I/O in after each. */
async function realSleep(ms: number): Promise<void> {
  if (!vi.isFakeTimers()) return new Promise<void>((done) => setTimeout(done, ms));
  for (let left = ms; left > 0; left -= 1) {
    Bun.sleepSync(Math.min(1, left));
    await tick();
  }
}

/**
 * Real time spent since it was made, for timeouts: the clock while it runs, and at least the time slept here, which
 * is all that can be counted while the clock is faked.
 */
export function stopwatch() {
  const start = clock();
  let slept = 0;
  return {
    async sleep(ms: number) {
      await realSleep(ms);
      slept += ms;
    },
    elapsed: () => Math.max(slept, clock() - start),
  };
}
