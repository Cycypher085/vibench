import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VersionInfo } from '@vibench/http';
import { type ChannelEnd, TunnelChannel } from '../src/lib/tunnel/channel.ts';
import { FakeSocket, type FakeHostOptions, HOST_ID, HOST_VERSIONS, hostKeys } from './support/fake-relay.ts';

// One tunnel: the relay's pairing, the Noise NK handshake with the pinned key, the encrypted version
// discovery, then frames (tunnel-spec「Noise 实现与生命周期」「固定发现与业务帧」and the Server's
// 「交给 Web」). How it ended decides what the page shows and whether it tries again.

const WEB: VersionInfo = { apiVersion: 1, tunnelVersion: 1, dispatcherProtocolVersion: 1, build: 'web-build' };
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function open(host: Partial<FakeHostOptions> = {}, pin?: Uint8Array) {
  const keys = hostKeys();
  const sockets: FakeSocket[] = [];
  const ends: ChannelEnd[] = [];
  const frames: unknown[] = [];
  let ready: VersionInfo | undefined;
  const channel = new TunnelChannel({
    relayUrl: 'wss://relay.vibench.dev/ws',
    hostId: HOST_ID,
    pin: pin ?? keys.publicKey,
    versions: WEB,
    createSocket: (url, protocol) => {
      const socket = new FakeSocket(url, protocol, { privateKey: keys.privateKey, ...host });
      sockets.push(socket);
      return socket;
    },
    onReady: (versions) => void (ready = versions),
    onFrame: (metadata) => void frames.push(metadata),
    onEnd: (end) => void ends.push(end),
  });
  return { channel, sockets, ends, frames, keys, ready: () => ready };
}

afterEach(() => vi.useRealTimers());

