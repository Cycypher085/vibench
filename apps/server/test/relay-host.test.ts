import { afterEach, beforeEach, expect, test, vi } from '@vibench/test-kit';
import { mkdtempSync, readFileSync, writeFileSync, statSync, rmSync, mkdirSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { WebSocket, WebSocketServer } from 'ws-npm';
import { vbJoin } from '../../../packages/connection/fixtures/relay.ts';
import { RELAY_SUBPROTOCOL } from '@vibench/connection/relay';
import { HostRelay } from '../src/relay/host.ts';
import { relayCommand } from '../src/relay/management.ts';
import { loadConfig } from '../src/config.ts';
import { createRuntime } from '../src/runtime.ts';

import fc from 'fast-check';
import { hardware, fingerprint } from '../src/relay/machine.ts';

const uuid = 'AAAAAAAA-1111-2222-3333-123456789ABC';
beforeEach(() => { vi.spyOn(hardware, 'read').mockResolvedValue(uuid); });

test('machine fingerprint is stable and scoped to the relay hostname', () => {
  fc.assert(fc.property(fc.uuid(), (id) => {
    const value = fingerprint('wss://one.example/ws', id);
    expect(value).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(value).toBe(fingerprint('ws://ONE.example:8080/path', id));
    expect(value).not.toBe(fingerprint('wss://two.example/ws', id));
  }), { seed: 151 });
});

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanups.reverse()) await close();
  cleanups.length = 0;
});
const versions = { apiVersion: 1, tunnelVersion: 1, dispatcherProtocolVersion: 1, build: 'test' };
const hostId = 'rh_' + 'h'.repeat(43),
  credential = 'rc_' + 'c'.repeat(43),
  invite = 'ri_' + 'i'.repeat(43);
