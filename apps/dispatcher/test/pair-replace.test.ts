// `pair --replace` (spec A3, used by P3b to give live's Dispatcher a device token while keeping its device id):
// redeems the code even though a config exists, and replaces only server_url, token, dispatcher_id and
// dispatcher_name in it. Every other line stays as it was, comments included. Without --replace nothing
// changes (test/device-identity.test.ts).
import { afterEach, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { legacyConfigPath, loadConfig } from '../src/config.ts';
import { pair } from '../src/pair.ts';

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});
function home() {
  const path = mkdtempSync(join(tmpdir(), 'vibench-pair-replace-'));
  cleanups.push(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
/** A Server that redeems codes like /dispatcher/pair on the loopback (spec T10). */
function pairingServer() {
  let calls = 0;
  const server = Bun.serve({
    port: 0,
    fetch(): Response {
      calls++;
      return Response.json({
        deviceId: 'dsp_live',
        token: 'paired-token',
        name: 'Atlas',
        serverUrl: `http://127.0.0.1:${server.port}`,
      });
    },
  });
  cleanups.push(() => server.stop(true));
  return { url: `http://127.0.0.1:${server.port}`, calls: () => calls };
}
function writeAt(path: string, content: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, { mode: 0o600 });
  return path;
}

/** A legacy shared-secret configuration, plus a comment. */
const LIVE = (state: string, worktrees: string) =>
  [
    '# written by vibench',
    'server_url = "http://127.0.0.1:4630"',
    'token = "shared-secret-of-the-server"',
    'dispatcher_id = "dsp_Atlas"',
    `state_dir = "${state}"`,
    `worktree_root = "${worktrees}"`,
    'claude_path = "/Users/me/.local/bin/claude"',
    '# the proxy Claude goes through',
    'claude_proxy = "http://127.0.0.1:7897"',
    'herdr = true',
    '',
  ].join('\n');

it('replaces the four keys of the device and keeps every other line as it was', async () => {
  const dir = home(),
    root = join(dir, '.vibench');
  const server = pairingServer();
  const path = writeAt(join(root, 'dispatcher.toml'), LIVE('/live/dispatcher', '/live/worktrees'));
  await pair({ server: server.url, code: 'ABCD-EFGH', home: dir, vibenchHome: root, replace: true });
  expect(server.calls()).toBe(1);
  expect(readFileSync(path, 'utf8')).toBe(
    [
      '# written by vibench',
      `server_url = "${server.url}"`,
      'token = "paired-token"',
      'dispatcher_id = "dsp_live"',
      'state_dir = "/live/dispatcher"',
      'worktree_root = "/live/worktrees"',
      'claude_path = "/Users/me/.local/bin/claude"',
      '# the proxy Claude goes through',
      'claude_proxy = "http://127.0.0.1:7897"',
      'herdr = true',
      'dispatcher_name = "Atlas"',
      '',
    ].join('\n'),
  );
  expect(statSync(path).mode & 0o777).toBe(0o600);
  const config = loadConfig({ home: dir, vibenchHome: root, argv: [], env: {} });
  expect(config).toMatchObject({
    token: 'paired-token',
    dispatcherId: 'dsp_live',
    dispatcherName: 'Atlas',
    stateDir: '/live/dispatcher',
    worktreeRoot: '/live/worktrees',
    claudeProxy: 'http://127.0.0.1:7897',
    herdr: true,
    autoUpdate: false,
  });
});

it('also with a config of the same Server, which pair alone takes as already paired', async () => {
  const dir = home(),
    root = join(dir, '.vibench');
  const server = pairingServer();
  const path = writeAt(
    join(root, 'dispatcher.toml'),
    `server_url = "${server.url}"\ntoken = "old"\ndispatcher_id = "dsp_live"\ndispatcher_name = "Old name"\n`,
  );
  await pair({ server: server.url, code: 'ABCD-EFGH', home: dir, vibenchHome: root, replace: true });
  expect(server.calls()).toBe(1);
  expect(readFileSync(path, 'utf8')).toBe(
    `server_url = "${server.url}"\ntoken = "paired-token"\ndispatcher_id = "dsp_live"\ndispatcher_name = "Atlas"\n`,
  );
});

it('a config at the old location (default home) is replaced where it is', async () => {
  const dir = home(),
    root = join(dir, '.vibench');
  const server = pairingServer();
  const legacy = writeAt(
    legacyConfigPath(dir),
    'server_url = "http://other.example"\ntoken = "x"\ndispatcher_id = "dsp_x"\nauto_update = true\n',
  );
  await pair({ server: server.url, code: 'ABCD-EFGH', home: dir, vibenchHome: root, replace: true });
  expect(readFileSync(legacy, 'utf8')).toBe(
    `server_url = "${server.url}"\ntoken = "paired-token"\ndispatcher_id = "dsp_live"\nauto_update = true\ndispatcher_name = "Atlas"\n`,
  );
  expect(existsSync(join(root, 'dispatcher.toml'))).toBe(false);
});

it('without a config: pairs as pair alone does', async () => {
  const dir = home(),
    root = join(dir, '.vibench');
  const server = pairingServer();
  await pair({ server: server.url, code: 'ABCD-EFGH', home: dir, vibenchHome: root, replace: true });
  const config = loadConfig({ home: dir, vibenchHome: root, argv: [], env: {} });
  expect(config).toMatchObject({ token: 'paired-token', dispatcherId: 'dsp_live', autoUpdate: true });
});

it('a config it cannot read, or cannot rewrite line by line, is left alone and the code is not redeemed', async () => {
  for (const content of [
    'server_url = "http://127.0.0.1:1"\ntoken = \n',
    // A quoted key or a value over several lines: no line of its own to replace.
    '"token" = "x"\nserver_url = "http://127.0.0.1:1"\n',
    'token = """\nx\n"""\nserver_url = "http://127.0.0.1:1"\n',
    // Keys of a table are not the device's.
    'server_url = "http://127.0.0.1:1"\n[extra]\ntoken = "x"\n',
  ]) {
    const dir = home(),
      root = join(dir, '.vibench');
    const server = pairingServer();
    const path = writeAt(join(root, 'dispatcher.toml'), content);
    await expect(
      pair({ server: server.url, code: 'ABCD-EFGH', home: dir, vibenchHome: root, replace: true }),
    ).rejects.toThrow('未覆盖原文件');
    expect(server.calls()).toBe(0);
    expect(readFileSync(path, 'utf8')).toBe(content);
  }
});
