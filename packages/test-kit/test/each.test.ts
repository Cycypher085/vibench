// Runs under Vitest (the reference) and under bun test (src/suite.ts): both must pass.
// What a row of `each` hands to the test, and `each` after a condition or a skip.
import { describe, expect, it } from '@vibench/test-kit';

const ran: string[] = [];
const got: unknown[][] = [];
const record =
  (label: string) =>
  (...args: unknown[]) => {
    ran.push(label);
    got.push(args);
  };

// Vitest spreads rows into arguments only when every row is an array; Bun on its own spreads each array row, so an
// `[]` row among other values reached the test as `undefined` and the test still passed
// (packages/connection/test/version.test.ts).
describe('rows that are not all arrays', () => {
  it.each([null, [], [1, 2], { a: 1 }])('row %#', record('mixed'));

  it('hand each row over whole', () => {
    expect(got.splice(0)).toStrictEqual([[null], [[]], [[1, 2]], [{ a: 1 }]]);
  });
});

describe('rows that are all arrays', () => {
  it.each([[1, 2], [3]])('row %#', record('spread'));

  it('are spread into arguments', () => {
    expect(got.splice(0)).toStrictEqual([[1, 2], [3]]);
  });
});

describe.each([null, []])('a describe row %#', (row) => {
  it('is handed over whole too', () => {
    expect(row === null || (Array.isArray(row) && row.length === 0)).toBe(true);
  });
});

describe('each after a condition or a skip', () => {
  it('starts with a clean log', () => {
    ran.length = 0;
    got.length = 0;
  });

  it.skipIf(false).each([1, 2])('skipIf(false) row %s', record('skipIf false'));
  it.skipIf(true).each([1, 2])('skipIf(true) row %s', record('skipIf true'));
  it.runIf(true).each([1])('runIf(true) row %s', record('runIf true'));
  it.runIf(false).each([1])('runIf(false) row %s', record('runIf false'));
  it.skip.each([1])('skip row %s', record('skip'));

  it('runs the rows the condition lets through, and only those', () => {
    expect(ran).toEqual(['skipIf false', 'skipIf false', 'runIf true']);
    expect(got).toStrictEqual([[1], [2], [1]]);
  });
});
