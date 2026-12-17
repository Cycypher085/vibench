import { describe, expect, it } from 'vitest';
import { fc } from '../../../packages/connection/test/support/property.ts';
import {
  afterChoice,
  afterProbe,
  allowedDirect,
  currentPath,
  type PathChoice,
  pathDecision,
  type PathRecord,
  pathWriteAllowed,
  withOffer,
} from '../src/lib/tunnel/path.ts';

// How a hosted page reaches its host (kb/plans/2026-12-04-hosted-direct-connect/direct-connection.md
// 「第一次的选择」「数据变动」): through the relay, or straight over the user's tailnet to the address the
// host gives, when it is of a shape the build allows. The first choice is made once per pairing, by
// one probe; after the user chose, nothing chooses for them.

const TAILNET = ['wss://*.ts.net'];
const LOOPBACK = ['ws://127.0.0.1:*'];
const URL_A = 'wss://atlas.example.ts.net/vibench/AbCd1234';
const URL_B = 'wss://orbit.example.ts.net/vibench/Zz9_-xYw';

describe('allowedDirect：只认构建允许的形状', () => {
  it('ts.net 下的机器名，路径是 /vibench/<8 个字符>', () => {
    expect(allowedDirect(URL_A, TAILNET)).toBe(true);
    expect(allowedDirect(URL_B, TAILNET)).toBe(true);
    expect(allowedDirect('ws://127.0.0.1:4632/vibench/AbCd1234', LOOPBACK)).toBe(true);
    expect(allowedDirect('wss://exact.example.com/vibench/AbCd1234', ['wss://exact.example.com'])).toBe(true);
  });

  it.each([
    ['ts.net 本身', 'wss://ts.net/vibench/AbCd1234'],
    ['evilts.net', 'wss://evilts.net/vibench/AbCd1234'],
    ['后缀之后还有别的', 'wss://atlas.ts.net.evil.com/vibench/AbCd1234'],
    ['带端口', 'wss://atlas.tail1.ts.net:8443/vibench/AbCd1234'],
    ['带 query', `${URL_A}?x=1`],
    ['空的 query', `${URL_A}?`],
    ['带 fragment', `${URL_A}#x`],
    ['带用户信息', 'wss://me@atlas.tail1.ts.net/vibench/AbCd1234'],
    ['路径不是 /vibench/<8 位>', 'wss://atlas.tail1.ts.net/vibench/AbCd123'],
    ['路径多一段', 'wss://atlas.tail1.ts.net/vibench/AbCd1234/x'],
    ['路径少一段', 'wss://atlas.tail1.ts.net/AbCd1234'],
    ['结尾多一个斜杠', 'wss://atlas.tail1.ts.net/vibench/AbCd1234/'],
    ['双斜杠', 'wss://atlas.tail1.ts.net//vibench/AbCd1234'],
    ['不是 wss', 'ws://atlas.tail1.ts.net/vibench/AbCd1234'],
    ['https', 'https://atlas.tail1.ts.net/vibench/AbCd1234'],
    ['不是地址', 'not a url'],
  ])('%s：不行', (_, url) => {
    expect(allowedDirect(url, TAILNET)).toBe(false);
  });

  it('回环的规则只认那个主机；没有规则（本机构建、没开直连的构建）什么都不认', () => {
    expect(allowedDirect('ws://localhost:4632/vibench/AbCd1234', LOOPBACK)).toBe(false);
    expect(allowedDirect('wss://127.0.0.1:4632/vibench/AbCd1234', LOOPBACK)).toBe(false);
    expect(allowedDirect(URL_A, LOOPBACK)).toBe(false);
    expect(allowedDirect(URL_A, [])).toBe(false);
    expect(allowedDirect('wss://other.example.com/vibench/AbCd1234', ['wss://exact.example.com'])).toBe(false);
  });
});

