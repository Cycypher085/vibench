import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CandidateSlot, type PairingInput, PairingStore, StorageError } from '../src/lib/tunnel/store.ts';

// The one pairing slot in IndexedDB (tunnel-spec「Web 连接、凭据和错误语义」): the host and its pinned
// key, the generation every disconnect moves on, and the login with the revision every login,
// logout and clearing moves on, so that a late answer cannot bring back what was replaced.

const KEY = 'q83vEjRWeJq83vEjRWeJq83vEjRWeJq83vEjRWeJq80';
const INPUT: PairingInput = {
  relayUrl: 'wss://relay.vibench.dev/ws',
  hostId: `rh_${'a'.repeat(43)}`,
  pinnedKey: KEY,
  hostName: 'Atlas',
};
const NOW = Date.parse('2026-10-29T12:00:00Z');

afterEach(() => vi.restoreAllMocks());

describe('配对槽', () => {
  it('版本记录只属于当前配对，断开和重新配对清除，旧页不能补写，坏数据忽略', async () => {
    const store = new PairingStore(new IDBFactory());
    const { generation, hostId } = await store.pair(INPUT);
    const page = { apiVersion: 1, tunnelVersion: 1 };
    const record = { schema: 1 as const, hostId, page, host: page, at: NOW };
    expect(await store.writeVersions(generation, record)).toBe('written');
    expect(await store.readVersions()).toEqual(record);
    const next = await store.pair(INPUT);
    expect(await store.readVersions()).toBeUndefined();
    expect(await store.writeVersions(generation, record)).toBe('stale');
    await store.writeVersions(next.generation, { ...record, host: { ...page, apiVersion: -1 } });
    expect(await store.readVersions()).toBeUndefined();
    await store.writeVersions(next.generation, record);
    await store.disconnect();
    expect(await store.readVersions()).toBeUndefined();
  });
  it('没配对时读到 unpaired；配对后读回原样，generation 从 1 起', async () => {
    const store = new PairingStore(new IDBFactory());
    expect(await store.read()).toEqual({ status: 'unpaired', generation: 0 });
    const pairing = await store.pair(INPUT);
    expect(pairing).toMatchObject({
      ...INPUT,
      relayOrigin: 'wss://relay.vibench.dev',
      generation: 1,
      loginRevision: 0,
      session: null,
    });
    expect(await store.read()).toEqual({ status: 'paired', pairing });
  });

  it('断开：清掉配对和登录，generation 往前走；再配对接着加', async () => {
    const store = new PairingStore(new IDBFactory());
    await store.pair(INPUT);
    expect(await store.disconnect()).toBe(2);
    expect(await store.read()).toEqual({ status: 'unpaired', generation: 2 });
    expect((await store.pair(INPUT)).generation).toBe(3);
  });

  it('另一个标签页（同一个数据库）看到的是同一份', async () => {
    const idb = new IDBFactory();
    await new PairingStore(idb).pair(INPUT);
    expect(await new PairingStore(idb).read()).toMatchObject({ status: 'paired', pairing: { hostId: INPUT.hostId } });
  });

  it('读出来的东西不对（公钥不是 32 字节、中转地址不是 wss）当作存储故障，不当作没配对', async () => {
    for (const bad of [{ pinnedKey: 'short' }, { relayUrl: 'https://relay.vibench.dev/ws' }]) {
      const idb = new IDBFactory();
      await expect(new PairingStore(idb).pair({ ...INPUT, ...bad })).rejects.toThrow(StorageError);
    }
  });

  it('托管构建只认构建时的中转（C-O9）：IndexedDB 里中转不同的配对（例如环回地址）是存储故障，不拿它连；也写不进去', async () => {
    const BUILT = { relayUrl: 'wss://relay.vibench.dev/ws' };
    const LOOPBACK = { ...INPUT, relayUrl: 'ws://127.0.0.1:9/ws' };
    const idb = new IDBFactory();
    // Written by a page that takes any relay (the Mac's own build, a test harness).
    await new PairingStore(idb, { relayUrl: null }).pair(LOOPBACK);
    const hosted = new PairingStore(idb, BUILT);
    await expect(hosted.read()).rejects.toThrow(StorageError);
    await expect(hosted.paired()).rejects.toThrow(StorageError);
    const empty = new PairingStore(new IDBFactory(), BUILT);
    await expect(empty.pair(LOOPBACK)).rejects.toThrow(StorageError);
    await expect(empty.keep(LOOPBACK, { value: 'tok', expiresAt: NOW })).rejects.toThrow(StorageError);
    expect(await empty.read()).toEqual({ status: 'unpaired', generation: 0 });
    // The build's own relay, as always.
    await empty.keep(INPUT, { value: 'tok', expiresAt: NOW });
    expect(await empty.read()).toMatchObject({ status: 'paired', pairing: { relayUrl: INPUT.relayUrl } });
  });

  it('打不开数据库：读和写都抛 StorageError', async () => {
    const broken = {
      open: () => {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    } as unknown as globalThis.IDBFactory;
    const store = new PairingStore(broken);
    await expect(store.read()).rejects.toThrow(StorageError);
    await expect(store.pair(INPUT)).rejects.toThrow(StorageError);
  });
});

describe('登录的写入', () => {
  async function paired() {
    const store = new PairingStore(new IDBFactory());
    const pairing = await store.pair(INPUT);
    return { store, sent: { generation: pairing.generation, loginRevision: pairing.loginRevision } };
  }

  it('新登录：写下 session，revision 加一；同一个 session 续期只改到期，不加 revision', async () => {
    const { store, sent } = await paired();
    expect(await store.writeSession(sent, { kind: 'session', value: 'tok_1', expiresAt: NOW + 1000 })).toBe('written');
    const after = await store.paired();
    expect(after).toMatchObject({ loginRevision: 1, session: { value: 'tok_1', expiresAt: NOW + 1000 } });
    const renewed = { generation: after!.generation, loginRevision: after!.loginRevision };
    expect(await store.writeSession(renewed, { kind: 'session', value: 'tok_1', expiresAt: NOW + 9000 })).toBe(
      'written',
    );
    expect(await store.paired()).toMatchObject({
      loginRevision: 1,
      session: { value: 'tok_1', expiresAt: NOW + 9000 },
    });
  });

  it('登出是墓碑：清掉 session、revision 加一，登出前发出的请求迟到的续期写不进去', async () => {
    const { store, sent } = await paired();
    await store.writeSession(sent, { kind: 'session', value: 'tok_1', expiresAt: NOW + 1000 });
    const before = (await store.paired())!;
    const inFlight = { generation: before.generation, loginRevision: before.loginRevision };
    // What it cleared comes back once, for telling the host (security review 5).
    expect(await store.logout(before.generation)).toMatchObject({ ended: 'tok_1', pairing: { session: null } });
    expect(await store.paired()).toMatchObject({ loginRevision: 2, session: null });
    expect(await store.logout(before.generation)).toMatchObject({ ended: null });
    expect(await store.writeSession(inFlight, { kind: 'session', value: 'tok_1', expiresAt: NOW + 99_000 })).toBe(
      'stale',
    );
    expect(await store.paired()).toMatchObject({ session: null });
  });

  it('响应里删掉登录（Max-Age=0）同样是新的 revision', async () => {
    const { store, sent } = await paired();
    await store.writeSession(sent, { kind: 'session', value: 'tok_1', expiresAt: NOW + 1000 });
    expect(await store.writeSession({ ...sent, loginRevision: 1 }, { kind: 'session_cleared' })).toBe('written');
    expect(await store.paired()).toMatchObject({ loginRevision: 2, session: null });
  });

  it('两个标签页并发：先到的新登录生效，用旧 revision 发出的另一份写不进去', async () => {
    const idb = new IDBFactory();
    const a = new PairingStore(idb);
    const b = new PairingStore(idb);
    const pairing = await a.pair(INPUT);
    const sent = { generation: pairing.generation, loginRevision: pairing.loginRevision };
    const results = await Promise.all([
      a.writeSession(sent, { kind: 'session', value: 'tok_a', expiresAt: NOW + 1000 }),
      b.writeSession(sent, { kind: 'session', value: 'tok_b', expiresAt: NOW + 1000 }),
    ]);
    expect(results.toSorted()).toEqual(['stale', 'written']);
    expect((await a.paired())!.loginRevision).toBe(1);
  });

  it('断开以后迟到的登录写不进去，也不会复活配对', async () => {
    const { store, sent } = await paired();
    await store.disconnect();
    expect(await store.writeSession(sent, { kind: 'session', value: 'tok_late', expiresAt: NOW + 1000 })).toBe('stale');
    expect(await store.read()).toEqual({ status: 'unpaired', generation: 2 });
  });

  it('写不进去（存储满了、被拒）抛 StorageError，不假装成功', async () => {
    const { store, sent } = await paired();
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    await expect(store.writeSession(sent, { kind: 'session', value: 'tok_1', expiresAt: NOW + 1000 })).rejects.toThrow(
      StorageError,
    );
    vi.restoreAllMocks();
    expect(await store.paired()).toMatchObject({ session: null, loginRevision: 0 });
  });
});

describe('配对中的候选（只在内存）与保存', () => {
  const SESSION = { value: 'tok_login', expiresAt: NOW + 3_600_000 };

  it('候选的配对只在这个页面的内存里：登录照常写进去，IndexedDB 里什么都没有', async () => {
    const idb = new IDBFactory();
    const candidate = new CandidateSlot(INPUT);
    const pairing = (await candidate.paired())!;
    expect(pairing).toMatchObject({ ...INPUT, generation: 1, loginRevision: 0, session: null });
    const sent = { generation: pairing.generation, loginRevision: 0 };
    expect(await candidate.writeSession(sent, { kind: 'session', ...SESSION })).toBe('written');
    expect(await candidate.paired()).toMatchObject({ loginRevision: 1, session: SESSION });
    // A late answer for the login before it is not written.
    expect(await candidate.writeSession(sent, { kind: 'session', value: 'tok_old', expiresAt: NOW })).toBe('stale');
    expect(await new PairingStore(idb).read()).toEqual({ status: 'unpaired', generation: 0 });
  });

  it('保存：没有配对时一次写下配对和登录，generation 接着往前走', async () => {
    const store = new PairingStore(new IDBFactory());
    await store.pair(INPUT);
    await store.disconnect();
    const kept = await store.keep(INPUT, SESSION);
    expect(kept).toMatchObject({
      status: 'kept',
      pairing: { ...INPUT, generation: 3, loginRevision: 1, session: SESSION },
    });
    expect(await store.read()).toEqual({ status: 'paired', pairing: kept.pairing });
  });

  it('保存时已经有配对（另一个标签页刚配好）：不覆盖，说被占了', async () => {
    const idb = new IDBFactory();
    const other = await new PairingStore(idb).pair({ ...INPUT, hostName: 'Other' });
    const kept = await new PairingStore(idb).keep(INPUT, SESSION);
    expect(kept).toEqual({ status: 'taken', pairing: other });
    expect(await new PairingStore(idb).paired()).toEqual(other);
  });

  it('保存不进去：StorageError，什么都没留下', async () => {
    const store = new PairingStore(new IDBFactory());
    await store.read();
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    await expect(store.keep(INPUT, SESSION)).rejects.toThrow(StorageError);
    vi.restoreAllMocks();
    expect(await store.read()).toEqual({ status: 'unpaired', generation: 0 });
  });
});

// The notifications' owner (kb/plans/2026-10-29-hosted-pwa-relay/hosted-push.md「SW、点击与多标签」): a small
// public record beside the pairing, { generation, activeHostId, mode, notificationEnabled }, written
// in the same transactions as the pairing. The service worker reads only it, never the login.
describe('通知归属（service worker 读的公开记录）', () => {
  const SESSION = { value: 'tok_login', expiresAt: NOW + 3_600_000 };

  it('从没配对过：没有记录（null），不是「通知开着」', async () => {
    const store = new PairingStore(new IDBFactory());
    expect(await store.noticeOwner()).toBeNull();
  });

  it('配对、保存：记下这台主机和 generation，通知还没开', async () => {
    const store = new PairingStore(new IDBFactory());
    const pairing = await store.pair(INPUT);
    expect(await store.noticeOwner()).toEqual({
      mode: 'hosted',
      generation: pairing.generation,
      activeHostId: INPUT.hostId,
      notificationEnabled: false,
    });
    await store.disconnect();
    const kept = await store.keep(INPUT, SESSION);
    expect(await store.noticeOwner()).toEqual({
      mode: 'hosted',
      generation: kept.pairing.generation,
      activeHostId: INPUT.hostId,
      notificationEnabled: false,
    });
  });

  it('开启成功才记为开着；关掉记为关', async () => {
    const store = new PairingStore(new IDBFactory());
    const pairing = await store.pair(INPUT);
    expect(await store.setNotifications(pairing.generation, true)).toBe('written');
    expect(await store.noticeOwner()).toMatchObject({ activeHostId: INPUT.hostId, notificationEnabled: true });
    expect(await store.setNotifications(pairing.generation, false)).toBe('written');
    expect(await store.noticeOwner()).toMatchObject({ notificationEnabled: false });
  });

  it('断开：同一个事务里没有主机、通知关掉，generation 跟着往前走', async () => {
    const store = new PairingStore(new IDBFactory());
    const pairing = await store.pair(INPUT);
    await store.setNotifications(pairing.generation, true);
    const generation = await store.disconnect();
    expect(await store.noticeOwner()).toEqual({
      mode: 'hosted',
      generation,
      activeHostId: null,
      notificationEnabled: false,
    });
  });

  it('为断开前的配对开启（迟到的）写不进去，不会让新配对或断开后的通知开着', async () => {
    const store = new PairingStore(new IDBFactory());
    const before = await store.pair(INPUT);
    await store.disconnect();
    expect(await store.setNotifications(before.generation, true)).toBe('stale');
    expect(await store.noticeOwner()).toMatchObject({ activeHostId: null, notificationEnabled: false });
    await store.pair({ ...INPUT, hostId: `rh_${'b'.repeat(43)}` });
    expect(await store.setNotifications(before.generation, true)).toBe('stale');
    expect(await store.noticeOwner()).toMatchObject({ notificationEnabled: false });
  });

  it('记录里没有登录：读出来的只有这四项', async () => {
    const idb = new IDBFactory();
    const store = new PairingStore(idb);
    await store.keep(INPUT, SESSION);
    const owner = await new PairingStore(idb).noticeOwner();
    expect(Object.keys(owner!).sort()).toEqual(['activeHostId', 'generation', 'mode', 'notificationEnabled']);
    expect(JSON.stringify(owner)).not.toContain(SESSION.value);
  });

  it('只读这一条：读归属时不读配对（里面有登录）', async () => {
    const idb = new IDBFactory();
    await new PairingStore(idb).keep(INPUT, SESSION);
    const keys: unknown[] = [];
    const get = IDBObjectStore.prototype.get;
    vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (this: IDBObjectStore, key) {
      keys.push(key);
      return get.call(this, key);
    });
    await new PairingStore(idb).noticeOwner();
    expect(keys).toEqual(['notice']);
  });

  it('记录不对（主机 ID 不合法、开着却没有主机）：StorageError，不当作开着', async () => {
    for (const bad of [
      { schema: 1, mode: 'hosted', generation: 1, activeHostId: 'rh_short', notificationEnabled: true },
      { schema: 1, mode: 'hosted', generation: 1, activeHostId: null, notificationEnabled: true },
      { schema: 1, mode: 'local', generation: 1, activeHostId: null, notificationEnabled: true },
      { schema: 1, mode: 'hosted', generation: -1, activeHostId: null, notificationEnabled: false },
      'notice',
    ]) {
      const idb = new IDBFactory();
      const store = new PairingStore(idb);
      await store.read();
      await new Promise<void>((resolve, reject) => {
        const open = idb.open('vibench-hosted', 1);
        open.onsuccess = () => {
          const transaction = open.result.transaction('state', 'readwrite');
          transaction.objectStore('state').put(bad, 'notice');
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
        };
      });
      await expect(store.noticeOwner()).rejects.toThrow(StorageError);
    }
  });
});

