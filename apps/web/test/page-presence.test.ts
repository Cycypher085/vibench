import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPagePresence, followPage } from '../src/lib/page-presence.ts';
import type { ConnectionControl, ConnectionStatus } from '../src/lib/tunnel/connection.ts';
import type { StreamState } from '../src/lib/stream.ts';

// What the browser says of the page (the network gone, back after a while away) and what the page
// does with it: the push channel and the hosted page's tunnel started over. Fake clock, fake window.

afterEach(() => vi.useRealTimers());

/** Lets the awaits inside a listener run. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

function setup({
  hosted = true,
  handshake = () => Promise.resolve(),
}: {
  hosted?: boolean;
  handshake?: () => Promise<void>;
} = {}) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(100_000);
  const calls: string[] = [];
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
  const listeners = new Set<() => void>();
  const settled = handshake;
  let status: ConnectionStatus = 'connected';
  const connection = {
    get state() {
      return { status };
    },
    watch: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    retry: () => void calls.push('retry'),
    networkLost: () => void calls.push('tunnel.lost'),
    resume: async ({ handshake: shake }: { handshake: boolean } = { handshake: true }) => {
      await settled();
      calls.push(`resume:${shake}`);
    },
  } as unknown as ConnectionControl;
  const stream = {
    state: 'open' as StreamState,
    reconnect: () => void calls.push('stream.reconnect'),
    networkLost: () => void calls.push('stream.lost'),
  };
  const presence = createPagePresence();
  followPage({
    window,
    document,
    presence,
    stream,
    connection: hosted ? connection : undefined,
    checkVersion: () => void calls.push('version.check'),
    onBack: () => void calls.push('reread'),
  });
  const visibility = (state: DocumentVisibilityState) => {
    document.visibilityState = state;
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const become = (next: ConnectionStatus) => {
    status = next;
    for (const listener of listeners) listener();
  };
  return { calls, window, document, presence, stream, visibility, become };
}

describe('离开又回来', () => {
  it('离开超过 10 秒：当场记下回来的时刻，换握手，推送重连', async () => {
    const t = setup();
    t.visibility('hidden');
    vi.setSystemTime(110_001);
    t.visibility('visible');
    // At once, before anything is awaited: no look at the sources may come between.
    expect(t.presence.state.quietFrom).toBe(110_001);
    await settle();
    expect(t.calls).toEqual(['resume:true', 'version.check', 'stream.reconnect']);
  });

  it('不到 10 秒：只重新读配对，查版本', async () => {
    const t = setup();
    t.visibility('hidden');
    vi.setSystemTime(110_000);
    t.visibility('visible');
    await settle();
    expect(t.presence.state.quietFrom).toBe(0);
    expect(t.calls).toEqual(['resume:false', 'version.check']);
  });

  it('页面被浏览器冻结过：换握手', async () => {
    const t = setup();
    t.document.dispatchEvent(new Event('resume'));
    await settle();
    expect(t.presence.state.quietFrom).toBe(100_000);
    expect(t.calls).toEqual(['resume:true']);
  });
});

describe('网络', () => {
  it('浏览器说没网了：记下时间，推送当作断了', () => {
    const t = setup();
    t.window.dispatchEvent(new Event('offline'));
    vi.setSystemTime(101_000);
    t.window.dispatchEvent(new Event('offline'));
    expect(t.presence.state.offlineSince).toBe(100_000);
    expect(t.calls).toEqual(['tunnel.lost', 'stream.lost', 'tunnel.lost', 'stream.lost']);
  });

  it('网回来了：说过没网的，换握手之后才撤掉那个状态', async () => {
    const t = setup();
    t.window.dispatchEvent(new Event('offline'));
    t.calls.length = 0;
    t.window.dispatchEvent(new Event('online'));
    expect(t.presence.state.offlineSince).toBe(100_000);
    await settle();
    expect(t.calls).toEqual(['version.check', 'stream.reconnect', 'resume:true']);
    expect(t.presence.state.offlineSince).toBeUndefined();
  });

  it('握手还没完又没网了：旧握手完成时不能撤掉后来的那次 offline', async () => {
    const waiting: (() => void)[] = [];
    const t = setup({ handshake: () => new Promise<void>((resolve) => waiting.push(resolve)) });
    t.window.dispatchEvent(new Event('offline'));
    t.window.dispatchEvent(new Event('online'));
    vi.setSystemTime(101_000);
    t.window.dispatchEvent(new Event('offline'));
    waiting[0]!();
    await settle();
    expect(t.presence.state.offlineSince).toBe(100_000);
    // The network again: this handshake's end is the one that counts.
    t.window.dispatchEvent(new Event('online'));
    waiting[1]!();
    await settle();
    expect(t.presence.state.offlineSince).toBeUndefined();
  });

  it('没说过没网的 online：照旧只让连接马上试一次', async () => {
    const t = setup();
    t.window.dispatchEvent(new Event('online'));
    await settle();
    expect(t.calls).toEqual(['retry', 'version.check', 'stream.reconnect']);
  });

  it('本机入口没有隧道：网回来了当场撤掉', () => {
    const t = setup({ hosted: false });
    t.window.dispatchEvent(new Event('offline'));
    t.window.dispatchEvent(new Event('online'));
    expect(t.presence.state.offlineSince).toBeUndefined();
  });
});

describe('隧道回来了', () => {
  it('重新读取；推送在等下一次重试的话马上连', () => {
    const t = setup();
    t.become('reconnecting');
    t.stream.state = 'closed';
    t.become('connected');
    expect(t.calls).toEqual(['reread', 'stream.reconnect']);
  });

  it('推送正连着或在路上就不打扰；刚登录、第一次连上不算回来', () => {
    const t = setup();
    for (const state of ['open', 'connecting'] as const) {
      t.stream.state = state;
      t.become('host_offline');
      t.become('connected');
    }
    expect(t.calls).toEqual(['reread', 'reread']);
    t.calls.length = 0;
    t.become('auth_required');
    t.become('connected');
    t.become('connecting');
    t.become('connected');
    expect(t.calls).toEqual([]);
  });
});