describe('第一次的选择', () => {
  const decide = (record: PathRecord | undefined, offer: string | null, generation = 3) =>
    pathDecision({ record, offer, allowed: TAILNET, generation });

  it('还没决定：用中转；主机给了合规的地址就试一次，没给或不合规就不试', () => {
    expect(decide(undefined, URL_A)).toEqual({ open: 'relay', probe: URL_A });
    expect(decide(undefined, null)).toEqual({ open: 'relay' });
    expect(decide(undefined, 'wss://evilts.net/vibench/AbCd1234')).toEqual({ open: 'relay' });
  });

  it('试通了记成直连（auto），没通记成中转；之后不再试', () => {
    const ok = afterProbe(undefined, 3, URL_A, true)!;
    expect(ok).toEqual({ schema: 1, generation: 3, choice: 'direct', decided: 'auto', directUrl: URL_A });
    expect(decide(ok, URL_A)).toEqual({ open: 'direct', url: URL_A });
    const failed = afterProbe(undefined, 3, URL_A, false)!;
    expect(failed).toEqual({ schema: 1, generation: 3, choice: 'relay', decided: 'auto', directUrl: URL_A });
    expect(decide(failed, URL_A)).toEqual({ open: 'relay' });
    // A second result for the same pairing changes nothing.
    expect(afterProbe(failed, 3, URL_A, true)).toBeUndefined();
  });

  it('用户选的不被自动改；选直连用主机给的地址', () => {
    const user = afterChoice(undefined, 3, 'direct', URL_A, TAILNET);
    expect(user).toEqual({ schema: 1, generation: 3, choice: 'direct', decided: 'user', directUrl: URL_A });
    expect(afterProbe(user, 3, URL_A, false)).toBeUndefined();
    const relay = afterChoice(user, 3, 'relay', null, TAILNET);
    expect(relay).toEqual({ schema: 1, generation: 3, choice: 'relay', decided: 'user', directUrl: URL_A });
  });

  it('设成直连而地址不能用（主机不再给、形状不合）：不连也不退回中转', () => {
    const user = afterChoice(undefined, 3, 'direct', URL_A, TAILNET);
    const gone = withOffer(user, 3, null, TAILNET)!;
    expect(gone.directUrl).toBeNull();
    expect(decide(gone, null)).toEqual({ open: 'direct', url: null });
    expect(pathDecision({ record: user, offer: URL_A, allowed: [], generation: 3 })).toEqual({
      open: 'direct',
      url: null,
    });
  });

  it('主机给的地址更新记录里的地址；没记录时什么都不写（Mac 没开直连时不记）', () => {
    expect(withOffer(undefined, 3, URL_A, TAILNET)).toBeUndefined();
    const record = afterProbe(undefined, 3, URL_A, true)!;
    expect(withOffer(record, 3, URL_B, TAILNET)).toEqual({ ...record, directUrl: URL_B });
    expect(withOffer(record, 3, URL_A, TAILNET)).toBeUndefined();
    expect(withOffer(record, 3, 'wss://evilts.net/vibench/AbCd1234', TAILNET)).toEqual({ ...record, directUrl: null });
  });

  it('别的配对的记录、坏记录都读成没有', () => {
    const record = afterProbe(undefined, 3, URL_A, true)!;
    expect(currentPath(record, 3)).toEqual(record);
    expect(currentPath(record, 4)).toBeUndefined();
    expect(currentPath({ ...record, schema: 2 }, 3)).toBeUndefined();
    expect(currentPath({ ...record, choice: 'tailnet' }, 3)).toBeUndefined();
    expect(currentPath({ ...record, decided: 'maybe' }, 3)).toBeUndefined();
    expect(currentPath({ ...record, directUrl: 7 }, 3)).toBeUndefined();
    expect(currentPath({ ...record, generation: '3' }, 3)).toBeUndefined();
    expect(currentPath(null, 3)).toBeUndefined();
    expect(currentPath('direct', 3)).toBeUndefined();
  });

  it('写记录：自动的结论只写进还没决定的配对（几个标签页同时试，只有一个算数）', () => {
    const relay = afterProbe(undefined, 3, URL_A, false)!;
    const direct = afterProbe(undefined, 3, URL_A, true)!;
    expect(pathWriteAllowed(undefined, direct)).toBe(true);
    expect(pathWriteAllowed(relay, direct)).toBe(false);
    expect(pathWriteAllowed(relay, { ...relay, directUrl: URL_B })).toBe(true);
    const user = afterChoice(relay, 3, 'direct', URL_A, TAILNET);
    expect(pathWriteAllowed(relay, user)).toBe(true);
    expect(pathWriteAllowed(user, direct)).toBe(false);
    expect(pathWriteAllowed(user, { ...user, choice: 'relay' })).toBe(true);
  });
});

// ---- properties --------------------------------------------------------------------------------

/** Addresses a host might give: the build's shape, and ones it must not take. */
const OFFERS = [
  URL_A,
  URL_B,
  null,
  'wss://evilts.net/vibench/AbCd1234',
  'wss://atlas.ts.net:444/vibench/AbCd1234',
  `${URL_A}?q`,
];

type Event =
  | { kind: 'offer'; url: string | null }
  | { kind: 'probed'; ok: boolean }
  | { kind: 'choose'; choice: PathChoice }
  | { kind: 'repair' }
  /** Another tab wrote, from what it read now or earlier (`stale`), and told this one. */
  | { kind: 'other'; ok: boolean; user: PathChoice | undefined; stale: boolean };

