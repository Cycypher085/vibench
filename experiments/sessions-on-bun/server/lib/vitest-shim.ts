// Q2, Q8: what Bun 1.4.2's built-in `vitest` module lacks for these tests, filled in on top of it.
// Everything else is re-exported from Bun's own `vitest` (which keeps Vitest's hook order and test context).
// Missing in 1.4.2 (probe: q8/README): vi.advanceTimersByTimeAsync, vi.waitFor, vi.stubEnv, vi.unstubAllEnvs,
// vi.hoisted, vi.mocked, vi.setSystemTime (jest has it), expect.soft, expect.poll, toMatchFileSnapshot.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { expect as bunExpect, jest, vi as bunVi } from 'vitest';

export * from 'vitest';

// Captured before any test fakes them: the waits below must use the real clock.
const realSetTimeout = globalThis.setTimeout;
const realSetImmediate = globalThis.setImmediate;
const realNow = () => Number(Bun.nanoseconds() / 1e6);
const flush = async () => {
  for (let i = 0; i < 3; i++) await new Promise<void>((done) => realSetImmediate(done));
};

const envBackup = new Map<string, string | undefined>();

async function advanceTimersByTimeAsync(ms: number): Promise<void> {
  await flush();
  // 1 ms steps so that a timer scheduled after an await lands where Vitest's would; jump when nothing is pending.
  for (let left = ms; left > 0; ) {
    if (bunVi.getTimerCount() === 0) {
      bunVi.advanceTimersByTime(left);
      await flush();
      return;
    }
    bunVi.advanceTimersByTime(1);
    left -= 1;
    await flush();
  }
}

async function waitFor<T>(
  check: () => T | Promise<T>,
  options: number | { timeout?: number; interval?: number } = {},
): Promise<T> {
  const { timeout = 1000, interval = 50 } = typeof options === 'number' ? { timeout: options } : options;
  const deadline = realNow() + timeout;
  for (;;) {
    try {
      return await check();
    } catch (error) {
      if (realNow() > deadline) throw error;
      if (bunVi.isFakeTimers()) bunVi.advanceTimersByTime(interval);
      await new Promise<void>((done) => realSetTimeout(done, interval));
    }
  }
}

export const vi = Object.assign(Object.create(null) as typeof bunVi, bunVi, {
  advanceTimersByTimeAsync,
  waitFor,
  stubEnv(name: string, value: string | undefined) {
    if (!envBackup.has(name)) envBackup.set(name, process.env[name]);
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  },
  unstubAllEnvs() {
    for (const [name, value] of envBackup) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    envBackup.clear();
  },
  hoisted: <T>(make: () => T): T => make(),
  mocked: <T>(value: T): T => value,
  setSystemTime: (at: number | Date) => jest.setSystemTime(at),
  async runAllTimersAsync() {
    await flush();
    bunVi.runAllTimers();
    await flush();
  },
});

/** The test file that called: toMatchFileSnapshot paths are relative to it, as in Vitest. */
function callerTestFile(): string {
  const stack = new Error().stack ?? '';
  const match = /(\/[^\s()]+\.test\.ts):\d+/.exec(stack);
  if (!match) throw new Error('toMatchFileSnapshot: no test file on the stack');
  return match[1]!;
}

bunExpect.extend({
  toMatchFileSnapshot(received: unknown, path: string) {
    const file = resolve(dirname(callerTestFile()), path);
    let expected: string;
    try {
      expected = readFileSync(file, 'utf8');
    } catch {
      return { pass: false, message: () => `snapshot file missing: ${file}` };
    }
    const pass = String(received) === expected;
    return { pass, message: () => `does not match ${file}` };
  },
});

type Expect = typeof bunExpect;
const poll = (read: () => unknown, options: { timeout?: number; interval?: number } = {}) =>
  new Proxy(
    {},
    {
      get(_target, matcher: string) {
        if (matcher === 'not')
          return new Proxy(
            {},
            {
              get:
                (_t, m: string) =>
                (...args: unknown[]) =>
                  waitFor(async () => (bunExpect(await read()).not as any)[m](...args), { interval: 5, ...options }),
            },
          );
        return (...args: unknown[]) =>
          waitFor(async () => (bunExpect(await read()) as any)[matcher](...args), { interval: 5, ...options });
      },
    },
  );

// Bun 1.4.2: a passing toMatchObject with an asymmetric matcher writes the matcher into the received object
// (q2/to-match-object.test.ts). Hand it a copy. Off with SHIM_NO_MATCH_COPY=1 to see the bug.
const copy = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(copy);
  if (value === null || typeof value !== 'object') return value;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copy(v)]));
};
const guarded = (value: unknown, message?: string) => {
  const assertion = bunExpect(value, message);
  if (process.env.SHIM_NO_MATCH_COPY === '1') return assertion;
  return new Proxy(assertion, {
    // Bun's assertion is a native object: read from it, not through the proxy, and bind its methods to it.
    get(target, key) {
      if (key === 'toMatchObject')
        return (...args: unknown[]) => (bunExpect(copy(value), message) as any).toMatchObject(...args);
      const member = Reflect.get(target, key);
      return typeof member === 'function' ? (...args: unknown[]) => Reflect.apply(member, target, args) : member;
    },
  });
};

export const expect = Object.assign(guarded as Expect, bunExpect, {
  // Not soft: the first failure ends the test. Enough to tell whether a test passes.
  soft: guarded,
  poll,
}) as Expect & { soft: Expect; poll: typeof poll };
