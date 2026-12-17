// Suites and hooks on Bun, measured against Vitest:
// - after hooks: Vitest runs the afterEach / afterAll hooks of one suite last-registered first (sequence.hooks
//   'stack'); Bun runs them in the order registered. Server's test/support/harness.ts imports host.ts, whose afterEach
//   deletes the temporary directory: on Bun it ran before harness's own, which closes the server, and the close wrote
//   to the deleted database (rl-p4-bunrun, new difference 3). Each suite keeps its hooks in a list here and the hooks
//   registered with Bun take them from the end.
// - afterAll((context, suite) => …): Vitest hands the suite with its tests (mode, result) to the hook; Bun passes
//   nothing. Tests registered through `it` / `test` here
//   are tracked per suite, nested suites included, and given to the hook as a flat list.
// - each: Vitest spreads rows into arguments only when every row is an array, and hands each row over whole otherwise;
//   Bun spreads each array row by itself, so an `[]` row among other values reached the test as `undefined`
//   (packages/connection/test/version.test.ts). In a table that mixes the two, array rows are wrapped once more.
// - it.skipIf(…).each, it.skip.each: the conditions and skip here return functions that have `each` too.
// A file's top-level suite is keyed by Bun.main, the test file being loaded or run (also when one process runs many
// files); a describe body runs in a suite of its own, child of the suite where describe was called.
import * as bun from 'bun:test';

type Mode = 'run' | 'skip' | 'todo';
type Task = { type: 'test'; name: string; mode: Mode; result?: { state: 'pass' | 'fail' } };
type AfterAll = (context: object, suite: { tasks: Task[] }) => unknown;
type Scope = { parent?: Scope; tasks: Task[]; afterEach: (() => unknown)[]; afterAll: AfterAll[] };
type Fn = (...args: any[]) => any;

const files = new Map<string, Scope>();
let inside: Scope | undefined;

const scope = (parent?: Scope): Scope => ({ parent, tasks: [], afterEach: [], afterAll: [] });

function current(): Scope {
  if (inside) return inside;
  let top = files.get(Bun.main);
  if (!top) files.set(Bun.main, (top = scope()));
  return top;
}

function register(at: Scope, name: string, mode: Mode): Task {
  const task: Task = { type: 'test', name, mode };
  for (let suite: Scope | undefined = at; suite; suite = suite.parent) suite.tasks.push(task);
  return task;
}

/** The table for Bun's `each`, such that every test gets what it gets under Vitest. */
function rows(table: any[]): any[] {
  if (table.every(Array.isArray)) return table;
  return table.map((row) => (Array.isArray(row) ? [row] : row));
}

/** The test body, recording how it ended. Arity 0: Bun treats a function that takes an argument as one that calls done. */
function tracked(task: Task, fn: Fn) {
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

function wrapTest(base: typeof bun.test) {
  const run = (name: string, fn?: Fn, options?: any) => {
    const task = register(current(), name, fn ? 'run' : 'todo');
    return fn ? base(name, tracked(task, fn), options) : base(name, fn as any, options);
  };
  const skip = (name: string, ...rest: any[]) => {
    register(current(), name, 'skip');
    return (base.skip as Fn)(name, ...rest);
  };
  skip.each = (table: any[]) => (name: string, fn: Fn, options?: any) => {
    for (const _row of table) register(current(), name, 'skip');
    return (base.skip.each(rows(table)) as Fn)(name, fn, options);
  };
  const own: Record<string, unknown> = {
    only: (name: string, fn: Fn, options?: any) =>
      base.only(name, tracked(register(current(), name, 'run'), fn), options),
    skip,
    todo: (name: string, ...rest: any[]) => {
      register(current(), name, 'todo');
      return (base.todo as Fn)(name, ...rest);
    },
    // Each row is registered when it runs, in the suite where `each` was called.
    each: (table: any[]) => (name: string, fn: Fn, options?: any) => {
      const at = current();
      return (base.each(rows(table)) as Fn)(
        name,
        (...args: any[]) => tracked(register(at, name, 'run'), () => fn(...args))(),
        options,
      );
    },
    skipIf: (condition: unknown) => (condition ? skip : wrapped),
    runIf: (condition: unknown) => (condition ? wrapped : skip),
    if: (condition: unknown) => (condition ? wrapped : skip),
  };
  const wrapped = new Proxy(run, {
    get: (_target, key) => (typeof key === 'string' && key in own ? own[key] : Reflect.get(base, key)),
  }) as unknown as typeof bun.test;
  return wrapped;
}

/** describe and its modifiers (each, skip, skipIf …): every function handed in runs as a suite body. */
function wrapDescribe(base: Fn): any {
  return new Proxy(base, {
    apply(target, self, args: unknown[]) {
      const parent = current();
      const body = (fn: Fn) =>
        function (this: unknown, ...rows: unknown[]) {
          const outer = inside;
          inside = scope(parent);
          try {
            return fn.apply(this, rows);
          } finally {
            inside = outer;
          }
        };
      // An array as first argument is the table of describe.each: a describe takes its name there.
      const result = Reflect.apply(
        target,
        self,
        args.map((arg, i) => {
          if (typeof arg === 'function') return body(arg as Fn);
          return i === 0 && Array.isArray(arg) ? rows(arg) : arg;
        }),
      );
      return typeof result === 'function' ? wrapDescribe(result) : result;
    },
    get(target, key) {
      const member = Reflect.get(target, key);
      return typeof member === 'function' ? wrapDescribe(member.bind(target)) : member;
    },
  });
}

export const it = wrapTest(bun.it);
export const test = wrapTest(bun.test);
export const describe = wrapDescribe(bun.describe) as typeof bun.describe;

export function afterEach(fn: () => unknown, timeout?: number) {
  const hooks = current().afterEach;
  const at = hooks.length;
  hooks.push(fn);
  return bun.afterEach(() => hooks[hooks.length - 1 - at]!(), timeout);
}

export function afterAll(fn: AfterAll, timeout?: number) {
  const suite = current();
  const at = suite.afterAll.length;
  suite.afterAll.push(fn);
  return bun.afterAll(() => suite.afterAll[suite.afterAll.length - 1 - at]!({}, { tasks: suite.tasks }), timeout);
}
