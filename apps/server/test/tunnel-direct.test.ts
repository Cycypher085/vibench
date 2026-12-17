import { on, once } from 'node:events';
import { createConnection, type AddressInfo } from 'node:net';
import { afterEach, expect, it, vi } from '@vibench/test-kit';
import { createInitiator } from '@vibench/noise';
import { decodeDiscovery, encodeDiscovery, encodeFrame, type TunnelMetadata } from '@vibench/connection/tunnel';
import WebSocket from 'ws-npm';
import { DeviceChannel } from '../src/relay/device-channel.ts';
import { DirectEntry } from '../src/relay/direct.ts';
import { StreamRegistry } from '../src/relay/streams.ts';
import { loadNoiseIdentity } from '../src/relay/identity.ts';
import type { DispatchTunnel } from '../src/relay/ingress.ts';
import { stateDir } from './support/host.ts';
import { startTestServer } from './support/harness.ts';

const origin = 'https://app.vibench.dev';
const protocol = 'vibench-direct.v1';
const mount = '/vibench/abcdefgh';
const versions = { apiVersion: 1, tunnelVersion: 1, dispatcherProtocolVersion: 1, build: 'test' };
const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const close of cleanup.splice(0).reverse()) await close();
});

// Only the direct listener's deadlines advance. Noise discovery and heartbeat keep their own clocks.
function manualClock() {
  let now = 0;
  const jobs = new Map<() => void, number>();
  return {
    deadline(ms: number, expire: () => void) {
      jobs.set(expire, now + ms);
      return () => jobs.delete(expire);
    },
    advance(ms: number) {
      now += ms;
      for (const [expire, at] of jobs) if (at <= now) {
        jobs.delete(expire);
        expire();
      }
    },
  };
}

async function listen(
  options: ConstructorParameters<typeof DirectEntry>[2] = {},
  dispatch: DispatchTunnel = async () => new Response(),
) {
  const identity = loadNoiseIdentity(stateDir());
  const streams = new StreamRegistry();
  const entry = new DirectEntry({ versions, streams, dispatch, privateKey: identity.privateKey }, origin, options);
  cleanup.push(
    () => streams.close(),
    () => entry.stop(),
  );
  const port = await entry.start(0, mount);
  return { entry, port, pin: Buffer.from(identity.publicKey, 'base64url') };
}

async function open(port: number, path = '/', protocols = protocol, source: string | null = origin, forwardedFor?: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, protocols || [], {
    origin: source ?? undefined,
    headers: forwardedFor ? { 'X-Forwarded-For': forwardedFor } : {},
  });
  cleanup.push(() => ws.terminate());
  await once(ws, 'open');
  return ws;
}

async function ready(port: number, pin: Buffer, forwardedFor?: string) {
  const ws = await open(port, '/', protocol, origin, forwardedFor);
  const incoming = on(ws, 'message');
  const next = async () => (await incoming.next()).value![0] as Buffer;
  const nk = createInitiator(pin);
  ws.send(nk.start());
  const transport = nk.finish(await next());
  expect(decodeDiscovery(transport.open(await next()))).toEqual(versions);
  ws.send(transport.seal(encodeDiscovery(versions)));
  const send = (frame: TunnelMetadata) => ws.send(transport.seal(encodeFrame(frame)));
  // A round trip proves the host accepted discovery and cancelled its discovery timer.
  send({ kind: 'ping', nonce: 'ready' });
  await next();
  cleanup.push(() => {
    void incoming.return?.();
    nk.destroy();
  });
  const request = async (id: number, path: string) => {
    send({ kind: 'request', id, method: 'GET', path, headers: [], apiVersion: 1, tunnelVersion: 1 });
    send({ kind: 'end', id, direction: 'request' });
    await next();
    await next();
  };
  return { ws, request };
}

it('普通 HTTP 一律 404，只有两个原始路径、指定来源和子协议能升级', async () => {
  const { port, entry } = await listen();
  expect(entry['server']?.address()).toMatchObject({ address: '127.0.0.1', family: 'IPv4' });
  for (const path of ['/', mount, '/api/version', '/dispatcher']) {
    expect((await fetch(`http://127.0.0.1:${port}${path}`)).status).toBe(404);
  }
  for (const path of ['/', mount]) expect((await open(port, path)).protocol).toBe(protocol);
  for (const path of ['//', '/?a=1', mount + '/extra', mount + '?a=1']) {
    await expect(open(port, path)).rejects.toThrow(/403/);
  }
  for (const source of [null, 'https://other.example', 'https://app.vibench.dev:8443']) {
    await expect(open(port, mount, protocol, source)).rejects.toThrow(/403/);
  }
  for (const offered of ['', 'vibench-relay-v1']) await expect(open(port, mount, offered)).rejects.toThrow(/403/);
  expect(entry.state().devices).toBe(2);
});

it('主端口、子设备入口和浏览器入口均拒绝直连升级', async () => {
  const server = await startTestServer({ deviceBind: '127.0.0.1', devicePort: 0, webPort: 0, webDist: stateDir() });
  for (const listener of [server.runtime.server, server.runtime.deviceServer!, server.runtime.webServer!]) {
    const { port } = listener.address() as AddressInfo;
    await expect(open(port, mount)).rejects.toThrow();
  }
});

