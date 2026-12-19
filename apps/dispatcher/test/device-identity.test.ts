import { afterEach, expect, it } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pair } from '../src/pair.ts';
import { ensureSshKey, dispatcherIdentity } from '../src/identity.ts';
import { resolveVibenchHome } from '@vibench/home';
import { legacyConfigPath, loadConfig } from '../src/config.ts';
import { claudeEnvironment, validateClaudeProxy } from '../src/agents/claude/proxy.ts';
const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f();
});
function home() {
  const p = mkdtempSync(join(tmpdir(), 'vibench-identity-'));
  cleanups.push(() => rmSync(p, { recursive: true, force: true }));
  return p;
}
/** A pairing Server that counts the codes it redeems. */
function pairingServer() {
  let calls = 0;
  const server = Bun.serve({
    port: 0,
    fetch(req): Response {
      calls++;
      expect(new URL(req.url).pathname).toBe('/dispatcher/pair');
      return Response.json({
        deviceId: 'dsp_new',
        token: 'private-token',
        name: 'Named Mac',
        serverUrl: `http://127.0.0.1:${server.port}`,
      });
    },
  });
  cleanups.push(() => server.stop(true));
  return { url: `http://127.0.0.1:${server.port}`, calls: () => calls };
}
function writeAt(path: string, content: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, { mode: 0o644 });
  return path;
}
it('pairs once into <root>/dispatcher.toml, saves it private and reuses the same Server identity', async () => {
  const dir = home(),
    root = join(dir, '.vibench');
  const server = pairingServer();
  const args = { server: server.url, code: 'ABCD-EFGH', home: dir, vibenchHome: root };
  await pair(args);
  await pair({ ...args, code: 'USED-CODE' });
  expect(server.calls()).toBe(1);
  const path = join(root, 'dispatcher.toml');
  expect(statSync(path).mode & 0o777).toBe(0o600);
  expect(statSync(root).mode & 0o777).toBe(0o700);
  expect(existsSync(legacyConfigPath(dir))).toBe(false);
  const config = loadConfig({ home: dir, vibenchHome: root, argv: [], env: {} });
  expect(config.dispatcherId).toBe('dsp_new');
  expect(config.dispatcherName).toBe('Named Mac');
  expect(config.autoUpdate).toBe(true);
  expect(config.configPath).toBe(path);
});
it('pairs into a non-default root given by VIBENCH_HOME', async () => {
  const dir = home(),
    root = join(dir, 'elsewhere', 'vh');
  const server = pairingServer();
  await pair({ server: server.url, code: 'ABCD-EFGH', home: dir, vibenchHome: root });
  expect(server.calls()).toBe(1);
  expect(statSync(join(root, 'dispatcher.toml')).mode & 0o777).toBe(0o600);
  expect(existsSync(join(dir, '.vibench'))).toBe(false);
});
it('an already paired device (complete config at the old location, default root) succeeds without redeeming the code', async () => {
  const dir = home(),
    root = join(dir, '.vibench');
  const server = pairingServer();
  const legacy = writeAt(
    legacyConfigPath(dir),
    `server_url = "${server.url}"\ntoken = "old-token"\ndispatcher_id = "dsp_orbit"\nauto_update = true\n`,
  );
  await pair({ server: server.url, code: 'NEW-CODE', home: dir, vibenchHome: root });
  expect(server.calls()).toBe(0);
  expect(existsSync(join(root, 'dispatcher.toml'))).toBe(false);
  expect(readFileSync(legacy, 'utf8')).toContain('old-token');
  expect(statSync(legacy).mode & 0o777).toBe(0o600);
});
it('rerunning the install command (VIBENCH_HOME="$HOME/.vibench" set explicitly) still finds the old config', async () => {
  const dir = home();
  const server = pairingServer();
  writeAt(legacyConfigPath(dir), `server_url = "${server.url}"\ntoken = "old-token"\ndispatcher_id = "dsp_orbit"\n`);
  for (const value of [`${dir}/.vibench`, `${dir}//.vibench/`, '~/.vibench']) {
    await pair({ server: server.url, code: 'NEW-CODE', home: dir, vibenchHome: resolveVibenchHome({ VIBENCH_HOME: value }, dir) });
    const config = loadConfig({ home: dir, vibenchHome: resolveVibenchHome({ VIBENCH_HOME: value }, dir), argv: [], env: {} });
    expect(config.configPath).toBe(legacyConfigPath(dir));
  }
  expect(server.calls()).toBe(0);
});
it('the old location is not consulted for a non-default root', async () => {
  const dir = home(),
    root = join(dir, '.vibench.dev');
  const server = pairingServer();
  writeAt(legacyConfigPath(dir), `server_url = "${server.url}"\ntoken = "old-token"\ndispatcher_id = "dsp_orbit"\n`);
  await pair({ server: server.url, code: 'NEW-CODE', home: dir, vibenchHome: root });
  expect(server.calls()).toBe(1);
  expect(readFileSync(join(root, 'dispatcher.toml'), 'utf8')).toContain('private-token');
});
it('a config of another Server, at either location, is never overwritten', async () => {
  for (const at of ['new', 'old'] as const) {
    const dir = home(),
      root = join(dir, '.vibench');
    const server = pairingServer();
    const path = writeAt(
      at === 'new' ? join(root, 'dispatcher.toml') : legacyConfigPath(dir),
      'server_url = "http://other.example"\ntoken = "x"\ndispatcher_id = "dsp_x"\n',
    );
    await expect(pair({ server: server.url, code: 'NEW-CODE', home: dir, vibenchHome: root })).rejects.toThrow(
      '未覆盖原文件',
    );
    expect(server.calls()).toBe(0);
    expect(readFileSync(path, 'utf8')).toContain('other.example');
    expect(existsSync(join(root, 'dispatcher.toml'))).toBe(at === 'new');
  }
});
it('creates a stable SSH key and reports sanitized hello identity with the Vibench home', async () => {
  const dir = home(),
    root = join(dir, 'vh'),
    sshDir = join(root, 'ssh');
  const key = await ensureSshKey(sshDir);
  expect(await ensureSshKey(sshDir)).toBe(key);
  expect(key).toMatch(/^ssh-ed25519 /);
  expect(statSync(join(sshDir, 'id_ed25519')).mode & 0o777).toBe(0o600);
  const config = loadConfig({
    home: dir,
    vibenchHome: root,
    argv: [],
    env: {
      VIBENCH_SERVER_URL: 'http://localhost',
      VIBENCH_DISPATCHER_TOKEN: 'x',
      VIBENCH_CLAUDE_PROXY: 'http://user:secret@localhost:7897',
    },
  });
  expect(config.sshDir).toBe(sshDir);
  const alias = join(dir, 'alias');
  symlinkSync(dir, alias);
  expect(dispatcherIdentity({ ...config, home: alias }, key).home).toBe(realpathSync(dir));
  expect(dispatcherIdentity(config, key)).toMatchObject({
    hostname: hostname(),
    home: realpathSync(dir),
    vibenchHome: root,
    sshPublicKey: key,
    claudeProxy: 'http://localhost:7897',
    autoUpdate: false,
  });
});
it('none clears all inherited proxy variables; invalid and empty values fail', () => {
  const result = claudeEnvironment('none', {
    HTTP_PROXY: 'http://old',
    https_proxy: 'http://old',
    ALL_PROXY: 'socks://old',
  });
  for (const key of [
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'http_proxy',
    'https_proxy',
    'ALL_PROXY',
    'all_proxy',
    'NO_PROXY',
    'no_proxy',
  ])
    expect(result[key]).toBe('');
  for (const v of ['', 'socks5://localhost:80', 'junk']) expect(() => validateClaudeProxy(v)).toThrow();
});
it('auto_update must be a boolean', () => {
  const dir = home(),
    path = join(dir, 'config.toml');
  writeFileSync(path, 'server_url="http://localhost"\ntoken="x"\nauto_update="yes"\n');
  expect(() => loadConfig({ home: dir, vibenchHome: join(dir, 'vh'), argv: ['--config', path], env: {} })).toThrow();
});
