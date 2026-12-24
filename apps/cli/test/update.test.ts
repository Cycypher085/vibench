// Replacing the installed binary with the one the server has (spec T2: the same version as the host, up or
// down). Checked against the server's sha256 and against the version the downloaded binary reports with the
// server's version written next to it (<binary>.version, T3), atomically, and at most one try per server
// version every 10 minutes when that does not hold. Only the command line of the session's own device
// replaces itself (KI-94).
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { linkSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEVICE_HOME_VARIABLE, differs, installUpdate, ownership, type UpdateContext } from '../src/update.ts';
import { resolveVersion } from '../src/version.ts';
import { fakeServer } from './support/fake-server.ts';
import { tempDir } from './support/run.ts';

const server = fakeServer();
afterAll(() => server.stop());

let dir: ReturnType<typeof tempDir>;
let executable: string;
/** The version compiled into the downloaded binary; null: it does not run. */
let compiledIn: string | null;
/** Whether the downloaded binary reads its <binary>.version, as every binary from 0.16.0 on does. */
let readsSidecar: boolean;
const NOW = Date.parse('2026-10-24T12:00:00Z');
const NEW = new TextEncoder().encode('new binary');

beforeEach(() => {
  dir = tempDir('vibench-cli-update-');
  executable = join(dir.path, 'vibench');
  writeFileSync(executable, 'old binary', { mode: 0o755 });
  compiledIn = '0.1.0';
  readsSidecar = true;
  server.set({ download: { bytes: NEW, version: '0.2.0' } });
});
afterEach(() => dir.remove());

/** `<binary> --version`, as a compiled binary answers it. */
function versionOf(binary: string): string | null {
  if (compiledIn === null) return null;
  return readsSidecar ? resolveVersion(binary, compiledIn) : compiledIn;
}

function context(changes: Partial<UpdateContext> = {}): UpdateContext {
  return { current: '0.1.0', executable, serverUrl: server.url, now: NOW, versionOf, ...changes };
}
const installed = () => readFileSync(executable, 'utf8');
const label = () => readFileSync(`${executable}.version`, 'utf8');
const listing = () =>
  readdirSync(dir.path)
    .filter((name) => name !== '.vibench-update.json')
    .sort();

describe('differs', () => {
  test.each([
    ['0.2.0', '0.1.0', true],
    ['0.1.0', '0.2.0', true],
    ['0.16.0-local.202611131200', '0.16.0', true],
    ['0.16.0', '0.16.0-local.202611131200', true],
    ['0.1.0', '0.1.0', false],
    ['', '0.1.0', false],
    ['latest', '0.1.0', false],
    ['0.2', '0.1.0', false],
    ['v0.2.0', '0.1.0', false],
  ])('server %p, this binary %p: %p', (advertised, current, follow) => {
    expect(differs(advertised, current)).toBe(follow);
  });
});