describe('建立连接', () => {
  it('子协议、设备首帧、NK、双方的版本发现；相等才 ready', async () => {
    const t = open();
    await flush();
    const socket = t.sockets[0]!;
    expect(socket.url).toBe('wss://relay.vibench.dev/ws');
    expect(socket.protocol).toBe('vibench-relay-v1');
    expect(socket.binaryType).toBe('arraybuffer');
    expect(socket.texts).toEqual([{ kind: 'device', relayProtocol: 1, hostId: HOST_ID }]);
    expect(socket.deviceVersions).toEqual(WEB);
    expect(t.ready()).toEqual(HOST_VERSIONS);
    expect(t.channel.state).toBe('ready');
  });

  it('中转转述的 paired.versions 不算数：主机加密后的版本不同就是不一致', async () => {
    const t = open({ versions: { ...HOST_VERSIONS, apiVersion: 2 } });
    await flush();
    await flush();
    expect(t.ready()).toBeUndefined();
    expect(t.ends).toEqual([{ kind: 'version_mismatch', host: { ...HOST_VERSIONS, apiVersion: 2 } }]);
    expect(t.sockets[0]!.closedBy).toBe('device');
  });

  it('拿不出固定公钥的一方（中转冒充主机）：identity_failed，什么业务帧都没发', async () => {
    const t = open({}, hostKeys().publicKey);
    await flush();
    await flush();
    expect(t.ends).toEqual([{ kind: 'identity_failed' }]);
    expect(t.sockets[0]!.deviceVersions).toBeUndefined();
  });

  it('中转报错：带上 code 和 retryAfterMs', async () => {
    const t = open({ relay: { error: 'rate_limited', retryAfterMs: 1000 } });
    await flush();
    await flush();
    expect(t.ends).toEqual([
      { kind: 'relay_error', code: 'rate_limited', retryAfterMs: 1000 },
    ]);
    const offline = open({ relay: { error: 'host_offline' } });
    await flush();
    await flush();
    expect(offline.ends).toEqual([{ kind: 'relay_error', code: 'host_offline' }]);
  });

  it('连不上中转（socket 没打开就关了）：relay_unreachable', async () => {
    const t = open({ unreachable: true });
    t.sockets[0]!.farClose(1006);
    await flush();
    expect(t.ends).toEqual([{ kind: 'relay_unreachable' }]);
  });

  it('paired 之后 10 秒握手没完成：timeout', async () => {
    vi.useFakeTimers();
    const t = open({ silentHost: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(t.channel.state).toBe('connecting');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.ends).toEqual([{ kind: 'timeout', paired: true }]);
  });
});

describe('ready 之后', () => {
  async function ready() {
    const t = open();
    await flush();
    await flush();
    expect(t.channel.state).toBe('ready');
    return { ...t, socket: t.sockets[0]! };
  }

  it('帧按到达顺序交出；send 同步加密并发出', async () => {
    const t = await ready();
    t.socket.hostSend({ kind: 'response', id: 1, status: 200, headers: [], apiVersion: 1, tunnelVersion: 1 });
    t.socket.hostSend({ kind: 'end', id: 1, direction: 'response' });
    expect(t.frames.map((f) => (f as { kind: string }).kind)).toEqual(['response', 'end']);
    t.channel.send({ kind: 'end', id: 1, direction: 'request' });
    expect(t.socket.frames).toEqual([{ kind: 'end', id: 1, direction: 'request' }]);
  });

  it('主机 ping：回同一个 nonce 的 pong，不交给上层', async () => {
    const t = await ready();
    t.socket.hostSend({ kind: 'ping', nonce: 'n-1' });
    expect(t.socket.frames).toEqual([{ kind: 'pong', nonce: 'n-1' }]);
    expect(t.frames).toEqual([]);
  });

  it('自己每 20 秒 ping；60 秒没有匹配的 pong 就断开（dropped）', async () => {
    vi.useFakeTimers();
    const t = open();
    await vi.advanceTimersByTimeAsync(0);
    const socket = t.sockets[0]!;
    await vi.advanceTimersByTimeAsync(20_000);
    const ping = socket.frames.find((f) => f.kind === 'ping') as { nonce: string };
    expect(ping.nonce).toMatch(/^[\x21-\x7e]{1,64}$/);
    socket.hostSend({ kind: 'pong', nonce: ping.nonce });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.ends).toEqual([]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.ends).toEqual([{ kind: 'dropped' }]);
  });

  it('篡改、重放的记录，或者不认识的 pong：关闭整条通道（dropped），不当作身份问题', async () => {
    const t = await ready();
    t.socket.binary(new Uint8Array(40).fill(7));
    await flush();
    expect(t.ends).toEqual([{ kind: 'dropped' }]);
    expect(t.socket.closedBy).toBe('device');

    const u = await ready();
    u.socket.hostSend({ kind: 'pong', nonce: 'never-sent' });
    await flush();
    expect(u.ends).toEqual([{ kind: 'dropped' }]);
  });

  it('中转关闭配对时先发的 error 文本照样读出 code（例如 timeout、host_offline）', async () => {
    const t = await ready();
    t.socket.text({ kind: 'error', code: 'host_offline' });
    t.socket.farClose(4404);
    await flush();
    expect(t.ends).toEqual([{ kind: 'relay_error', code: 'host_offline' }]);
  });

  it('对面关闭、没有说原因：dropped；自己关闭：closed，send 抛错', async () => {
    const t = await ready();
    t.socket.farClose();
    await flush();
    expect(t.ends).toEqual([{ kind: 'dropped' }]);
    const u = await ready();
    u.channel.close();
    await flush();
    expect(u.ends).toEqual([{ kind: 'closed' }]);
    expect(() => u.channel.send({ kind: 'end', id: 1, direction: 'request' })).toThrow();
  });

  it('send 交给 socket 时抛错：整条通道销毁', async () => {
    const t = await ready();
    t.socket.readyState = 3;
    expect(() => t.channel.send({ kind: 'end', id: 1, direction: 'request' })).toThrow();
    await flush();
    expect(t.channel.state).toBe('closed');
  });
});

