// Runs under Vitest (the reference) and under bun test (src/suite.ts): both must pass.
// After hooks run last-registered first, in a suite and at the top of the file, as with Vitest's default
// sequence.hooks 'stack'. The top-level case is Server's harness.ts / host.ts: the helper's hook registers first.
import { afterEach, describe, expect, it } from '@vibench/test-kit';
import { cleanupLog } from './support/cleanup.ts';

afterEach(() => {
  cleanupLog.push('file');
});

it('runs the first test', () => {
  expect(cleanupLog).toEqual([]);
});

it('ran the file hook before the hook the helper registered on import', () => {
  expect(cleanupLog).toEqual(['file', 'helper']);
});

describe('in a suite', () => {
  const log: string[] = [];
  afterEach(() => {
    log.push('registered first');
  });
  afterEach(() => {
    log.push('registered second');
  });

  describe('nested', () => {
    afterEach(() => {
      log.push('inner');
    });
    it('runs', () => {});
  });

  it('ran the inner suite hook, then the outer ones last-registered first', () => {
    expect(log).toEqual(['inner', 'registered second', 'registered first']);
  });
});

describe.each([['a'], ['b']])('a suite per row (%s)', (row) => {
  const log: string[] = [];
  afterEach(() => {
    log.push(`${row}1`);
  });
  afterEach(() => {
    log.push(`${row}2`);
  });
  it('runs', () => {});
  it('kept its own hooks', () => {
    expect(log).toEqual([`${row}2`, `${row}1`]);
  });
});
