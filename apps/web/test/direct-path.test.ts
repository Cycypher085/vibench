import { describe, expect, it, vi } from 'vitest';
import { offerFromHost, watchLocalNetwork } from '../src/app/direct-path.ts';

// The browser's local network permission, read once and followed (Chrome asks before a page opens a
// connection to a private address), and the host's direct address handed to the connection
// (kb/plans/2026-12-04-hosted-direct-connect/direct-connection.md 关键决策 8、10).

class FakeStatus extends EventTarget {
  state: PermissionState;
  constructor(state: PermissionState) {
    super();
    this.state = state;
  }
  change(state: PermissionState) {
    this.state = state;
    this.dispatchEvent(new Event('change'));
  }
}

describe('本地网络的权限', () => {
  it('依次试 local-network-access、local-network；读到的跟着 change 变', async () => {
    const status = new FakeStatus('prompt');
    const asked: string[] = [];
    const watch = watchLocalNetwork({
      query: async ({ name }: { name: string }) => {
        asked.push(name);
        if (name === 'local-network-access') throw new TypeError('unknown permission');
        return status as unknown as PermissionStatus;
      },
    } as unknown as Permissions);
    expect(watch.state()).toBe('unknown');
    await watch.ready;
    expect(asked).toEqual(['local-network-access', 'local-network']);
    expect(watch.state()).toBe('prompt');
    status.change('granted');
    expect(watch.state()).toBe('granted');
  });

  it('读不了这个权限的浏览器（Safari、iPhone 抛 TypeError）、没有 permissions：unknown', async () => {
    const refusing = watchLocalNetwork({
      query: async () => {
        throw new TypeError('unknown permission');
      },
    } as unknown as Permissions);
    await refusing.ready;
    expect(refusing.state()).toBe('unknown');
    const none = watchLocalNetwork(undefined);
    await none.ready;
    expect(none.state()).toBe('unknown');
  });
});

describe('问主机的直连地址', () => {
  it('有地址交给连接，没有就是 null；读失败什么都不做', async () => {
    const offer = vi.fn();
    const connection = { offer, generation: 1 };
    await offerFromHost(connection, async () => ({ direct: { url: 'wss://atlas.tail1.ts.net/vibench/AbCd1234' } }));
    await offerFromHost(connection, async () => ({ direct: null }));
    await offerFromHost(connection, async () => {
      throw new Error('401');
    });
    await offerFromHost(undefined, async () => ({ direct: null }));
    expect(offer.mock.calls).toEqual([['wss://atlas.tail1.ts.net/vibench/AbCd1234'], [null]]);
  });

  it('回答到的时候配对已经换了：不交给连接（审阅 B8）', async () => {
    const offer = vi.fn();
    const connection = { offer, generation: 1 as number | undefined };
    let answer!: (value: { direct: { url: string } }) => void;
    const asked = offerFromHost(connection, () => new Promise((resolve) => (answer = resolve)));
    connection.generation = 2;
    answer({ direct: { url: 'wss://old.tail1.ts.net/vibench/AbCd1234' } });
    await asked;
    expect(offer).not.toHaveBeenCalled();
  });

  it('同一配对先问的后答：只用后问的那次（审阅 B8）', async () => {
    const offer = vi.fn();
    const connection = { offer, generation: 1 as number | undefined };
    let first!: (value: { direct: { url: string } | null }) => void;
    const slow = offerFromHost(connection, () => new Promise((resolve) => (first = resolve)));
    await offerFromHost(connection, async () => ({ direct: null }));
    first({ direct: { url: 'wss://old.tail1.ts.net/vibench/AbCd1234' } });
    await slow;
    expect(offer.mock.calls).toEqual([[null]]);
  });
});