describe('installUpdate', () => {
  test('replaces the binary and writes the version next to it, leaving nothing else behind', async () => {
    expect(await installUpdate('0.2.0', context())).toBe('installed');
    expect(installed()).toBe('new binary');
    expect(label()).toBe('0.2.0\n');
    expect(statSync(executable).mode & 0o777).toBe(0o755);
    expect(readdirSync(dir.path).sort()).toEqual(['vibench', 'vibench.version']);
  });

  test('the version comes from the server, not from the binary: one built as 0.1.0 is installed as 0.2.0', async () => {
    compiledIn = '0.1.0';
    expect(await installUpdate('0.2.0', context())).toBe('installed');
    expect(label()).toBe('0.2.0\n');
    expect(versionOf(executable)).toBe('0.2.0');
  });

  test('follows the host down, and to a prerelease', async () => {
    server.set({ download: { bytes: NEW, version: '0.0.9' } });
    expect(await installUpdate('0.0.9', context({ current: '0.1.0' }))).toBe('installed');
    expect(label()).toBe('0.0.9\n');
    const prerelease = '0.16.0-local.202611131200';
    server.set({ download: { bytes: NEW, version: prerelease } });
    expect(await installUpdate(prerelease, context({ current: '0.0.9', now: NOW + 1_000 }))).toBe('installed');
    expect(label()).toBe(prerelease + '\n');
  });

  test('a sidecar the old binary had is replaced with the new version', async () => {
    writeFileSync(`${executable}.version`, '0.1.0-local.202611010000\n');
    expect(await installUpdate('0.2.0', context({ current: '0.1.0-local.202611010000' }))).toBe('installed');
    expect(label()).toBe('0.2.0\n');
  });

  test('a download that says another version than the server advertised is not installed', async () => {
    server.set({ download: { bytes: NEW, version: '0.3.0' } });
    await expect(installUpdate('0.2.0', context())).rejects.toThrow('0.3.0');
    expect(installed()).toBe('old binary');
    expect(listing()).toEqual(['vibench']);
  });

  test('a download without a version: installed only when the binary itself says the advertised one', async () => {
    server.set({ download: { bytes: NEW } });
    compiledIn = '0.1.0';
    await expect(installUpdate('0.2.0', context())).rejects.toThrow('0.1.0');
    expect(installed()).toBe('old binary');
    expect(listing()).toEqual(['vibench']);
    compiledIn = '0.2.0';
    expect(await installUpdate('0.2.0', context({ now: NOW + 11 * 60_000 }))).toBe('installed');
    expect(label()).toBe('0.2.0\n');
  });

  test('a binary that does not read the sidecar and says another version is not installed', async () => {
    readsSidecar = false;
    compiledIn = '0.1.0';
    await expect(installUpdate('0.2.0', context())).rejects.toThrow('0.1.0');
    expect(installed()).toBe('old binary');
    expect(listing()).toEqual(['vibench']);
  });

  test('a checksum that does not match keeps the old binary and says what arrived (KI-125)', async () => {
    server.set({ download: { bytes: NEW, sha256: 'f'.repeat(64), version: '0.2.0' } });
    const arrived = createHash('sha256').update(NEW).digest('hex');
    await expect(installUpdate('0.2.0', context())).rejects.toThrow(
      `下载的文件与 Server 给的 sha256 不符：收到 ${NEW.length} 字节，算出 ${arrived}，Server 给的是 ${'f'.repeat(64)}`,
    );
    expect(installed()).toBe('old binary');
    expect(listing()).toEqual(['vibench']);
  });

  test('a failed download keeps the old binary', async () => {
    server.set({ download: null });
    await expect(installUpdate('0.2.0', context())).rejects.toThrow('404');
    expect(installed()).toBe('old binary');
  });

  test.each([
    ['darwin', 'arm64', 'darwin-arm64'],
    ['darwin', 'x64', 'darwin-x64'],
    ['linux', 'x64', 'linux-x64'],
    ['linux', 'arm64', 'linux-arm64'],
  ])('%s %s downloads the program of %s', async (platform, arch, name) => {
    expect(await installUpdate('0.2.0', context({ machine: { platform, arch } }))).toBe('installed');
    expect(server.requests.at(-1)?.path).toBe(`/cli/download/${name}`);
  });

  test('a platform without a program: nothing is asked for', async () => {
    const before = server.requests.length;
    await expect(installUpdate('0.2.0', context({ machine: { platform: 'linux', arch: 'riscv64' } }))).rejects.toThrow('linux-riscv64');
    expect(server.requests.length).toBe(before);
    expect(installed()).toBe('old binary');
  });

  describe('a program that is published elsewhere', () => {
    const headers = { 'X-Vibench-Cli-Version': '9.9.9', 'X-Vibench-Sha256': createHash('sha256').update('other').digest('hex') };
    const published = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: (request) => new Response(request.url.endsWith('/right') ? NEW : 'other', { headers }),
    });
    afterAll(() => published.stop(true));
    const at = (path: string) =>
      server.set({ download: { bytes: NEW, version: '0.2.0', location: `http://127.0.0.1:${published.port}/${path}` } });

    test('is installed with the version and the checksum the server gave', async () => {
      at('right');
      expect(await installUpdate('0.2.0', context())).toBe('installed');
      expect(installed()).toBe('new binary');
      expect(label()).toBe('0.2.0\n');
    });

    test('is not installed when it is another file, whatever checksum comes with it', async () => {
      at('wrong');
      await expect(installUpdate('0.2.0', context())).rejects.toThrow('sha256');
      expect(installed()).toBe('old binary');
      expect(listing()).toEqual(['vibench']);
    });

    test('is not fetched from an address that is not HTTPS', async () => {
      server.set({ download: { bytes: NEW, version: '0.2.0', location: 'http://example.test/file' } });
      await expect(installUpdate('0.2.0', context())).rejects.toThrow('HTTPS');
      expect(installed()).toBe('old binary');
    });
  });

  test('a downloaded binary that does not run is not installed', async () => {
    compiledIn = null;
    await expect(installUpdate('0.2.0', context())).rejects.toThrow();
    expect(installed()).toBe('old binary');
    expect(listing()).toEqual(['vibench']);
  });

  test('after a failure the same server version is not tried again for 10 minutes', async () => {
    server.set({ download: { bytes: NEW, version: '0.3.0' } });
    await expect(installUpdate('0.2.0', context())).rejects.toThrow();
    const before = server.downloads;
    expect(await installUpdate('0.2.0', context({ now: NOW + 9 * 60_000 }))).toBe('backoff');
    expect(server.downloads).toBe(before);
    server.set({ download: { bytes: NEW, version: '0.2.0' } });
    expect(await installUpdate('0.2.0', context({ now: NOW + 11 * 60_000 }))).toBe('installed');
    expect(server.downloads).toBe(before + 1);
  });

  test('a different server version is tried at once', async () => {
    server.set({ download: { bytes: NEW, version: '0.3.0' } });
    await expect(installUpdate('0.2.0', context())).rejects.toThrow();
    expect(await installUpdate('0.3.0', context({ now: NOW + 60_000 }))).toBe('installed');
  });

  test('a successful install clears an earlier failure', async () => {
    server.set({ download: { bytes: NEW, version: '0.3.0' } });
    await expect(installUpdate('0.2.0', context())).rejects.toThrow();
    server.set({ download: { bytes: NEW, version: '0.2.0' } });
    await installUpdate('0.2.0', context({ now: NOW + 11 * 60_000 }));
    expect(readdirSync(dir.path).sort()).toEqual(['vibench', 'vibench.version']);
  });
});

