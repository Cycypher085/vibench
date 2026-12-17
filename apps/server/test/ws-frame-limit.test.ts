import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { createResponder } from '@vibench/noise';
import { RELAY_JSON_MAX_BYTES } from '@vibench/connection/relay';
import { CLOSE_CODES, MAX_FRAME_BYTES } from '@vibench/protocol';
import { afterEach, describe, expect, it, vi } from '@vibench/test-kit';
import { type WebSocket, WebSocketServer } from 'ws-npm';
import { Connector } from '../src/relay/connector.ts';
import { RelayData } from '../src/relay/data.ts';
import { redeemInvite } from '../src/relay/join.ts';
import type { Registration } from '../src/relay/state.ts';
import { StreamRegistry } from '../src/relay/streams.ts';
import { FakeDispatcher } from './support/fake-dispatcher.ts';
import { loadFixture } from './support/fixtures.ts';
import { SECRET, startTestServer } from './support/harness.ts';

// The server takes `ws` from npm by alias (ws-npm, server-on-bun B12): Bun's built-in replacement for `ws` ignores
// maxPayload (M5). Each frame here would be a perfectly good message but for its size (padded with JSON white
// space): with the built-in one it is processed.

const TOO_BIG = 1009;

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function padded(message: unknown, limit: number): string {
  return JSON.stringify(message) + ' '.repeat(limit);
}

/** A relay that answers the first message of every connection with `reply`, and notes how each one closed. */
async function fakeRelay(reply: (socket: WebSocket) => void) {
  const server = new WebSocketServer({
    port: 0,
    host: '127.0.0.1',
    handleProtocols: (protocols) => [...protocols][0]!,
  });
  await once(server, 'listening');
  const closes: Promise<number>[] = [];
  let connections = 0;
  server.on('connection', (socket) => {
    connections++;
    closes.push(new Promise((resolve) => socket.on('close', (code) => resolve(code))));
    socket.once('message', () => reply(socket));
  });
  cleanups.push(async () => {
    for (const socket of server.clients) socket.terminate();
    await new Promise((resolve) => server.close(resolve));
  });
  const registration: Registration = {
    schema: 1,
    relayUrl: `ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws`,
    hostId: 'rh_' + 'h'.repeat(43),
    credential: 'rc_' + 'c'.repeat(43),
    membership: 'joined',
    enabled: true,
    generation: 1,
  };
  return { server, closes, registration, connections: () => connections };
}

describe('超长的 WebSocket 帧', () => {
  it('网关：超过协议上限的帧让连接以 1009 关闭，里面的 hello 不被处理', async () => {
    const server = await startTestServer();
    const dispatcher = await FakeDispatcher.open({ url: server.wsUrl, secret: SECRET });

    dispatcher.sendRaw(padded(loadFixture('hello'), MAX_FRAME_BYTES));

    expect((await dispatcher.waitForClose(8000)).code).toBe(TOO_BIG);
    expect(dispatcher.welcome).toBeUndefined();
    expect((await server.api.get('/api/devices')).body.devices).toEqual([]);
  });

  it('网关：协议上限以内的大帧照常处理', async () => {
    const server = await startTestServer();
    const dispatcher = await FakeDispatcher.open({ url: server.wsUrl, secret: SECRET });
    const hello = JSON.stringify(loadFixture('hello'));

    dispatcher.sendRaw(hello + ' '.repeat(MAX_FRAME_BYTES - Buffer.byteLength(hello)));

    await vi.waitFor(() => expect(dispatcher.welcome).toBeDefined(), { timeout: 8000, interval: 10 });
    expect(dispatcher.closed?.code).not.toBe(CLOSE_CODES.protocolError);
  });

  it('中转控制连接：超长的帧以 1009 关闭、不处理，按现有规则重连', async () => {
    const relay = await fakeRelay((socket) =>
      socket.send(padded({ kind: 'host_ready', generation: 'g'.repeat(22), heartbeatMs: 20000 }, RELAY_JSON_MAX_BYTES)),
    );
    const connector = new Connector(
      relay.registration,
      { apiVersion: 1, tunnelVersion: 1, dispatcherProtocolVersion: 1, build: 'test' },
      () => {},
      { retryBaseMs: 1 },
    );
    cleanups.push(() => connector.stop());
    const first = once(relay.server, 'connection');

    connector.start();
    await first;
    const second = once(relay.server, 'connection');

    expect(await relay.closes[0]).toBe(TOO_BIG);
    expect(connector.status().connection).not.toBe('connected');
    await second;
    expect(relay.connections()).toBeGreaterThanOrEqual(2);
  });

  it('兑换邀请：超长的回复以 1009 关闭，当作结果未知', async () => {
    const relay = await fakeRelay((socket) =>
      socket.send(
        padded(
          { kind: 'joined', hostId: 'rh_' + 'h'.repeat(43), credential: 'rc_' + 'c'.repeat(43) },
          RELAY_JSON_MAX_BYTES,
        ),
      ),
    );

    await expect(redeemInvite(relay.registration.relayUrl, 'inv_' + 'i'.repeat(43))).rejects.toThrow('join_unknown');

    expect(await relay.closes[0]).toBe(TOO_BIG);
  });

  it('设备通道：超过 65535 字节的记录让它以 1009 关闭', async () => {
    const connectionId = 'c'.repeat(22);
    const relay = await fakeRelay((socket) => {
      socket.send(JSON.stringify({ kind: 'paired', connectionId, versions: VERSIONS }));
      socket.send(Buffer.alloc(65536));
    });
    // The responder only needs a key of the right shape; no record of this test gets that far.
    const privateKey = new Uint8Array(32).fill(7);
    createResponder(privateKey).destroy();
    const data = new RelayData({
      privateKey,
      versions: VERSIONS,
      streams: new StreamRegistry(),
      dispatch: async () => new Response('ok'),
    });
    cleanups.push(() => data.close());
    const connected = once(relay.server, 'connection');

    data.accept(
      relay.registration,
      { generation: 'g'.repeat(22), connectionId, attachToken: 't'.repeat(43) },
      () => {},
    );
    await connected;

    expect(await relay.closes[0]).toBe(TOO_BIG);
    expect(data.size).toBe(0);
  });
});

const VERSIONS = { apiVersion: 1, tunnelVersion: 1, dispatcherProtocolVersion: 1, build: 'test' };
