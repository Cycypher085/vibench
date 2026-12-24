import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from '@vibench/test-kit';

// How many workers `pnpm test` gives bun test (package.json): half the cores, at least one, VIBENCH_TEST_WORKERS
// over both (quiet mode sets it to 1). pnpm runs the script with sh, which is bash on macOS and dash on Ubuntu: dash takes
// only what POSIX has, and macOS has one too. getconf is replaced by a function here.
const script: string = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).scripts.test;

const shells = ['/bin/sh', '/bin/dash'].filter((shell) => existsSync(shell));

function workers(shell: string, cores: number, env: Record<string, string> = {}): string {
  const line = execFileSync(shell, ['-c', `getconf() { echo ${cores}; }; echo ${script}`], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH ?? '', ...env },
  });
  return /--parallel=(\S+)/.exec(line)?.[1] ?? line;
}

describe.each(shells)('pnpm test 的并行数（%s）', (shell) => {
  it('一半的核，至少 1 个', () => {
    expect([10, 9, 2, 1].map((cores) => workers(shell, cores))).toEqual(['5', '4', '1', '1']);
  });

  it('设了 VIBENCH_TEST_WORKERS 就用它', () => {
    expect(workers(shell, 10, { VIBENCH_TEST_WORKERS: '1' })).toBe('1');
    expect(workers(shell, 1, { VIBENCH_TEST_WORKERS: '3' })).toBe('3');
  });
});
