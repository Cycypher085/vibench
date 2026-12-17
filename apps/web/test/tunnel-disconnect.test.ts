import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type DisconnectSteps,
  disconnectHost,
  finishPendingDisconnect,
  PENDING_DISCONNECT,
  PUSH_CLEANUP,
} from '../src/lib/tunnel/disconnect.ts';
import { type PairingInput, PairingStore } from '../src/lib/tunnel/store.ts';

// 断开这台主机 (kb/plans/2026-10-29-hosted-pwa-relay/pairing-login.md「断开与多标签一致性」, PRD 功能 5): new
// business stops, this device's notifications are removed on the host as far as three seconds
// allow and in the browser, IndexedDB forgets the pairing (the other tabs are told), and what the
// page holds of the host goes. Offline it still clears everything here. A clearing IndexedDB refused
// is not called done, and a reopened page does not use the pairing it was told to forget.

const INPUT: PairingInput = {
  relayUrl: 'wss://relay.vibench.dev/ws',
  hostId: `rh_${'a'.repeat(43)}`,
  pinnedKey: 'q83vEjRWeJq83vEjRWeJq83vEjRWeJq83vEjRWeJq80',
  hostName: 'Atlas',
};

function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, String(value)),
  };
}

async function setup(changes: Partial<DisconnectSteps> = {}) {
  const store = new PairingStore(new IDBFactory());
  await store.pair(INPUT);
  const order: string[] = [];
  const marks = memoryStorage();
  const steps: DisconnectSteps = {
    freeze: () => void order.push('freeze'),
    subscriptionId: async () => {
      order.push('subscriptionId');
      return 'psub_1';
    },
    removeSubscription: async (id) => void order.push(`remove ${id}`),
    unsubscribe: async () => void order.push('unsubscribe'),
    endLogin: async () => {
      order.push('endLogin');
      return 'ended';
    },
    forget: async () => {
      order.push(`forget pending=${marks.getItem(PENDING_DISCONNECT) !== null}`);
      await store.disconnect();
    },
    halt: () => void order.push('halt'),
    clear: () => void order.push('clear'),
    marks,
    ...changes,
  };
  return { store, steps, order, marks };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('断开这台主机', () => {
  it('依次：停下业务、找到本机的订阅、主机删订阅且浏览器退订、请主机结束这台设备的登录、清 IndexedDB、清页面；标记用完就去掉', async () => {
    const t = await setup();
    expect(await disconnectHost(t.steps)).toEqual({
      status: 'done',
      remote: 'removed',
      browser: 'unsubscribed',
      login: 'ended',
    });
    expect(t.order).toEqual([
      'freeze',
      'subscriptionId',
      'remove psub_1',
      'unsubscribe',
      'endLogin',
      'forget pending=true',
      'clear',
    ]);
    expect(await t.store.read()).toEqual({ status: 'unpaired', generation: 2 });
    expect(t.marks.getItem(PENDING_DISCONNECT)).toBeNull();
    expect(t.marks.getItem(PUSH_CLEANUP)).toBeNull();
  });

  it('这台设备没在主机上开通知：不删，照样退订', async () => {
    const t = await setup({ subscriptionId: async () => null });
    expect(await disconnectHost(t.steps)).toMatchObject({ status: 'done', remote: 'none', browser: 'unsubscribed' });
    expect(t.order).not.toContainEqual(expect.stringMatching(/^remove/));
    expect(t.order).toContain('unsubscribe');
  });

  it('主机不在线（删订阅失败、登录结束不了）：本地照样全部清掉，说主机那边没清、那边的登录还在', async () => {
    const t = await setup({
      removeSubscription: async () => {
        throw new Error('连不上主机');
      },
      endLogin: async () => 'not_sent',
    });
    expect(await disconnectHost(t.steps)).toEqual({
      status: 'done',
      remote: 'unknown',
      browser: 'unsubscribed',
      login: 'not_sent',
    });
    expect(t.order.slice(-2)).toEqual(['forget pending=true', 'clear']);
    expect(await t.store.read()).toMatchObject({ status: 'unpaired' });
  });

  it('主机一直不回答：最多等 3 秒，然后照样清本地', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const t = await setup({
      subscriptionId: () => new Promise(() => undefined),
      unsubscribe: () => new Promise(() => undefined),
    });
    const done = disconnectHost(t.steps);
    await vi.advanceTimersByTimeAsync(2999);
    expect(t.order).not.toContain('clear');
    await vi.advanceTimersByTimeAsync(1);
    vi.useRealTimers();
    expect(await done).toMatchObject({ status: 'done', remote: 'unknown', browser: 'unknown' });
    expect(t.order.slice(-2)).toEqual(['forget pending=true', 'clear']);
    // Whether the browser dropped it is not known: the next account page tries again.
    expect(t.marks.getItem(PUSH_CLEANUP)).not.toBeNull();
  });

  it('浏览器退订失败也不挡断开：主机和浏览器的结果分开说，留下「要清理浏览器订阅」的标记（不含秘密）', async () => {
    const t = await setup({
      unsubscribe: async () => {
        throw new DOMException('no', 'InvalidStateError');
      },
    });
    expect(await disconnectHost(t.steps)).toMatchObject({ status: 'done', remote: 'removed', browser: 'failed' });
    expect(t.marks.getItem(PUSH_CLEANUP)).toBe('1');
    expect(t.marks.getItem(PENDING_DISCONNECT)).toBeNull();
  });

  it('主机删掉了、浏览器没退订成功，和反过来，是两种结果', async () => {
    const remoteOnly = await setup({ removeSubscription: async () => Promise.reject(new Error('offline')) });
    expect(await disconnectHost(remoteOnly.steps)).toMatchObject({
      status: 'done',
      remote: 'unknown',
      browser: 'unsubscribed',
    });
    expect(remoteOnly.marks.getItem(PUSH_CLEANUP)).toBeNull();
  });

  it('结束登录在删通知之后（删通知要用这次登录）、清配对之前；不回答最多再等 3 秒，抛错算不知道（审阅第 10 条）', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const hung = await setup({ endLogin: () => new Promise(() => undefined) });
    const done = disconnectHost(hung.steps);
    await vi.advanceTimersByTimeAsync(2999);
    expect(hung.order).not.toContain('clear');
    await vi.advanceTimersByTimeAsync(1);
    vi.useRealTimers();
    expect(await done).toMatchObject({ status: 'done', login: 'unknown' });
    expect(hung.order.slice(-2)).toEqual(['forget pending=true', 'clear']);
    const threw = await setup({ endLogin: () => Promise.reject(new Error('gone')) });
    expect(await disconnectHost(threw.steps)).toMatchObject({ status: 'done', login: 'unknown' });
  });

  it('IndexedDB 里的通知归属：断开后没有主机、通知关掉（service worker 从此只说来自之前的主机）', async () => {
    const t = await setup();
    const pairing = (await t.store.paired())!;
    await t.store.setNotifications(pairing.generation, true);
    await disconnectHost(t.steps);
    expect(await t.store.noticeOwner()).toMatchObject({ activeHostId: null, notificationEnabled: false });
  });

  it('IndexedDB 清不掉：不算断开完成；连接停下、页面里的照样清掉，标记留着', async () => {
    const t = await setup();
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    expect(await disconnectHost(t.steps)).toEqual({ status: 'storage_failed' });
    // The host was still asked to end the login before IndexedDB refused.
    expect(t.order.slice(-4)).toEqual(['endLogin', 'forget pending=true', 'halt', 'clear']);
    expect(t.marks.getItem(PENDING_DISCONNECT)).not.toBeNull();
  });
});