it('Bun 的回环 HTTP 监听器限制头大小、未读完头的总时间和 TCP 连接数', async () => {
  const clock = manualClock();
  const { port } = await listen({ socketGlobal: 1, deadline: clock.deadline });
  const wide = await fetch(`http://127.0.0.1:${port}/`, {
    headers: { 'X-Long': 'a'.repeat(8193), connection: 'close' },
  });
  expect(wide.status).toBe(431);
  const incomplete = createConnection(port, '127.0.0.1');
  cleanup.push(() => incomplete.destroy());
  const ended = once(incomplete, 'close');
  incomplete.write('GET / HTTP/1.1\r\n');
  const fresh = createConnection(port, '127.0.0.1');
  fresh.on('error', () => {});
  cleanup.push(() => fresh.destroy());
  fresh.end('GET / HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n');
  let received = 0;
  fresh.on('data', (chunk) => { received += Buffer.byteLength(chunk); });
  await new Promise<void>((resolve) => fresh.once('close', resolve));
  expect(received).toBe(0);
  clock.advance(5000);
  await ended;
  expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(404);
});

it('升级后 3 秒没开始 Noise 就关掉', async () => {
  const { port } = await listen();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const ws = await open(port);
  const ended = once(ws, 'close');
  vi.advanceTimersByTime(2999);
  expect(ws.readyState).toBe(WebSocket.OPEN);
  vi.advanceTimersByTime(1);
  await ended;
});

it('十六条就绪的匿名通道满一分钟以 4408 关闭，名额立即可用', async () => {
  const clock = manualClock();
  const { port, pin } = await listen({ deadline: clock.deadline });
  const peers = [];
  for (let i = 1; i <= 4; i++) {
    const address = `100.64.0.${i}`;
    for (let j = 0; j < 4; j++) peers.push(await ready(port, pin, address));
    await expect(open(port, '/', protocol, origin, address)).rejects.toThrow(/429/);
  }
  await expect(open(port)).rejects.toThrow(/429/);
  const ended = Promise.all(peers.map(({ ws }) => once(ws, 'close')));
  clock.advance(59999);
  expect(peers.every(({ ws }) => ws.readyState === WebSocket.OPEN)).toBe(true);
  clock.advance(1);
  expect((await ended).map(([code]) => code)).toEqual(Array(16).fill(4408));
  expect((await open(port)).protocol).toBe(protocol);
});

it('来源匿名名额已满时，登出宽限保留登录席位，其他来源仍能取得最后一条匿名通道', async () => {
  const clock = manualClock();
  const { port, pin } = await listen({ deadline: clock.deadline }, async (frame, _body, _signal, ctx) => {
    if (frame.path === '/api/bind')
      ctx.authenticate({
        user: { id: 'u', username: 'user' },
        renewed: false,
        loginHash: 'login',
        passkeyId: 'key',
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
        verifiedAt: null,
      });
    if (frame.path === '/api/logout') ctx.logout();
    return new Response(null, { status: 204 });
  });
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  const address = '100.64.0.1';
  const peer = await ready(port, pin, address);
  await peer.request(1, '/api/bind');
  clock.advance(61000);
  for (let i = 0; i < 15; i++) await ready(port, pin, `100.64.0.${1 + Math.floor(i / 4)}`);
  await peer.request(2, '/api/logout');

  await expect(open(port, '/', protocol, origin, address)).rejects.toThrow(/429/);
  await ready(port, pin, '100.64.0.4');
  await expect(open(port)).rejects.toThrow(/429/);
  const ended = once(peer.ws, 'close');
  vi.advanceTimersByTime(4999);
  expect(peer.ws.readyState).toBe(WebSocket.OPEN);
  vi.advanceTimersByTime(1);
  await ended;
});


it('十六个登录名额独立于匿名池，登出通道关闭后才能复用其名额', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  const allowed: boolean[] = [];
  const { port, pin } = await listen({}, async (frame, _body, _signal, ctx) => {
    if (frame.path === '/api/logout') ctx.logout();
    else if (!ctx.loginHash) {
      allowed.push(ctx.canLogin());
      if (ctx.canLogin()) ctx.authenticate({
        user: { id: 'u', username: 'user' }, renewed: false, loginHash: ctx.connectionId,
        passkeyId: 'key', expiresAt: new Date(Date.now() + 3600000).toISOString(), verifiedAt: null,
      });
    }
    return new Response(null, { status: 204 });
  });
  const first = await ready(port, pin);
  await first.request(1, '/api/bind');
  for (let i = 1; i < 16; i++) {
    const peer = await ready(port, pin);
    await peer.request(1, '/api/bind');
  }
  const waiting = await ready(port, pin);
  await first.request(2, '/api/logout');
  await waiting.request(1, '/api/bind');
  expect(allowed).toEqual([...Array(16).fill(true), false]);

  const closed = once(first.ws, 'close');
  vi.advanceTimersByTime(5000);
  await closed;
  await waiting.request(2, '/api/bind');
  expect(allowed).toEqual([...Array(16).fill(true), false, true]);
});

it('只接收二进制 Noise 记录，帧超过 65535 拒绝、不压缩、不自动响应 WS ping', async () => {
  const { port, pin } = await listen({}, async () => new Response(null, { status: 204 }));
  const peer = await ready(port, pin);
  expect(peer.ws.extensions).toBe('');
  let pongs = 0;
  peer.ws.on('pong', () => pongs++);
  peer.ws.ping();
  await peer.request(1, '/api/version');
  expect(pongs).toBe(0);
  const ended = once(peer.ws, 'close');
  const receive = vi.spyOn(DeviceChannel.prototype, 'receive');
  try {
    peer.ws.send('text');
    await ended;
    expect(receive).not.toHaveBeenCalledWith(Buffer.from('text'));
  } finally {
    receive.mockRestore();
  }
  const wide = await open(port);
  const closed = once(wide, 'close');
  wide.send(Buffer.alloc(65536));
  expect((await closed)[0]).toBe(1009);
});
