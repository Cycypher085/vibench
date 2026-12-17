// Q10: lib/vitest-shim.ts plus what the full Server run showed it still lacks (Bun 1.4.2):
// - `expect(promise).rejects/resolves.<matcher>` waits synchronously in Bun at the line that builds it; a test that
//   keeps the assertion in a variable and moves a fake clock before awaiting it hangs (M10: push.test.ts,
//   session-stop.test.ts). Here the assertion only starts when the promise settles, as in Vitest.
// - `afterAll((context, suite) => …)`: Vitest hands the file's suite (tests with mode and result) to the hook;
//   Bun passes nothing (agent-messages/support.ts reads suite.tasks). Here tests registered through this module's
//   `it`/`test` are tracked per file and given to the hook in Vitest's shape.
// - `vi.advanceTimersByTime(ms)` over 2^32 - 1 ms throws in Bun (tunnel-stream.test.ts waits 180 days); stepped.
import { afterAll as bunAfterAll, expect as bunExpect, it as bunIt, test as bunTest } from 'vitest';
import { expect as shimExpect, vi as shimVi } from '../lib/vitest-shim.ts';

export * from '../lib/vitest-shim.ts';

type Task = { type: 'test'; name: string; mode: 'run' | 'skip' | 'todo'; result?: { state: 'pass' | 'fail' } };
const tasksByFile = new Map<string, Task[]>();

/** The test file that called: the per-file registry is keyed by it (Bun runs many files in one process). */
function callerTestFile(): string {
  const stack = new Error().stack ?? '';
  return /(\/[^\s()]+\.test\.ts):\d+/.exec(stack)?.[1] ?? '?';
}

function track(name: string, fn: ((...args: any[]) => unknown) | undefined, mode: Task['mode'] = 'run') {
  const task: Task = { type: 'test', name, mode };
  const file = callerTestFile();
  tasksByFile.set(file, [...(tasksByFile.get(file) ?? []), task]);
  if (!fn) return fn;
  // Keep the arity at 0: Bun treats a function that takes an argument as one that calls done().
  return async () => {
    try {
      await fn();
      task.result = { state: 'pass' };
    } catch (error) {
      task.result = { state: 'fail' };
      throw error;
    }
  };
}

function wrapTest<T extends typeof bunIt>(base: T): T {
  const wrapped = (name: string, fn?: any, options?: any) => base(name, track(name, fn) as any, options);
  return new Proxy(base, {
    apply: (_target, _this, args: any[]) => (wrapped as any)(...args),
    get(target, key) {
      if (key === 'each')
        return (table: any) => (name: string, fn: any, options?: any) =>
          target.each(table)(
            name,
            ((...args: any[]) => (track(name, () => fn(...args)) as () => Promise<void>)()) as any,
            options,
          );
      if (key === 'skip' || key === 'todo')
        return (name: string, ...rest: any[]) => {
          track(name, undefined, key);
          return (target as any)[key](name, ...rest);
        };
      return Reflect.get(target, key);
    },
  }) as T;
}

export const it = wrapTest(bunIt);
export const test = wrapTest(bunTest as typeof bunIt);

export function afterAll(fn: (context: object, suite: { tasks: Task[] }) => unknown, timeout?: number) {
  const file = callerTestFile();
  return bunAfterAll(() => fn({}, { tasks: tasksByFile.get(file) ?? [] }) as any, timeout);
}

/** rejects/resolves that start matching only once the promise has settled. */
function lazySettled(value: unknown, message: string | undefined, kind: 'rejects' | 'resolves', negate = false) {
  return new Proxy(
    {},
    {
      get(_target, matcher: string) {
        if (matcher === 'not') return lazySettled(value, message, kind, !negate);
        return async (...args: unknown[]) => {
          let settled: unknown;
          try {
            settled = await value;
          } catch (error) {
            if (kind === 'resolves') throw new Error(`expected the promise to resolve, it rejected: ${String(error)}`);
            // toThrow wants a function, as `rejects.toThrow` in Vitest checks the rejection reason
            const thrower = matcher.startsWith('toThrow');
            const assertion = shimExpect(
              thrower
                ? () => {
                    throw error;
                  }
                : error,
              message,
            );
            return ((negate ? assertion.not : assertion) as any)[matcher](...args);
          }
          if (kind === 'rejects') throw new Error(`expected the promise to reject, it resolved: ${String(settled)}`);
          const assertion = shimExpect(settled, message);
          return ((negate ? assertion.not : assertion) as any)[matcher](...args);
        };
      },
    },
  );
}

const lazyExpect = (value: unknown, message?: string) => {
  const assertion = shimExpect(value, message);
  return new Proxy(assertion, {
    get(target, key) {
      if (key === 'rejects' || key === 'resolves') return lazySettled(value, message, key);
      return Reflect.get(target, key);
    },
  });
};

export const expect = Object.assign(lazyExpect, bunExpect, shimExpect) as typeof shimExpect;

const MAX_TIMER = 2 ** 31 - 1;
export const vi = Object.assign(Object.create(null), shimVi, {
  advanceTimersByTime(ms: number) {
    for (let left = ms; left > 0; left -= MAX_TIMER) shimVi.advanceTimersByTime(Math.min(left, MAX_TIMER));
    return vi;
  },
}) as typeof shimVi;
