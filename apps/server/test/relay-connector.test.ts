import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, test, vi } from '@vibench/test-kit';
// Bun's vi.mock replaces the exports of a module that is already loaded, so it need not come before the imports.
import { Connector, retryDelay } from '../src/relay/connector.ts';
import type { Registration } from '../src/relay/state.ts';

const sockets = vi.hoisted(() => [] as any[]);
vi.mock('ws-npm', () => ({
  default: class extends EventEmitter {
    sent: any[] = [];
    options: unknown;
    constructor(_url: string, _protocol: string, options: unknown) {
      super();
      this.options = options;
      sockets.push(this);
    }
    send(text: string) {
      this.sent.push(JSON.parse(text));
    }
    terminate() {
      this.emit('close', 1006, Buffer.alloc(0));
    }
  },
}));
const registration: Registration = {
  schema: 1,
  relayUrl: 'wss://relay.vibench.dev/ws',
  hostId: 'rh_' + 'h'.repeat(43),
  credential: 'rc_' + 'c'.repeat(43),
  membership: 'joined',
  enabled: true,
  generation: 1,
};
const versions = { apiVersion: 1, tunnelVersion: 1, dispatcherProtocolVersion: 1, build: 'test' };
let connector: Connector;
beforeEach(() => {
  vi.useFakeTimers();
  sockets.length = 0;
  connector = new Connector(registration, versions, () => {}, { random: () => 0.5, machine: 'a'.repeat(43) });
});
afterEach(() => {
  connector.stop();
  vi.useRealTimers();
});
function ready() {
  const ws = sockets.at(-1);
  ws.emit('open');
  ws.emit(
    'message',
    Buffer.from(JSON.stringify({ kind: 'host_ready', generation: 'g'.repeat(22), heartbeatMs: 20000 })),
    false,
  );
  return ws;
}

test('reconnect doubles to 30 seconds, jitters 20 percent, and resets only after 60 stable seconds', () => {
  expect([0, 1, 2, 3, 4, 5, 6].map((n) => retryDelay(n, 0.5))).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  expect(retryDelay(0, 0)).toBe(800);
  expect(retryDelay(0, 1)).toBe(1200);
  connector.start();
  for (const delay of [1000, 2000, 4000]) {
    sockets.at(-1).terminate();
    const count = sockets.length;
    vi.advanceTimersByTime(delay - 1);
    expect(sockets).toHaveLength(count);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(count + 1);
    expect(sockets.at(-1).options.headers?.['X-Vibench-Machine']).toBe('a'.repeat(43));
  }
  const ws = ready();
  for (let n = 0; n < 3; n++) {
    vi.advanceTimersByTime(20000);
    const ping = ws.sent.at(-1);
    ws.emit('message', Buffer.from(JSON.stringify({ kind: 'pong', nonce: ping.nonce })), false);
  }
  ws.terminate();
  const count = sockets.length;
  vi.advanceTimersByTime(1000);
  expect(sockets).toHaveLength(count + 1);
});

test('heartbeat loss reconnects; explicit stop cancels pending retries and sockets', () => {
  connector.start();
  ready();
  vi.advanceTimersByTime(60000);
  expect(connector.status()).toMatchObject({ connection: 'error', lastError: 'timeout' });
  const count = sockets.length;
  connector.stop();
  vi.advanceTimersByTime(120000);
  expect(sockets).toHaveLength(count);
});

test('rate limit delay is honored and handshake timeout does not wait indefinitely', () => {
  connector.start();
  let ws = sockets.at(-1);
  ws.emit('message', Buffer.from(JSON.stringify({ kind: 'error', code: 'rate_limited', retryAfterMs: 60000 })), false);
  vi.advanceTimersByTime(59999);
  expect(sockets).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(sockets).toHaveLength(2);
  vi.advanceTimersByTime(5000);
  expect(connector.status().lastError).toBe('timeout');
});

test('terminal persistence failure stops socket and cannot report online', () => {
  connector = new Connector(registration, versions, () => {
    throw new Error('disk secret');
  });
  connector.start();
  const ws = ready();
  ws.emit('message', Buffer.from(JSON.stringify({ kind: 'error', code: 'host_revoked' })), false);
  expect(connector.status()).toEqual({ connection: 'error', lastError: 'state_error', devices: 0 });
  vi.advanceTimersByTime(120000);
  expect(sockets).toHaveLength(1);
});