const events = fc.array(
  fc.oneof(
    fc.record({ kind: fc.constant('offer' as const), url: fc.constantFrom(...OFFERS) }),
    fc.record({ kind: fc.constant('probed' as const), ok: fc.boolean() }),
    fc.record({ kind: fc.constant('choose' as const), choice: fc.constantFrom<PathChoice>('relay', 'direct') }),
    fc.record({ kind: fc.constant('repair' as const) }),
    fc.record({
      kind: fc.constant('other' as const),
      ok: fc.boolean(),
      user: fc.option(fc.constantFrom<PathChoice>('relay', 'direct'), { nil: undefined }),
      stale: fc.boolean(),
    }),
  ),
  { minLength: 1, maxLength: 24 },
);

/**
 * One tab as the connection drives the pure steps: its record in memory, the one in IndexedDB that
 * every tab shares (a write as the store makes it), the probe in flight. Each step checks the four
 * rules: one automatic decision per pairing, nothing automatic after the user's, never the relay
 * while set to direct, never an address of another shape.
 */
function run(list: Event[]): void {
  let generation = 1;
  let stored: PathRecord | undefined;
  let memory: PathRecord | undefined;
  let offer: string | null = null;
  let probe: { url: string } | undefined;
  /** What another tab read before: its decision may come late. */
  let otherSaw: PathRecord | undefined;
  const automatic = new Map<number, number>();
  const userDecided = new Set<number>();

  const write = (next: PathRecord) => {
    const existing = currentPath(stored, generation);
    if (!pathWriteAllowed(existing, next)) {
      memory = existing;
      return;
    }
    const decides = next.decided === 'auto' && (existing?.decided !== 'auto' || existing.choice !== next.choice);
    if (decides) automatic.set(generation, (automatic.get(generation) ?? 0) + 1);
    if (next.decided === 'user') userDecided.add(generation);
    // ② Once the user chose, nothing written for this pairing is automatic.
    if (userDecided.has(generation)) expect(next.decided).toBe('user');
    stored = next;
    memory = next;
  };

  const look = () => {
    const decision = pathDecision({ record: memory, offer, allowed: TAILNET, generation });
    // ③ Set to direct: never the relay.
    if (memory?.choice === 'direct') expect(decision.open).toBe('direct');
    // ④ Nothing of another shape is opened or tried.
    if (decision.open === 'direct' && decision.url !== null) expect(allowedDirect(decision.url, TAILNET)).toBe(true);
    if ('probe' in decision && decision.probe !== undefined) {
      expect(allowedDirect(decision.probe, TAILNET)).toBe(true);
      probe ??= { url: decision.probe };
    }
  };

  for (const event of list) {
    if (event.kind === 'offer') {
      // As the host said it: the pure steps check the shape themselves.
      offer = event.url;
      const next = withOffer(memory, generation, event.url, TAILNET);
      if (next) write(next);
      look();
    } else if (event.kind === 'probed' && probe) {
      const next = afterProbe(memory, generation, probe.url, event.ok);
      probe = undefined;
      if (next) write(next);
    } else if (event.kind === 'choose') {
      probe = undefined;
      write(afterChoice(memory, generation, event.choice, offer, TAILNET));
      look();
    } else if (event.kind === 'repair') {
      generation += 1;
      stored = undefined;
      memory = undefined;
      otherSaw = undefined;
      offer = null;
      probe = undefined;
    } else if (event.kind === 'other') {
      const seen = event.stale ? otherSaw : currentPath(stored, generation);
      otherSaw = currentPath(stored, generation);
      const next =
        event.user !== undefined
          ? afterChoice(seen, generation, event.user, URL_A, TAILNET)
          : afterProbe(seen, generation, URL_A, event.ok);
      if (next) {
        const existing = currentPath(stored, generation);
        if (pathWriteAllowed(existing, next)) {
          const decides = next.decided === 'auto' && (existing?.decided !== 'auto' || existing.choice !== next.choice);
          if (decides) automatic.set(generation, (automatic.get(generation) ?? 0) + 1);
          if (next.decided === 'user') userDecided.add(generation);
          if (userDecided.has(generation)) expect(next.decided).toBe('user');
          stored = next;
        }
      }
      // The signal: this tab reads the record again, and its probe is called off.
      memory = currentPath(stored, generation);
      probe = undefined;
      look();
    }
    // ① One automatic decision per pairing, whoever wrote it.
    for (const count of automatic.values()) expect(count).toBeLessThanOrEqual(1);
    if (stored?.decided === 'user') expect(userDecided.has(generation)).toBe(true);
  }
}

describe('第一次的选择：随机的事件序列（固定种子）', () => {
  it('四条不变式在任何顺序下都成立', () => {
    fc.assert(fc.property(events, run));
  });
});
