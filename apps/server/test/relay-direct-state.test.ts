import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from '@vibench/test-kit';
import { loadConfig } from '../src/config.ts';
import { ownerCommand } from '../src/relay/management.ts';
import type { ManagementCommand } from '../src/relay/rpc.ts';
import { validDirectUrl } from '../src/relay/state.ts';
import { hostedServer } from './support/passkeys.ts';
import { joinedHost, runCli, stateDir } from './support/host.ts';

const path = '/vibench/hhhhhhhh';
const url = 'wss://mini.tail.ts.net' + path;
const set = { command: 'direct_set', url } as const;
const clear = { command: 'direct_clear' } as const;
const status = { command: 'direct_status' } as const;
const command = (dir: string, input: ManagementCommand) => ownerCommand(dir, input, (host) => host.command(input));

it('persists only an online listening address, restores it after restart, off keeps it and leave clears it', async () => {
  const dir = joinedHost();
  const server = await hostedServer({ relayStateDir: dir, directPort: 0 });
  const view = async () => (await server.api.get('/api/relay/status')).body.direct;
  expect(await view()).toBeNull();
  await command(dir, set);
  const file = join(dir, 'direct.json');
  const first = readFileSync(file, 'utf8');
  expect(JSON.parse(first)).toEqual({ schema: 1, url, enabledAt: expect.any(String) });
  expect(await view()).toEqual({ url });
  const listening = await command(dir, status);
  expect(listening).toEqual({
    enabled: true,
    url,
    port: expect.any(Number),
    listening: true,
    error: null,
    devices: 0,
    stale: false,
  });
  await command(dir, set);
  expect(await command(dir, status)).toEqual(listening);
  expect(readFileSync(file, 'utf8')).toBe(first);
  await command(dir, { command: 'off' });
  expect(await view()).toEqual({ url });
  await command(dir, clear);
  expect(await view()).toBeNull();
  await command(dir, set);
  await server.close();
  expect(await command(dir, status)).toEqual({
    enabled: true,
    url,
    port: null,
    listening: false,
    error: null,
    devices: 0,
    stale: true,
  });
  const restarted = await hostedServer({ relayStateDir: dir, directPort: 0 });
  expect(await command(dir, status)).toMatchObject({ listening: true, url });
  await expect(command(dir, { command: 'leave' })).rejects.toThrow('confirmation_required');
  expect(await command(dir, status)).toMatchObject({ listening: true, url });
  await command(dir, { command: 'leave', yes: true });
  expect(existsSync(file)).toBe(false);
  expect((await restarted.api.get('/api/relay/status')).body.direct).toBeNull();
});

it('offline set is refused, offline clear is idempotent even with damaged state', async () => {
  const dir = joinedHost();
  await expect(command(dir, set)).rejects.toThrow('management_unavailable');
  const file = join(dir, 'direct.json');
  expect(existsSync(file)).toBe(false);
  writeFileSync(file, '{');
  const running = await hostedServer({ relayStateDir: dir, directPort: 0 });
  expect(await command(dir, status)).toMatchObject({ enabled: false, listening: false, url: null });
  await running.close();
  await command(dir, clear);
  await command(dir, clear);
  expect(existsSync(file)).toBe(false);
});

it('requires registration, identity, configured port and a canonical host-specific URL', async () => {
  const dir = joinedHost();
  const file = join(dir, 'direct.json');
  const missing = await hostedServer({ relayStateDir: dir });
  await expect(command(dir, set)).rejects.toThrow('direct_unavailable');
  await missing.close();
  const running = await hostedServer({ relayStateDir: dir, directPort: 0 });
  for (const bad of [
    url + '?',
    url + '#',
    url + '?q',
    url.replace('.net/', '.net:443/'),
    url.replace('mini.', 'a@mini.'),
    url.replace('hhhhhhhh', 'xxxxxxxx'),
    'ws://127.0.0.1:4632' + path,
  ]) {
    await expect(command(dir, { ...set, url: bad })).rejects.toThrow('invalid_message');
  }
  expect(existsSync(file)).toBe(false);
  await running.close();
  writeFileSync(join(dir, 'noise-key.json'), '{}');
  await hostedServer({ relayStateDir: dir, directPort: 0 });
  await expect(command(dir, set)).rejects.toThrow('configuration_error');
  const empty = stateDir();
  await hostedServer({ relayStateDir: empty, directPort: 0 });
  await expect(command(empty, set)).rejects.toThrow('not_joined');
});

