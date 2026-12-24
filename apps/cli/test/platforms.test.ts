// The command line on a device that is not an Apple Silicon Mac (kb/plans/2026-12-22-device-pack.md, D6): it reads
// and writes Issues like everywhere, and refuses to install or run the host. The platform is faked by a preload.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { constants, closeSync, openSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ADMIN_COMMANDS, HIDDEN_ENTRIES, OPS_COMMANDS } from '../src/admin/commands.ts';
import { hostRefusal } from '../src/host-refusal.ts';
import { tryLock } from '../src/flock.ts';
import { fakeServer } from './support/fake-server.ts';
import { ENTRY, sessionEnv, tempDir } from './support/run.ts';

const LINUX = { platform: 'linux', arch: 'x64' };
const MAC = { platform: 'darwin', arch: 'arm64' };

const server = fakeServer();
let dir: ReturnType<typeof tempDir>;
beforeAll(() => {
  dir = tempDir('vibench-cli-platform-');
  const set = (name: string, value: string) => `Object.defineProperty(process, '${name}', { value: '${value}' });\n`;
  writeFileSync(join(dir.path, 'linux.ts'), set('platform', 'linux') + set('arch', 'x64'));
});
afterAll(() => {
  server.stop();
  dir.remove();
});

async function onLinux(args: string[], env: Record<string, string> = {}) {
  const child = Bun.spawn([process.execPath, '--preload', join(dir.path, 'linux.ts'), ENTRY, ...args], {
    env: { PATH: process.env.PATH, HOME: dir.path, BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0', ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, code };
}

describe('the host is installed and run on an Apple Silicon Mac only', () => {
  test('every management command and hidden entry is refused elsewhere, nothing else is', () => {
    for (const name of [...ADMIN_COMMANDS, ...OPS_COMMANDS, ...HIDDEN_ENTRIES]) {
      expect(hostRefusal(name, MAC)).toBeUndefined();
      for (const machine of [LINUX, { platform: 'linux', arch: 'arm64' }, { platform: 'darwin', arch: 'x64' }])
        expect(hostRefusal(name, machine)).toContain('只能作为设备接入');
    }
    for (const name of ['issue', 'comment', 'report', 'login', 'help', 'licenses', 'skill', undefined])
      expect(hostRefusal(name, LINUX)).toBeUndefined();
  });

  test('the program refuses before it reads or starts anything, in a session and outside', async () => {
    const answers = await Promise.all([
      onLinux(['setup']),
      onLinux(['upgrade', '--from', '/nowhere']),
      onLinux(['__server']),
      onLinux(['status', '--json'], sessionEnv(server.url)),
    ]);
    for (const { code, stdout, stderr } of answers) {
      expect(stderr).toStartWith('vibench：这台机器只能作为设备接入');
      expect(stdout).toBe('');
      expect(code).toBe(1);
    }
  });

  test('help leaves out what is refused; a session reads its Issue as usual', async () => {
    const [help, all, inSession, issue] = await Promise.all([
      onLinux(['help']),
      onLinux(['help', '--all']),
      onLinux(['--help'], sessionEnv(server.url)),
      onLinux(['issue'], sessionEnv(server.url)),
    ]);
    for (const { code, stdout } of [help, all, inSession]) {
      expect(code).toBe(0);
      expect(stdout).not.toMatch(/vibench (setup|status|upgrade|uninstall)/);
    }
    expect(help.stdout).toContain('只能作为设备接入');
    expect(help.stdout).toContain('vibench login');
    expect(issue).toMatchObject({ code: 0, stderr: '' });
  });
});

describe('tryLock: the lock of the credentials where open(2) has no O_EXLOCK', () => {
  // A file for each test, and never an open that waits: a lock a failed test left behind must not hang the next.
  let files = 0;
  let lock: string;
  beforeEach(() => void (lock = join(dir.path, `lock-${++files}`)));
  const open = (flags = 0) => openSync(lock, constants.O_CREAT | constants.O_RDWR | constants.O_NONBLOCK | flags, 0o600);

  test('one holder at a time, free again when its file is closed', () => {
    const [first, second] = [open(), open()];
    expect([tryLock(first), tryLock(second)]).toEqual([true, false]);
    closeSync(first);
    expect(tryLock(second)).toBe(true);
    closeSync(second);
  });

  test.skipIf(process.platform !== 'darwin')("is the same lock as macOS's O_EXLOCK", () => {
    const O_EXLOCK = 0x20;
    const held = open(O_EXLOCK);
    const other = open();
    expect(tryLock(other)).toBe(false);
    closeSync(held);
    expect(tryLock(other)).toBe(true);
    expect(() => open(O_EXLOCK)).toThrow('EAGAIN');
    closeSync(other);
  });

  test('a process that is killed leaves no lock behind', async () => {
    const script = `import { openSync } from 'node:fs'; import { tryLock } from ${JSON.stringify(join(import.meta.dirname, '../src/flock.ts'))};
      console.log(tryLock(openSync(process.argv[1], 'r+'))); await Bun.sleep(60_000);`;
    const mine = open();
    const child = Bun.spawn([process.execPath, '-e', script, lock], { stdout: 'pipe' });
    try {
      const { value } = await child.stdout.getReader().read();
      expect(new TextDecoder().decode(value)).toBe('true\n');
      expect(tryLock(mine)).toBe(false);
    } finally {
      child.kill('SIGKILL');
      await child.exited;
    }
    expect(tryLock(mine)).toBe(true);
    closeSync(mine);
  });
});
