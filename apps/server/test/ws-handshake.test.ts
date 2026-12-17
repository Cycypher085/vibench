import { once } from 'node:events';
import { createServer as createHttpServer } from 'node:http';
import { type AddressInfo, type Server, type Socket, createServer } from 'node:net';
import { afterEach, describe, expect, it, vi } from '@vibench/test-kit';
import { Connector } from '../src/relay/connector.ts';
import { DATA_LIMITS, RelayData } from '../src/relay/data.ts';
import { redeemInvite } from '../src/relay/join.ts';
import type { Registration } from '../src/relay/state.ts';
import { StreamRegistry } from '../src/relay/streams.ts';

// The three connections to the relay give up on a handshake that never comes and never follow a redirect
// (server-on-bun M6). Each has its own timer besides `ws`'s handshakeTimeout and followRedirects, which Bun's `ws`
// may ignore. To look at under `bun test`: that terminate() on a socket still CONNECTING really drops the TCP
// connection and leaves the existing retry going (the first group), and that a 3xx answer is not followed (the
// second): following would carry the connection and what is sent on it elsewhere. If not, the fix is M6's.

const VERSIONS = { apiVersion: 1, tunnelVersion: 1, dispatcherProtocolVersion: 1, build: 'test' };

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function registration(port: number): Registration {
  return {
    schema: 1,
    relayUrl: `ws://127.0.0.1:${port}/ws`,
    hostId: 'rh_' + 'h'.repeat(43),
    credential: 'rc_' + 'c'.repeat(43),
    membership: 'joined',
    enabled: true,
    generation: 1,
  };
}

async function listen(server: Server): Promise<number> {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return (server.address() as AddressInfo).port;
}

/** Takes the TCP connection and the upgrade request, and never answers. */
async function silentRelay() {
  const sockets: Socket[] = [];
  const closed: Promise<unknown>[] = [];
  const server = createServer((socket) => {
    sockets.push(socket);
    // Not events.once: a reset by the client is an 'error' here, and that is a way of dropping it too.
    closed.push(new Promise((resolve) => socket.on('close', resolve)));
    socket.on('error', () => {});
    socket.resume();
  });
  const port = await listen(server);
  cleanups.push(() => {
    for (const socket of sockets) socket.destroy();
    server.close();
  });
  return { server, port, closed, connections: () => sockets.length };
}

/** Answers every upgrade with a redirect to a second server, which counts what reaches it. */
async function redirectingRelay() {
  let followed = 0;
  const elsewhere = createServer((socket) => {
    followed++;
    socket.destroy();
  });
  const elsewherePort = await listen(elsewhere);
  let asked = 0;
  const server = createHttpServer();
  server.on('upgrade', (_, socket) => {
    asked++;
    // The client drops it as soon as it has read the answer.
    socket.on('error', () => {});
    socket.end(
      `HTTP/1.1 302 Found\r\nLocation: ws://127.0.0.1:${elsewherePort}/ws\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`,
    );
  });
  const port = await listen(server);
  cleanups.push(() => {
    server.closeAllConnections();
    server.close();
    elsewhere.close();
  });
  return { port, asked: () => asked, followed: () => followed };
}

function connectorTo(port: number, timeoutMs: number): Connector {
  const connector = new Connector(registration(port), VERSIONS, () => {}, { retryBaseMs: 1, timeoutMs });
  cleanups.push(() => connector.stop());
  return connector;
}

function dataChannel(): RelayData {
  const data = new RelayData({
    privateKey: new Uint8Array(32).fill(7),
    versions: VERSIONS,
    streams: new StreamRegistry(),
    dispatch: async () => new Response('ok'),
  });
  cleanups.push(() => data.close());
  return data;
}

const incoming = { generation: 'g'.repeat(22), connectionId: 'c'.repeat(22), attachToken: 't'.repeat(43) };

describe('中转不回握手', () => {
  it('控制连接：到点断开这条连接，按现有规则重试', async () => {
    const relay = await silentRelay();
    const connector = connectorTo(relay.port, 100);
    const first = once(relay.server, 'connection');

    connector.start();
    await first;
    const second = once(relay.server, 'connection');

    await relay.closed[0];
    await second;
    expect(relay.connections()).toBeGreaterThanOrEqual(2);
    expect(connector.status()).not.toMatchObject({ connection: 'connected' });
  });

  it('兑换邀请：到点放弃，断开连接，当作连不上中转', async () => {
    const relay = await silentRelay();
    const connected = once(relay.server, 'connection');

    const attempt = redeemInvite(`ws://127.0.0.1:${relay.port}/ws`, 'inv_' + 'i'.repeat(43), 100);

    await expect(attempt).rejects.toThrow('relay_unreachable');
    await connected;
    await relay.closed[0];
  });

  it('设备通道：到点放弃，断开连接', async () => {
    const relay = await silentRelay();
    const data = dataChannel();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const connected = once(relay.server, 'connection');

    data.accept(registration(relay.port), incoming, () => {});
    await connected;
    expect(data.size).toBe(1);
    vi.advanceTimersByTime(DATA_LIMITS.attachMs);

    await relay.closed[0];
    expect(data.size).toBe(0);
  });
});

describe('中转回跳转', () => {
  it('控制连接不跟过去，按现有规则重试原来的地址', async () => {
    const relay = await redirectingRelay();
    const connector = connectorTo(relay.port, 2000);

    connector.start();

    await vi.waitFor(() => expect(relay.asked()).toBeGreaterThanOrEqual(2), { timeout: 4000, interval: 5 });
    expect(relay.followed()).toBe(0);
  });

  it('兑换邀请不跟过去', async () => {
    const relay = await redirectingRelay();

    await expect(redeemInvite(`ws://127.0.0.1:${relay.port}/ws`, 'inv_' + 'i'.repeat(43), 2000)).rejects.toThrow(
      'relay_unreachable',
    );

    expect(relay.asked()).toBe(1);
    expect(relay.followed()).toBe(0);
  });

  it('设备通道不跟过去，这条通道结束', async () => {
    const relay = await redirectingRelay();
    const data = dataChannel();

    data.accept(registration(relay.port), incoming, () => {});

    await vi.waitFor(() => expect(data.size).toBe(0), { timeout: 4000, interval: 5 });
    expect(relay.asked()).toBe(1);
    expect(relay.followed()).toBe(0);
  });
});
