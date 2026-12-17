// Runs under Vitest (the reference) and under bun test (src/suite.ts): both must pass.
// Compare the mode and result state of each test exposed through afterAll.
import { afterAll, describe, expect, it, test } from '@vibench/test-kit';

type Node = { type: string; mode: string; result?: { state?: string }; tasks?: Node[] };

/** The tests under a suite, nested suites flattened; Vitest nests them, the Bun side gives a flat list. */
const testsOf = (tasks: Node[]): Node[] =>
  tasks.flatMap((task) => (task.type === 'suite' ? testsOf(task.tasks!) : [task]));
const summary = (tasks: Node[]) =>
  testsOf(tasks)
    .map((task) => (task.mode === 'run' ? `run:${task.result?.state}` : task.mode))
    .sort();

const afterAllLog: string[] = [];
let seen: string[] | undefined;

describe('a suite with every kind of test', () => {
  afterAll(({}, suite) => {
    afterAllLog.push('registered first');
    seen = summary((suite as { tasks: Node[] }).tasks);
  });
  afterAll(() => {
    afterAllLog.push('registered second');
  });

  it('passes', () => {});
  test('passes too', () => {});
  it.each([[1], [2]])('row %s passes', (n) => {
    expect(n).toBeGreaterThan(0);
  });
  it.skip('is skipped', () => {});
  it.skipIf(true)('is skipped by a condition', () => {});
  it.runIf(false)('does not run by a condition', () => {});
  it.todo('is to do');
  describe('nested', () => {
    it('passes inside', () => {});
  });
});

describe('afterwards', () => {
  it('the hook saw each test with its mode, and the state of those that ran', () => {
    expect(seen).toEqual(['run:pass', 'run:pass', 'run:pass', 'run:pass', 'run:pass', 'skip', 'skip', 'skip', 'todo']);
  });

  it('ran the suite afterAll hooks last-registered first', () => {
    expect(afterAllLog).toEqual(['registered second', 'registered first']);
  });
});