describe('重新打开时补做没完成的断开', () => {
  it('没有标记：什么都不做', async () => {
    const { store, marks } = await setup();
    expect(await finishPendingDisconnect(store, marks)).toBe('none');
    expect(await store.read()).toMatchObject({ status: 'paired' });
  });

  it('有标记：先清掉配对，再照常打开（回到连接你的 Mac）', async () => {
    const { store, marks } = await setup();
    marks.setItem(PENDING_DISCONNECT, '1');
    expect(await finishPendingDisconnect(store, marks)).toBe('finished');
    expect(await store.read()).toMatchObject({ status: 'unpaired' });
    expect(marks.getItem(PENDING_DISCONNECT)).toBeNull();
  });

  it('还是清不掉：说没完成，不用旧的配对', async () => {
    const { store, marks } = await setup();
    marks.setItem(PENDING_DISCONNECT, '1');
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    expect(await finishPendingDisconnect(store, marks)).toBe('failed');
    expect(marks.getItem(PENDING_DISCONNECT)).not.toBeNull();
  });
});

describe('几个标签页', () => {
  it('两个标签页同时断开：都成功，generation 只往前走；断开前发出的续期迟到了也写不回去', async () => {
    const idb = new IDBFactory();
    const a = new PairingStore(idb);
    const pairing = await a.pair(INPUT);
    const b = new PairingStore(idb);
    const sent = { generation: pairing.generation, loginRevision: pairing.loginRevision };
    const [one, two] = await Promise.all([a.disconnect(), b.disconnect()]);
    expect([one, two].toSorted()).toEqual([2, 3]);
    expect(await b.writeSession(sent, { kind: 'session', value: 'tok_late', expiresAt: Date.now() + 1000 })).toBe(
      'stale',
    );
    expect(await a.read()).toEqual({ status: 'unpaired', generation: 3 });
  });

  it('关掉标签页再打开：读到的是没有配对', async () => {
    const idb = new IDBFactory();
    const t = await setup({ forget: async () => void (await new PairingStore(idb).disconnect()) });
    await new PairingStore(idb).pair(INPUT);
    await disconnectHost(t.steps);
    expect(await new PairingStore(idb).read()).toMatchObject({ status: 'unpaired' });
  });
});