// KI-94: a session that writes out another home's command line (~/.vibench/bin/vibench in a dev or stack
// session) must not replace it with its own server's version. The Dispatcher tells each session its home.
describe('ownership', () => {
  /** A Vibench home with its command line, bin/vibench. */
  function home(name: string): { root: string; cli: string } {
    const root = join(dir.path, name);
    mkdirSync(join(root, 'bin'), { recursive: true });
    writeFileSync(join(root, 'bin/vibench'), 'binary', { mode: 0o755 });
    return { root, cli: join(root, 'bin/vibench') };
  }
  const env = (root?: string) => (root === undefined ? {} : { [DEVICE_HOME_VARIABLE]: root });

  test('the command line of the home the session runs from is its own', () => {
    const stack = home('run/vibench-home');
    expect(DEVICE_HOME_VARIABLE).toBe('VIBENCH_DEVICE_HOME');
    expect(ownership(stack.cli, env(stack.root))).toBe('own');
  });

  test("compared with the directories' links followed: either side may go through one", () => {
    const real = home('real');
    symlinkSync(real.root, join(dir.path, 'linked'));
    expect(ownership(real.cli, env(join(dir.path, 'linked')))).toBe('own');
    expect(ownership(join(dir.path, 'linked/bin/vibench'), env(real.root))).toBe('own');
  });

  test("another home's command line is foreign (a session that wrote out ~/.vibench/bin/vibench)", () => {
    const production = home('production');
    const device = home('dev');
    expect(ownership(production.cli, env(device.root))).toBe('foreign');
  });

  test('by place, not by file: hard links of one binary in two homes are each their own home', () => {
    const production = home('production');
    const device = join(dir.path, 'dev');
    mkdirSync(join(device, 'bin'), { recursive: true });
    linkSync(production.cli, join(device, 'bin/vibench'));
    expect(ownership(production.cli, env(device))).toBe('foreign');
    expect(ownership(join(device, 'bin/vibench'), env(device))).toBe('own');
    expect(ownership(production.cli, env(production.root))).toBe('own');
  });

  test('foreign too: a device home without a command line, a relative one, a binary outside any bin/', () => {
    const production = home('production');
    mkdirSync(join(dir.path, 'empty'));
    expect(ownership(production.cli, env(join(dir.path, 'empty')))).toBe('foreign');
    expect(ownership(production.cli, env('production'))).toBe('foreign');
    expect(ownership(executable, env(dir.path))).toBe('foreign');
  });

  test('unknown without the variable: a session its Dispatcher started before there was one', () => {
    const device = home('device');
    expect(ownership(device.cli, env())).toBe('unknown');
    expect(ownership(device.cli, env(''))).toBe('unknown');
  });
});