describe('连接方式的记录（path）', () => {
  const DIRECT = 'wss://atlas.example.ts.net/vibench/AbCd1234';
  const record = (generation: number, choice: 'relay' | 'direct' = 'direct', decided: 'auto' | 'user' = 'auto') => ({
    schema: 1 as const,
    generation,
    choice,
    decided,
    directUrl: DIRECT,
  });

  async function plant(idb: IDBFactory, value: unknown): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const open = idb.open('vibench-hosted', 1);
      open.onsuccess = () => {
        const transaction = open.result.transaction('state', 'readwrite');
        transaction.objectStore('state').put(value, 'path');
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
      };
    });
  }

  it('只更新地址（审阅 B4）：选择原样留着，别的配对或没有记录时什么都不写', async () => {
    const store = new PairingStore(new IDBFactory());
    const pairing = await store.pair(INPUT);
    const other = 'wss://atlas.example.ts.net/vibench/Zyxw9876';
    expect(await store.writePathAddress(pairing.generation, other)).toBe('stale');
    expect(await store.readPath(pairing.generation)).toBeUndefined();
    await store.writePath(record(pairing.generation, 'direct', 'user'));
    expect(await store.writePathAddress(pairing.generation, other)).toBe('written');
    expect(await store.readPath(pairing.generation)).toEqual({ ...record(pairing.generation, 'direct', 'user'), directUrl: other });
    expect(await store.writePathAddress(pairing.generation, null)).toBe('written');
    expect(await store.readPath(pairing.generation)).toMatchObject({ choice: 'direct', decided: 'user', directUrl: null });
    expect(await store.writePathAddress(pairing.generation + 1, other)).toBe('stale');
  });

  it('写下、读回；配对之外的东西不动', async () => {
    const store = new PairingStore(new IDBFactory());
    const pairing = await store.pair(INPUT);
    expect(await store.readPath(pairing.generation)).toBeUndefined();
    expect(await store.writePath(record(pairing.generation))).toBe('written');
    expect(await store.readPath(pairing.generation)).toEqual(record(pairing.generation));
    expect(await store.read()).toEqual({ status: 'paired', pairing });
  });

  it('别的 generation 的记录读成没有；坏记录读成没有，不当作存储故障', async () => {
    const idb = new IDBFactory();
    const store = new PairingStore(idb);
    const pairing = await store.pair(INPUT);
    await plant(idb, record(pairing.generation + 1));
    expect(await store.readPath(pairing.generation)).toBeUndefined();
    for (const bad of [{ ...record(1), schema: 2 }, { ...record(1), choice: 'lan' }, 'direct', null]) {
      await plant(idb, bad);
      expect(await store.readPath(pairing.generation)).toBeUndefined();
    }
  });

  it('只写给现在的配对：断开之后、别的配对的写不进去', async () => {
    const store = new PairingStore(new IDBFactory());
    const pairing = await store.pair(INPUT);
    expect(await store.writePath(record(pairing.generation + 1))).toBe('stale');
    await store.disconnect();
    expect(await store.writePath(record(pairing.generation))).toBe('stale');
  });

  it('自动的结论只写进还没决定的配对；用户选的总能写', async () => {
    const store = new PairingStore(new IDBFactory());
    const { generation } = await store.pair(INPUT);
    expect(await store.writePath(record(generation, 'relay'))).toBe('written');
    expect(await store.writePath(record(generation, 'direct'))).toBe('stale');
    expect(await store.readPath(generation)).toEqual(record(generation, 'relay'));
    expect(await store.writePath(record(generation, 'direct', 'user'))).toBe('written');
    expect(await store.writePath(record(generation, 'relay', 'auto'))).toBe('stale');
    expect(await store.readPath(generation)).toEqual(record(generation, 'direct', 'user'));
  });

  it('断开、重新配对、保存新的配对：同一个事务里删掉', async () => {
    const idb = new IDBFactory();
    const store = new PairingStore(idb);
    const first = await store.pair(INPUT);
    await store.writePath(record(first.generation));
    const generation = await store.disconnect();
    expect(await store.readPath(generation)).toBeUndefined();
    expect(await store.readPath(first.generation)).toBeUndefined();

    const second = await store.pair(INPUT);
    await store.writePath(record(second.generation));
    const third = await store.pair(INPUT);
    expect(await store.readPath(second.generation)).toBeUndefined();
    expect(await store.readPath(third.generation)).toBeUndefined();

    await store.writePath(record(third.generation));
    const empty = await store.disconnect();
    // Planted for the generation the kept pairing will have: only deleting it in that transaction removes it.
    await plant(idb, record(empty + 1));
    const kept = await store.keep(INPUT, { value: 'tok', expiresAt: NOW });
    expect(kept.status).toBe('kept');
    expect(await store.readPath(kept.pairing.generation)).toBeUndefined();
  });
});
