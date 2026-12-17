import { describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { reconnectDelay } from '../src/connection.ts';

describe('断线重连', () => {
  it('重连间隔从 1 秒开始翻倍，最长 30 秒', () => {
    const delays = [0, 1, 2, 3, 4, 5, 6, 20].map((attempt) => reconnectDelay(attempt, 1000, 30_000));
    expect(delays).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
  });
});

// No fake clocks or WebSocket substitutions: these exercise the installed Bun client.
import { Connection, DEFAULT_TIMING } from '../src/connection.ts';
import { createLogger } from '../src/log.ts';
import { fixture } from './support/fixtures.ts';
import { pongPeer } from './support/pong-peer.ts';

it('真实 Bun pong 保持连接；握手后静默不回 pong 会断开重连，恢复 pong 后稳定', async () => {
  const peer = await pongPeer();
  const logs: string[] = [];
  let ready = 0;
  let lost = 0;
  const connection = new Connection(
    { url: peer.url, token: 'test', dispatcherId: 'dsp_pong_test' },
    { hello: async () => fixture('hello'), ready: () => { ready++; }, lost: () => { lost++; }, message: () => {}, invalid: () => {} },
    createLogger('debug', line => logs.push(line)),
    { ...DEFAULT_TIMING, pingIntervalMs: 40, livenessTimeoutMs: 300, welcomeTimeoutMs: 1000, reconnectBaseMs: 20, reconnectMaxMs: 40 },
  );
  const running = connection.run();
  try {
    await until(() => ready === 1 && peer.pongs >= 18);
    expect(peer.connections).toBe(1);
    expect(lost).toBe(0);
    peer.pong = false;
    const pings = peer.pings;
    await until(() => ready >= 2);
    expect(peer.pings).toBeGreaterThan(pings);
    expect(lost).toBeGreaterThanOrEqual(1);
    expect(logs.some(line => line.includes('heard nothing from the server, reconnecting'))).toBe(true);
    peer.pong = true;
    const reconnected = peer.connections;
    const pongs = peer.pongs;
    await until(() => peer.pongs >= pongs + 18);
    expect(peer.connections).toBe(reconnected);
  } finally {
    connection.close();
    await running;
    await peer.close();
  }
}, 5000);

async function until(condition: () => boolean) {
  const deadline = Date.now() + 2000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('timed out waiting for real WebSocket behavior');
    await Bun.sleep(10);
  }
}

it('awaits the 4426 update hook before fatal exit, without reconnecting', async () => {
  let calls = 0;
  let finished = false;
  const peer = Bun.serve({ port: 0, fetch(req, server) { if (server.upgrade(req)) return; return new Response('', { status: 400 }); },
    websocket: { message(ws) { ws.close(4426, 'server speaks protocol version 8'); } },
  });
  const connection = new Connection({ url: `ws://127.0.0.1:${peer.port}`, token: 'test', dispatcherId: 'test' }, {
    hello: async () => fixture('hello'), ready() {}, lost() {}, message() {}, invalid() {},
    async versionMismatch(reason) { calls++; expect(reason).toBe('server speaks protocol version 8'); await Bun.sleep(20); finished = true; },
  }, createLogger('error', () => {}));
  try { await expect(connection.run()).rejects.toThrow('restarting dispatcher'); expect(finished).toBe(true); expect(calls).toBe(1); }
  finally { connection.close(); peer.stop(true); }
});

it.each([
  ['127.0.0.1', '/dispatcher/ws', true, 'owner'],
  ['127.0.0.1', '/dispatcher/ws', false, 'network'],
  ['localhost', '/dispatcher/ws', true, 'network'],
  ['127.0.0.1', '/another-route', true, 'network'],
] as const)(
  'selects the private owner socket only for the direct Dispatcher URL (%s%s, available %s)',
  async (host, path, available, expected) => {
    const dir = mkdtempSync(join(tmpdir(), 'vb-ws-'));
    const ownerSocket = join(dir, 'control socket');
    const received = Promise.withResolvers<{ listener: string; headers: Headers }>();
    const accept = (listener: string) => (request: Request) => {
      received.resolve({ listener, headers: request.headers });
      return new Response(null, { status: 404 });
    };
    const local = available ? Bun.serve({ unix: ownerSocket, fetch: accept('owner') }) : undefined;
    const network = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: accept('network'),
    });
    const connection = new Connection(
      { url: `ws://${host}:${network.port}${path}`, token: 'test', dispatcherId: 'test', ownerSocket },
      { hello: async () => fixture('hello'), ready() {}, lost() {}, message() {}, invalid() {} },
      createLogger('error', () => {}),
    );
    const running = connection.run();
    try {
      const { listener, headers } = await received.promise;
      expect(listener).toBe(expected);
      expect(headers.get('authorization')).toBe('Bearer test');
      expect(headers.get('x-vibench-local-dispatcher')).toBeNull();
    } finally {
      connection.close();
      local?.stop(true);
      network.stop(true);
      await running;
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