test('device channels belong to one relay generation: a lost control connection, off or a stale generation never reaches them', async () => {
  const created: { accepted: string[]; closed: number }[] = [];
  const createData = () => {
    const data = { accepted: [] as string[], closed: 0 };
    created.push(data);
    return {
      size: 0,
      accept: (_registration: Registration, incoming: { connectionId: string }, control: (message: unknown) => void) => {
        data.accepted.push(incoming.connectionId);
        control({ kind: 'device_state', connectionId: incoming.connectionId, state: 'authenticated' });
      },
      close: () => { data.closed++; },
    } as never;
  };
  connector.stop();
  connector = new Connector(registration, versions, () => {}, { random: () => 0.5, createData });
  connector.start();
  const first = ready();
  const incoming = (ws: any, generation: string, id: string) =>
    ws.emit('message', Buffer.from(JSON.stringify({ kind: 'incoming', generation, connectionId: id.padEnd(22, '0'), attachToken: 't'.repeat(43) })), false);
  incoming(first, 'g'.repeat(22), 'a');
  expect(created[0]!.accepted).toEqual(['a'.padEnd(22, '0')]);
  expect(first.sent.at(-1)).toMatchObject({ kind: 'device_state', state: 'authenticated' });
  first.terminate();
  expect(created[0]!.closed).toBe(1);
  await vi.advanceTimersByTimeAsync(1000);
  const second = sockets.at(-1);
  second.emit('open');
  second.emit('message', Buffer.from(JSON.stringify({ kind: 'host_ready', generation: 'h'.repeat(22), heartbeatMs: 20000 })), false);
  expect(created).toHaveLength(2);
  incoming(second, 'h'.repeat(22), 'b');
  expect(created[1]!.accepted).toEqual(['b'.padEnd(22, '0')]);
  incoming(second, 'g'.repeat(22), 'c');
  expect(created[1]!.closed).toBe(1);
  expect(created[1]!.accepted).toHaveLength(1);
  connector.stop();
  expect(created.every(data => data.closed === 1)).toBe(true);
});

const incoming = (ws: any, n: number, generation = 'g'.repeat(22)) =>
  ws.emit(
    'message',
    Buffer.from(JSON.stringify({ kind: 'incoming', generation, connectionId: String(n).padStart(22, '0'), attachToken: 't'.repeat(43) })),
    false,
  );
const sentKinds = (ws: any, kind: string) => ws.sent.filter((message: any) => message.kind === kind).length;

test('refusals go out at most 10 a second (burst 20); beyond that the incoming is dropped, never the control (security review #2)', () => {
  connector.start();
  const ws = ready();
  for (let n = 0; n < 100; n++) incoming(ws, n);
  expect(sentKinds(ws, 'reject')).toBe(20);
  vi.advanceTimersByTime(1000);
  for (let n = 100; n < 200; n++) incoming(ws, n);
  expect(sentKinds(ws, 'reject')).toBe(30);
  expect(connector.status()).toMatchObject({ connection: 'connected', lastError: null });
});

test('the busy refusals of device channels share that limit; their other control messages do not', () => {
  const createData = () =>
    ({
      size: 0,
      accept: (_registration: Registration, m: { connectionId: string }, control: (message: unknown) => void) => {
        control({ kind: 'reject', connectionId: m.connectionId, code: 'host_busy' });
        control({ kind: 'device_state', connectionId: m.connectionId, state: 'authenticated' });
      },
      close() {},
    }) as never;
  connector.stop();
  connector = new Connector(registration, versions, () => {}, { random: () => 0.5, createData });
  connector.start();
  const ws = ready();
  for (let n = 0; n < 50; n++) incoming(ws, n);
  expect(sentKinds(ws, 'reject')).toBe(20);
  expect(sentKinds(ws, 'device_state')).toBe(50);
});

test('a relay message the host does not understand reconnects instead of stopping for good (review observation A-O5)', () => {
  const terminal: string[] = [];
  connector.stop();
  connector = new Connector(registration, versions, (code) => terminal.push(code), { random: () => 0.5 });
  connector.start();
  let ws = ready();
  ws.emit('message', Buffer.from(JSON.stringify({ kind: 'surprise', from: 'a newer relay' })), false);
  expect(connector.status()).toMatchObject({ connection: 'error', lastError: 'unexpected_relay_message' });
  vi.advanceTimersByTime(1000);
  expect(sockets).toHaveLength(2);
  ws = ready();
  ws.emit('message', Buffer.from([1, 2, 3]), true);
  vi.advanceTimersByTime(2000);
  expect(sockets).toHaveLength(3);
  ws = ready();
  incoming(ws, 1, 'z'.repeat(22));
  expect(connector.status().lastError).toBe('unexpected_relay_message');
  vi.advanceTimersByTime(4000);
  expect(sockets).toHaveLength(4);
  expect(terminal).toEqual([]);
  // What the relay says about the host is still final.
  ws = ready();
  ws.emit('message', Buffer.from(JSON.stringify({ kind: 'error', code: 'invalid_message' })), false);
  expect(terminal).toEqual(['invalid_message']);
  vi.advanceTimersByTime(120000);
  expect(sockets).toHaveLength(4);
});

test('without a tunnel entry every incoming device is rejected', () => {
  connector.start();
  const ws = ready();
  ws.emit('message', Buffer.from(JSON.stringify({ kind: 'incoming', generation: 'g'.repeat(22), connectionId: 'a'.repeat(22), attachToken: 't'.repeat(43) })), false);
  expect(ws.sent.at(-1)).toEqual({ kind: 'reject', connectionId: 'a'.repeat(22), code: 'tunnel_unavailable' });
  expect(connector.status().devices).toBe(0);
});