describe('直连外层（kb/plans/2026-12-04-hosted-direct-connect/direct-connection.md）', () => {
  const DIRECT = 'wss://atlas.example.ts.net/vibench/AbCd1234';

  function direct(host: Partial<FakeHostOptions> = {}, connectDeadline = true) {
    const keys = hostKeys();
    const sockets: FakeSocket[] = [];
    const ends: ChannelEnd[] = [];
    let ready: VersionInfo | undefined;
    const channel = new TunnelChannel({
      relayUrl: 'wss://relay.vibench.dev/ws',
      hostId: HOST_ID,
      pin: keys.publicKey,
      versions: WEB,
      direct: { url: DIRECT, connectDeadline },
      createSocket: (url, protocol) => {
        const socket = new FakeSocket(url, protocol, { privateKey: keys.privateKey, ...host });
        sockets.push(socket);
        return socket;
      },
      onReady: (versions) => void (ready = versions),
      onFrame: () => {},
      onEnd: (end) => void ends.push(end),
    });
    return { channel, sockets, ends, ready: () => ready };
  }

  it('直连地址和自己的子协议；打开后第一条就是 NK，不发 hello、不等 paired；版本相等才 ready', async () => {
    const t = direct();
    await flush();
    await flush();
    const socket = t.sockets[0]!;
    expect(socket.url).toBe(DIRECT);
    expect(socket.protocol).toBe('vibench-direct.v1');
    expect(socket.texts).toEqual([]);
    expect(socket.deviceVersions).toEqual(WEB);
    expect(t.ready()).toEqual(HOST_VERSIONS);
    expect(t.channel.state).toBe('ready');
  });

  it('收到文本消息：违规，关掉（dropped）', async () => {
    const t = direct({ silentHost: true });
    await flush();
    t.sockets[0]!.text({ kind: 'paired', connectionId: 'c'.repeat(22), versions: HOST_VERSIONS });
    await flush();
    expect(t.ends).toEqual([{ kind: 'dropped' }]);
    expect(t.sockets[0]!.closedBy).toBe('device');
  });

  it('socket 没打开就关了：direct_unreachable', async () => {
    const t = direct({ unreachable: true });
    t.sockets[0]!.farClose(1006);
    await flush();
    expect(t.ends).toEqual([{ kind: 'direct_unreachable' }]);
  });

  it('5 秒没打开：direct_unreachable；connectDeadline 为假（权限框开着）时不超时', async () => {
    vi.useFakeTimers();
    const t = direct({ unreachable: true });
    await vi.advanceTimersByTimeAsync(4999);
    expect(t.ends).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.ends).toEqual([{ kind: 'direct_unreachable' }]);

    const waiting = direct({ unreachable: true }, false);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(waiting.ends).toEqual([]);
    expect(waiting.channel.state).toBe('connecting');
  });

  it('打开了之后是握手期限：对方不回 NK，10 秒后 timeout', async () => {
    vi.useFakeTimers();
    const t = direct({ silentHost: true });
    await vi.advanceTimersByTimeAsync(9_999);
    expect(t.ends).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.ends).toEqual([{ kind: 'timeout', paired: true }]);
  });

  it('对方完不成固定公钥的 NK：identity_failed，和中转一样', async () => {
    const keys = hostKeys();
    const ends: ChannelEnd[] = [];
    new TunnelChannel({
      relayUrl: 'wss://relay.vibench.dev/ws',
      hostId: HOST_ID,
      pin: hostKeys().publicKey,
      versions: WEB,
      direct: { url: DIRECT, connectDeadline: true },
      createSocket: (url, protocol) => new FakeSocket(url, protocol, { privateKey: keys.privateKey }),
      onReady: () => {},
      onFrame: () => {},
      onEnd: (end) => void ends.push(end),
    });
    await flush();
    await flush();
    expect(ends).toEqual([{ kind: 'identity_failed' }]);
  });
});