const generation = 'g'.repeat(22);
function stateDir() {
  const dir = mkdtempSync(join(tmpdir(), 'vh-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
async function fakeRelay() {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1', handleProtocols: () => RELAY_SUBPROTOCOL });
  await once(server, 'listening');
  cleanups.push(async () => {
    for (const ws of server.clients) ws.terminate();
    await new Promise<void>((r) => server.close(() => r()));
  });
  let control: WebSocket | undefined;
  let joins = 0,
    hosts = 0;
  const machines: unknown[] = [];
  server.on('connection', (_, req) => machines.push(req.headers['x-vibench-machine']));
  const messages: any[] = [];
  let joinMode = 'ok';
  let beforeReply = () => {};
  server.on('connection', (ws) =>
    ws.on('message', (data) => {
      const m = JSON.parse(data.toString());
      messages.push(m);
      if (m.kind === 'join') {
        joins++;
        if (joinMode === 'lost') return ws.terminate();
        if (joinMode !== 'ok') return ws.send(JSON.stringify({ kind: 'error', code: joinMode }));
        beforeReply();
        ws.send(JSON.stringify({ kind: 'joined', hostId, credential, joinedAt: new Date().toISOString() }));
      }
      if (m.kind === 'host') {
        hosts++;
        control = ws;
        ws.send(JSON.stringify({ kind: 'host_ready', generation, heartbeatMs: 20000 }));
      }
      if (m.kind === 'ping') ws.send(JSON.stringify({ kind: 'pong', nonce: m.nonce }));
    }),
  );
  return {
    url: `ws://127.0.0.1:${(server.address() as { port: number }).port}/ws`,
    messages, machines,
    get control() {
      return control!;
    },
    get joins() {
      return joins;
    },
    get hosts() {
      return hosts;
    },
    mode(value: string) {
      joinMode = value;
    },
    beforeReply(fn: () => void) {
      beforeReply = fn;
    },
  };
}
test('offline join and subsequent host connection work without a hardware identifier', async () => {
  vi.spyOn(hardware, 'read').mockResolvedValue(undefined);
  const dir = stateDir(), relay = await fakeRelay();
  await relayCommand(dir, { command: 'join', url: relay.url, invite });
  const owner = await host(dir);
  await expect.poll(() => owner.status().connection).toBe('connected');
  expect(relay.machines).toEqual([undefined, undefined]);
  expect(hardware.read).toHaveBeenCalled();
});

test('join waits for the hardware identifier, and it is read only once', async () => {
  const dir = stateDir(), relay = await fakeRelay();
  const reading = Promise.withResolvers<string | undefined>();
  const readUuid = vi.fn(() => reading.promise);
  const owner = new HostRelay(dir, versions, { readUuid });
  cleanups.push(() => owner.close());
  owner.openOffline();
  const joining = owner.command({ command: 'join', url: relay.url, invite });
  await expect.poll(() => readUuid.mock.calls.length).toBe(1);
  expect(relay.machines).toEqual([]);
  reading.resolve(uuid);
  await joining;
  expect(relay.machines).toEqual([fingerprint(relay.url, uuid)]);
  await owner.command({ command: 'leave', yes: true });
  await owner.command({ command: 'join', url: relay.url, invite });
  expect(relay.machines).toHaveLength(2);
  expect(readUuid).toHaveBeenCalledTimes(1);
});

test('an identifier that could not be read is tried again by join and by on', async () => {
  const dir = stateDir(), relay = await fakeRelay();
  const readUuid = vi.fn<() => Promise<string | undefined>>()
    .mockRejectedValueOnce(Error('spawn failed')) // start
    .mockResolvedValueOnce(undefined) // join
    .mockResolvedValue(uuid);
  const owner = await host(dir, { readUuid });
  await owner.command({ command: 'join', url: relay.url, invite });
  await expect.poll(() => owner.status().connection).toBe('connected');
  expect(relay.machines).toEqual([undefined, undefined]);
  await owner.command({ command: 'off' });
  await owner.command({ command: 'on' });
  await expect.poll(() => owner.status().connection).toBe('connected');
  expect(relay.machines).toEqual([undefined, undefined, fingerprint(relay.url, uuid)]);
  expect(readUuid).toHaveBeenCalledTimes(3);
});

test('the owner socket answers while the hardware identifier is being read; a join then waits for it and connects once', async () => {
  const dir = stateDir(), relay = await fakeRelay();
  const reading = Promise.withResolvers<string | undefined>();
  const readUuid = vi.fn(() => reading.promise);
  const owner = await host(dir, { readUuid });
  const joining = owner.command({ command: 'join', url: relay.url, invite });
  // Reaches the socket, and is refused there: no command of the queue is waited for.
  await expect(relayCommand(dir, { command: 'nonsense' } as never)).rejects.toThrow('invalid_message');
  expect(relay.machines).toEqual([]);
  reading.resolve(uuid);
  await joining;
  await expect.poll(() => owner.status().connection).toBe('connected');
  const expected = fingerprint(relay.url, uuid);
  expect(relay.machines).toEqual([expected, expected]);
  expect(readUuid).toHaveBeenCalledTimes(1);
});

test('a host whose owner socket cannot open does not connect to the relay', async () => {
  const dir = stateDir(), relay = await fakeRelay();
  await relayCommand(dir, { command: 'join', url: relay.url, invite });
  mkdirSync(join(dir, 'control.sock'));
  const owner = await host(dir);
  await owner.command({ command: 'status' });
  expect(owner.status()).toMatchObject({ connection: 'error', lastError: 'state_error', stale: true });
});

async function host(dir: string, options: ConstructorParameters<typeof HostRelay>[2] = {}) {
  const host = new HostRelay(dir, versions, { retryBaseMs: 20, random: () => 0.5, ...options });
  await host.start();
  cleanups.push(() => host.close());
  return host;
}

test('join saves private registration; status is redacted; on/off survive restart and incoming is rejected', async () => {
  const dir = stateDir(),
    relay = await fakeRelay(),
    owner = await host(dir);
  await relayCommand(dir, { command: 'join', url: relay.url, invite });
  await expect.poll(() => owner.status().connection).toBe('connected');
  const expected = fingerprint(relay.url, uuid);
  expect(relay.machines).toEqual([expected, expected]);
  expect(readFileSync(join(dir, 'registration.json'), 'utf8')).not.toContain(expected);
  expect(statSync(dir).mode & 0o777).toBe(0o700);
  expect(statSync(join(dir, 'registration.json')).mode & 0o777).toBe(0o600);
  expect(JSON.stringify(await relayCommand(dir, { command: 'status' }))).not.toContain(credential);
  relay.control.send(
    JSON.stringify({ kind: 'incoming', generation, connectionId: 'd'.repeat(22), attachToken: 't'.repeat(43) }),
  );
  await expect
    .poll(() => relay.messages.some((m) => m.kind === 'reject' && m.code === 'tunnel_unavailable'))
    .toBe(true);
  await relayCommand(dir, { command: 'off' });
  expect(owner.status()).toMatchObject({ enabled: false, connection: 'stopped', devices: 0 });
  await owner.close();
  const offline = await relayCommand(dir, { command: 'status' });
  expect(offline).toMatchObject({ enabled: false, stale: true, connection: 'stopped' });
  const next = await host(dir);
  expect(next.status().connection).toBe('stopped');
  await relayCommand(dir, { command: 'on' });
  await expect.poll(() => next.status().connection).toBe('connected');
});

test.each([invite, vbJoin.invite])(
  'ordinary disconnect reconnects; revoked is persisted and cannot be enabled after restart',
  async (invite) => {
    const dir = stateDir(),
      relay = await fakeRelay(),
      owner = await host(dir);
    await relayCommand(dir, { command: 'join', url: relay.url, invite });
    await expect.poll(() => relay.hosts).toBe(1);
    relay.control.terminate();
    await expect.poll(() => relay.hosts).toBe(2);
    expect(relay.joins).toBe(1);
    relay.control.send(JSON.stringify({ kind: 'error', code: 'host_revoked' }));
    await expect.poll(() => owner.status().membership).toBe('revoked');
    await owner.close();
    const next = await host(dir);
    expect(next.status()).toMatchObject({ membership: 'revoked', lastError: 'host_revoked', connection: 'stopped' });
    await expect(relayCommand(dir, { command: 'on' })).rejects.toThrow('host_revoked');
  },
);

test('already joined fails before networking; failed and unknown joins never replace registration', async () => {
  const dir = stateDir(),
    relay = await fakeRelay();
  await host(dir);
  relay.mode('invite_expired');
  await expect(relayCommand(dir, { command: 'join', url: relay.url, invite })).rejects.toThrow('invite_expired');
  relay.mode('lost');
  await expect(relayCommand(dir, { command: 'join', url: relay.url, invite })).rejects.toThrow('join_unknown');
  expect(await relayCommand(dir, { command: 'status' })).toMatchObject({ membership: 'unjoined' });
  relay.mode('ok');
  await relayCommand(dir, { command: 'join', url: relay.url, invite });
  const before = readFileSync(join(dir, 'registration.json'), 'utf8');
  await expect(relayCommand(dir, { command: 'join', url: relay.url, invite })).rejects.toThrow('already_joined');
  expect(relay.joins).toBe(3);
  expect(readFileSync(join(dir, 'registration.json'), 'utf8')).toBe(before);
  await expect(relayCommand(dir, { command: 'leave' })).rejects.toThrow('confirmation_required');
  await relayCommand(dir, { command: 'leave', yes: true });
  expect(await relayCommand(dir, { command: 'status' })).toMatchObject({ membership: 'unjoined', enabled: false });
  await relayCommand(dir, { command: 'join', url: relay.url, invite });
  expect(relay.joins).toBe(4);
});

test.each(['host_unauthorized', 'host_replaced', 'unsupported_relay_protocol'])(
  '%s stops automatic retries',
  async (code) => {
    const dir = stateDir(),
      relay = await fakeRelay(),
      owner = await host(dir);
    await relayCommand(dir, { command: 'join', url: relay.url, invite });
    await expect.poll(() => owner.status().connection).toBe('connected');
    relay.control.send(JSON.stringify({ kind: 'error', code }));
    await expect.poll(() => owner.status().lastError).toBe(code);
    await new Promise((r) => setTimeout(r, 100));
    expect(relay.hosts).toBe(1);
  },
);

test('failed registration write reports unknown and removes temporary plaintext credentials', async () => {
  const dir = stateDir(),
    relay = await fakeRelay();
  await host(dir);
  relay.beforeReply(() => mkdirSync(join(dir, 'registration.json')));
  await expect(relayCommand(dir, { command: 'join', url: relay.url, invite })).rejects.toThrow('join_unknown');
  expect(readdirSync(dir).some((name) => name.startsWith('.registration'))).toBe(false);
  expect(relay.joins).toBe(1);
});

test('management reply loss reports unknown and never falls back to offline join', async () => {
  const dir = stateDir();
  let requests = 0;
  const server = createServer((req) => {
    requests++;
    req.socket.destroy();
  });
  await new Promise<void>((r) => server.listen(join(dir, 'control.sock'), r));
  cleanups.push(() => new Promise<void>((r) => server.close(() => r())));
  await expect(relayCommand(dir, { command: 'join', url: 'ws://127.0.0.1:1/ws', invite })).rejects.toThrow(
    'join_unknown',
  );
  expect(requests).toBe(1);
});

test('unjoined and corrupt states refuse changes; malformed or unsafe commands cannot consume invites', async () => {
  const dir = stateDir(),
    relay = await fakeRelay(),
    owner = await host(dir);
  await expect(owner.command({ command: 'on' })).rejects.toThrow('not_joined');
  for (const url of [
    'ws://example.com/ws',
    'wss://user:secret@example.com/ws',
    'wss://example.com/ws?secret',
    'wss://example.com/other',
  ])
    await expect(owner.command({ command: 'join', url, invite })).rejects.toThrow('invalid_message');
  await expect(owner.command({ command: 'status', path: '/etc/passwd' })).rejects.toThrow('invalid_message');
  expect(relay.joins).toBe(0);
  await owner.close();
  writeFileSync(join(dir, 'registration.json'), 'broken-secret');
  const next = await host(dir);
  expect(next.status()).toMatchObject({ connection: 'error', lastError: 'configuration_error' });
  await expect(next.command({ command: 'join', url: relay.url, invite })).rejects.toThrow('configuration_error');
  expect(readFileSync(join(dir, 'registration.json'), 'utf8')).toBe('broken-secret');
});

test('concurrent joins serialize; heartbeat replies and close-only revocation are handled', async () => {
  const dir = stateDir(),
    relay = await fakeRelay(),
    owner = await host(dir);
  const results = await Promise.allSettled(
    [1, 2].map(() => relayCommand(dir, { command: 'join', url: relay.url, invite })),
  );
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(relay.joins).toBe(1);
  await expect.poll(() => owner.status().connection).toBe('connected');
  relay.control.send(JSON.stringify({ kind: 'ping', nonce: 'server-heartbeat' }));
  await expect.poll(() => relay.messages.some((m) => m.kind === 'pong' && m.nonce === 'server-heartbeat')).toBe(true);
  relay.control.close(4403, 'host_revoked');
  await expect.poll(() => owner.status().membership).toBe('revoked');
});

test('malformed relay control drops the connection without stopping the host for good (review observation A-O5)', async () => {
  const dir = stateDir(),
    relay = await fakeRelay(),
    owner = await host(dir);
  await relayCommand(dir, { command: 'join', url: relay.url, invite });
  await expect.poll(() => owner.status().connection).toBe('connected');
  const first = relay.control;
  first.send('{invalid');
  await expect.poll(() => first.readyState).toBe(WebSocket.CLOSED);
  await expect.poll(() => relay.hosts).toBe(2);
  await expect.poll(() => owner.status().connection).toBe('connected');
  expect(JSON.parse(readFileSync(join(dir, 'registration.json'), 'utf8')).lastError ?? null).toBeNull();
});

test('owner lock prevents offline writes when management socket is unavailable', async () => {
  const dir = stateDir(),
    owner = await host(dir);
  rmSync(join(dir, 'control.sock'));
  await expect(relayCommand(dir, { command: 'off' })).rejects.toThrow('state_busy');
  expect(owner.status().membership).toBe('unjoined');
});

test.each(['corrupt', 'unreachable', 'revoked'])(
  'local HTTP starts and remains usable with relay %s',
  async (scenario) => {
    const dir = stateDir();
    if (scenario === 'corrupt') writeFileSync(join(dir, 'registration.json'), '{broken');
    else
      writeFileSync(
        join(dir, 'registration.json'),
        JSON.stringify({
          schema: 1,
          relayUrl: 'ws://127.0.0.1:1/ws',
          hostId,
          credential,
          enabled: true,
          membership: scenario === 'revoked' ? 'revoked' : 'joined',
          generation: 1,
        }),
      );
    const runtime = createRuntime(
      loadConfig({
        VIBENCH_DB_PATH: ':memory:',
        VIBENCH_DISPATCHER_SECRET: 'test',
        VIBENCH_PORT: '0',
        VIBENCH_RELAY_STATE_DIR: dir,
      }),
    );
    cleanups.push(() => runtime.close());
    const { port } = await runtime.listen();
    expect((await fetch(`http://127.0.0.1:${port}/healthz`)).status).toBe(200);
    expect((await fetch(`http://127.0.0.1:${port}/api/auth/me`)).status).toBe(401);
  },
);
