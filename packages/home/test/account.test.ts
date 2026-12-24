// The account's home directory as the user database has it, whatever HOME says (src/account.ts). The Linux lines were
// read on Ubuntu 24.04 (2026-12-23), where Bun's os.userInfo().homedir follows HOME as it does on macOS.
import { describe, expect, it } from '@vibench/test-kit';
import { accountHome } from '../src/account.ts';

/** Stands in for the program that asks the database; notes what was run. */
function asked(stdout: string, status = 0) {
  const calls: string[][] = [];
  const run = (program: string, args: string[]) => {
    calls.push([program, ...args]);
    return { status, stdout, stderr: status ? 'no such user' : '' };
  };
  return { calls, run };
}

describe('accountHome', () => {
  it('asks getent for this uid on Linux: id has no -P there', () => {
    const { calls, run } = asked('vibench-test:x:1000:1001:Vibench, test:/home/vibench-test:/bin/bash\n');
    expect(accountHome('linux', run)).toBe('/home/vibench-test');
    expect(calls).toEqual([['/usr/bin/getent', 'passwd', String(process.getuid!())]]);
  });

  it('asks id -P on macOS', () => {
    const { calls, run } = asked('me:********:501:20::0:0:Me:/Users/me:/bin/zsh\n');
    expect(accountHome('darwin', run)).toBe('/Users/me');
    expect(calls).toEqual([['/usr/bin/id', '-P']]);
  });

  it.each(['linux', 'darwin'] as const)('says so when %s does not answer: the guard must not be skipped', (platform) => {
    for (const { run } of [asked('', 2), asked(''), asked('a:b:c:d:e:relative:g:relative:i\n')])
      expect(() => accountHome(platform, run)).toThrow("cannot read this account's home directory");
  });
});
