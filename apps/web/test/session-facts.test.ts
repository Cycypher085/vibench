import { describe, expect, it } from 'vitest';
import {
  contextWords,
  type CoordinatorSession,
  exactSpan,
  sessionEffort,
  sessionTimes,
  windowWords,
} from '../src/lib/session-facts.ts';

// The current session on the title menu (kb/plans/2026-12-16-title-menu-config/index.md).

const START = Date.parse('2026-12-16T00:00:00.000Z');
const at = (seconds: number) => new Date(START + seconds * 1000).toISOString();
const session: CoordinatorSession = {
  n: 1,
  id: 'as_router',
  mode: 'isolated',
  choice: { agent: 'claude', model: 'claude-sonnet-5-5', effort: null },
  startedAt: at(0),
  lastActivityAt: at(600),
  observedEffort: 'medium',
  contextUsage: { usedTokens: 50_000, windowTokens: 1_000_000, percent: 5, at: at(600) },
};

describe('Context', () => {
  it.each([
    [1_000_000, '1M'],
    [400_000, '400K'],
    [200_000, '200K'],
    [258_400, '258K'],
  ])('窗口 %i 写成 %s', (tokens, words) => expect(windowWords(tokens)).toBe(words));

  it('百分比后面括号里是窗口大小；没有窗口只写百分比；没有数据写还没有', () => {
    const usage = session.contextUsage!;
    expect(contextWords(usage)).toBe('5% (1M)');
    expect(contextWords({ ...usage, percent: 37.6, windowTokens: 400_000 })).toBe('38% (400K)');
    expect(contextWords({ ...usage, windowTokens: null })).toBe('5%');
    expect(contextWords({ ...usage, percent: null })).toBe('还没有');
    expect(contextWords(null)).toBe('还没有');
  });
});

describe('effort', () => {
  it('写 Agent 实际用的；没报上来写要求的；都没有就是不知道', () => {
    expect(sessionEffort(session)).toBe('medium');
    const asked = { ...session, choice: { ...session.choice, effort: 'high' } };
    expect(sessionEffort({ ...asked, observedEffort: null })).toBe('high');
    expect(sessionEffort({ ...asked, observedEffort: 'medium' })).toBe('medium');
    expect(sessionEffort({ ...session, observedEffort: null })).toBeNull();
  });
});

const SECONDS: Record<string, number> = { 天: 86_400, 小时: 3600, 分: 60, 秒: 1 };
/** mulberry32, so that a failure comes back with the same seed. */
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

describe('时间', () => {
  it.each([
    [0, '0 秒'],
    [8, '8 秒'],
    [133, '2 分 13 秒'],
    [3605, '1 小时 0 分 5 秒'],
    [90_061, '1 天 1 小时 1 分 1 秒'],
  ])('%i 秒写成 %s', (seconds, words) => expect(exactSpan(seconds * 1000)).toBe(words));

  it('任何时长写出来再读回去，一秒不差，也不以 0 开头', () => {
    const random = seeded(20261216);
    for (let i = 0; i < 500; i++) {
      const seconds = Math.floor(random() * 10 ** (1 + Math.floor(random() * 7)));
      const words = exactSpan(seconds * 1000 + Math.floor(random() * 1000));
      const parts = words.split(' ');
      let read = 0;
      for (let p = 0; p < parts.length; p += 2) read += Number(parts[p]) * SECONDS[parts[p + 1]!]!;
      expect(read, words).toBe(seconds);
      if (seconds > 0) expect(parts[0], words).not.toBe('0');
    }
  });

  it('Total 从这条会话开始算，Last 从上一次收发算', () => {
    expect(sessionTimes(session, START + 733_000, null)).toEqual({ total: '12 分钟', last: '2 分 13 秒前' });
  });

  it('浏览器的时钟比 Server 慢：Last 不写成负的', () => {
    expect(sessionTimes(session, START + 590_000, null).last).toBe('0 秒前');
  });

  it('还没收发过就没有 Last；End 以后 Total 停住，也没有 Last', () => {
    expect(sessionTimes({ ...session, lastActivityAt: null }, START + 60_000, null)).toEqual({ total: '1 分钟', last: null });
    expect(sessionTimes(session, START + 9_000_000, at(3600))).toEqual({ total: '1 小时', last: null });
  });
});