it('busy port leaves no file and does not interrupt local HTTP; loopback URLs require matching port', async () => {
  const dir = joinedHost();
  const other = await hostedServer();
  const port = Number(new URL(other.url).port);
  await hostedServer({ relayStateDir: dir, directPort: port, webOrigin: 'http://localhost' });
  await expect(
    command(dir, { ...set, url: 'ws://127.0.0.1:' + (port === 65535 ? 1 : port + 1) + path }),
  ).rejects.toThrow('invalid_message');
  await expect(command(dir, set)).rejects.toThrow('direct_listen_failed');
  expect(existsSync(join(dir, 'direct.json'))).toBe(false);
  expect(await command(dir, status)).toMatchObject({ enabled: false, listening: false, error: 'direct_listen_failed' });
  await other.close();
  const local = 'ws://127.0.0.1:' + port + path;
  await command(dir, { ...set, url: local });
  expect(await command(dir, status)).toMatchObject({ url: local, listening: true, error: null });
});

it('the server CLI uses the owner socket online and the owner lock offline, returning JSON', async () => {
  const dir = joinedHost();
  const server = await hostedServer({ relayStateDir: dir, directPort: 0 });
  const run = (args: string[]) => runCli('direct.ts', args, { VIBENCH_RELAY_STATE_DIR: dir });
  const enabled = await run(['set', '--url', url]);
  expect(enabled.code).toBe(0);
  expect(JSON.parse(enabled.stdout)).toMatchObject({ url, listening: true });
  await server.close();
  const offline = await run(['status']);
  expect(JSON.parse(offline.stdout)).toMatchObject({ url, stale: true });
  expect(JSON.parse((await run(['set', '--url', url])).stderr)).toMatchObject({ error: 'management_unavailable' });
  expect(JSON.parse((await run(['clear'])).stdout)).toMatchObject({ enabled: false });
  expect(JSON.parse((await run(['status', '--url', url])).stderr)).toMatchObject({ error: 'invalid_message' });
});

it('only the canonical mount of the registered host can be advertised (fixed seed)', () => {
  for (let i = 0; i < 80; i++) {
    const sample = createHash('sha256').update('direct-20261211-' + i).digest();
    const hostId = 'rh_' + sample.toString('base64url');
    const hostname = sample.subarray(0, 7).toString('hex') + '.ts.net';
    const port = 1 + sample.readUInt16BE(0) % 65535;
    const mount = '/vibench/' + hostId.slice(3, 11);
    for (const origin of ['wss://' + hostname, 'ws://127.0.0.1:' + port]) {
      expect(validDirectUrl(origin + mount, hostId, port)).toBe(true);
      for (const invalid of [origin + '/./' + mount.slice(1), origin + mount + '?', origin + mount + '#',
        origin + mount + '/', origin + mount.slice(0, -1), origin + '/vibench/' + hostId.slice(4, 12)])
        expect(validDirectUrl(invalid, hostId, port)).toBe(false);
    }
  }
});

it('reads an optional integer direct port, including ephemeral port zero', () => {
  const env = { VIBENCH_DISPATCHER_SECRET: 'test' };
  expect(loadConfig(env).directPort).toBeUndefined();
  for (const port of [0, 4632, 65535])
    expect(loadConfig({ ...env, VIBENCH_DIRECT_PORT: String(port) }).directPort).toBe(port);
  expect(loadConfig({ ...env, VIBENCH_DIRECT_PORT: '' }).directPort).toBeUndefined();
  for (const port of ['-1', '65536', '1.2'])
    expect(() => loadConfig({ ...env, VIBENCH_DIRECT_PORT: port })).toThrow();
});
