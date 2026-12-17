// Bun 1.4.2's `expect` measured against Vitest's, and what is done about each difference:
// - toMatchObject with an asymmetric matcher (expect.any …) that passes writes the matcher into the received object
//   (experiments/sessions-on-bun/server/q2/to-match-object.test.ts): the matcher gets a copy.
// - expect(promise).rejects / .resolves wait synchronously at the line that builds the assertion: a test that keeps
//   the assertion in a variable and moves a fake clock before awaiting it hangs (M10: push.test.ts,
//   session-stop.test.ts). Here matching starts once the promise has settled, as in Vitest.
// - expect.poll, expect.soft and toMatchFileSnapshot are missing.
// - `bun test -u` does not reach the test process (not in argv), so toMatchFileSnapshot records only when
//   VIBENCH_UPDATE_SNAPSHOTS=1 is in the environment.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { expect as bunExpect } from 'bun:test';
import { vi } from './timers.ts';
import { stopwatch } from './wait.ts';

/** A Bun assertion with its matchers looked up by name. */
type Assertion = Record<string, any> & { not: Record<string, any> };
type PollOptions = { timeout?: number; interval?: number };

/** A copy of plain objects and arrays, so that a matcher written into it does not reach the test's value. */
function copy(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(copy);
  if (value === null || typeof value !== 'object') return value;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copy(item)]));
}

function assertion(value: unknown, message?: string): Assertion {
  const native = bunExpect(value, message) as unknown as Assertion;
  return new Proxy(native, {
    // Bun's assertion is a native object: read members from it, not through the proxy, and call them on it.
    get(target, key) {
      if (key === 'toMatchObject')
        return (...args: unknown[]) => (bunExpect(copy(value), message) as unknown as Assertion).toMatchObject(...args);
      if (key === 'rejects' || key === 'resolves') return settled(value, message, key);
      const member = Reflect.get(target, key);
      return typeof member === 'function' ? (...args: unknown[]) => Reflect.apply(member, target, args) : member;
    },
  });
}

/** `.rejects` / `.resolves` whose matchers run once the promise has settled. */
function settled(value: unknown, message: string | undefined, kind: 'rejects' | 'resolves') {
  // As in Vitest: a function is called for its promise, anything without `then` is refused on the spot.
  const promise = typeof value === 'function' ? value() : value;
  if (typeof promise?.then !== 'function')
    throw new TypeError(`You must provide a Promise to expect() when using .${kind}, not '${typeof promise}'.`);
  const matchers = (negate: boolean): object =>
    new Proxy(
      {},
      {
        get(_target, matcher: string) {
          if (matcher === 'not') return matchers(!negate);
          return async (...args: unknown[]) => {
            let outcome: unknown;
            try {
              outcome = await promise;
            } catch (error) {
              if (kind === 'resolves')
                throw new Error(`promise rejected "${String(error)}" instead of resolving`, { cause: error });
              // toThrow* takes a function: hand it one that throws the reason, as Vitest checks the reason itself.
              const subject = matcher.startsWith('toThrow')
                ? () => {
                    throw error;
                  }
                : error;
              const check = assertion(subject, message);
              return (negate ? check.not : check)[matcher](...args);
            }
            if (kind === 'rejects') throw new Error(`promise resolved "${String(outcome)}" instead of rejecting`);
            const check = assertion(outcome, message);
            return (negate ? check.not : check)[matcher](...args);
          };
        },
      },
    );
  return matchers(false);
}

/**
 * Vitest's expect.poll: read again until the matcher passes or `timeout` ends, then fail with the last error. Like
 * vi.waitFor it moves a fake clock by `interval` before each retry. The interval is 5 ms, Server's Vitest setting
 * (vitest.config.ts); Vitest's own default is 50.
 */
function poll(read: () => unknown, options: PollOptions = {}) {
  const { timeout = 1000, interval = 5 } = options;
  const matchers = (negate: boolean): Record<string, any> =>
    new Proxy(
      {},
      {
        get(_target, matcher: string) {
          if (matcher === 'not') return matchers(!negate);
          return async (...args: unknown[]) => {
            const time = stopwatch();
            for (;;) {
              try {
                const check = assertion(await read());
                return await (negate ? check.not : check)[matcher](...args);
              } catch (error) {
                if (time.elapsed() >= timeout) throw error;
              }
              if (vi.isFakeTimers()) vi.advanceTimersByTime(interval);
              await time.sleep(interval);
            }
          };
        },
      },
    );
  return matchers(false);
}

/**
 * Vitest's toMatchFileSnapshot: compare with the file next to the test. Unlike Vitest, a missing file fails instead
 * of being written: files are written only with VIBENCH_UPDATE_SNAPSHOTS=1.
 */
function toMatchFileSnapshot(received: unknown, path: string) {
  const file = resolve(dirname(Bun.main), path);
  if (process.env.VIBENCH_UPDATE_SNAPSHOTS === '1') {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, String(received));
    return { pass: true, message: () => `recorded ${file}` };
  }
  let expected: string;
  try {
    expected = readFileSync(file, 'utf8');
  } catch {
    return {
      pass: false,
      message: () => `snapshot file missing: ${file} (VIBENCH_UPDATE_SNAPSHOTS=1 records it)`,
    };
  }
  return {
    pass: String(received) === expected,
    message: () => `does not match ${file} (VIBENCH_UPDATE_SNAPSHOTS=1 records it)`,
  };
}

bunExpect.extend({ toMatchFileSnapshot });

export const expect = Object.assign(assertion, bunExpect, {
  // Not soft: the first failure ends the test. A failing soft assertion still fails the test, only sooner.
  soft: assertion,
  poll,
}) as unknown as typeof bunExpect & { soft: typeof bunExpect; poll: typeof poll };
