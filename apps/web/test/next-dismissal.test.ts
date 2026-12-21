import { expect, it } from 'vitest';
import {
  dismissNext,
  dismissedWords,
  NEXT_DISMISS_MS,
  NEXT_DISMISSED_KEY,
  nextDismissed,
  undoDismiss,
} from '../src/lib/next-dismissal.ts';

const pageWith = (held: Record<string, string> = {}) => ({
  held,
  localStorage: {
    getItem: (key: string) => held[key] ?? null,
    setItem: (key: string, value: string) => void (held[key] = value),
  },
});
const blocked = {
  get localStorage(): Storage {
    throw new DOMException('denied', 'SecurityError');
  },
};
const at = new Date('2026-12-21T08:00:00Z');
const later = (ms: number) => new Date(+at + ms);

it('关闭后 1 小时内不再提示，到点那一刻起又提示', () => {
  const page = pageWith();
  expect(nextDismissed(page, 'c1', at)).toBe(false);
  dismissNext(page, 'c1', at);
  expect(nextDismissed(page, 'c1', at)).toBe(true);
  expect(nextDismissed(page, 'c1', later(NEXT_DISMISS_MS - 1))).toBe(true);
  expect(nextDismissed(page, 'c1', later(NEXT_DISMISS_MS))).toBe(false);
});

it('按 Coordinator 记，互不影响；撤销只清这一个', () => {
  const page = pageWith();
  dismissNext(page, 'c1', at);
  expect(nextDismissed(page, 'c2', at)).toBe(false);
  dismissNext(page, 'c2', at);
  undoDismiss(page, 'c1');
  expect(nextDismissed(page, 'c1', at)).toBe(false);
  expect(nextDismissed(page, 'c2', at)).toBe(true);
});

it('再关一次从这次算起；记下时丢掉已过期的', () => {
  const page = pageWith();
  dismissNext(page, 'c1', at);
  dismissNext(page, 'c2', later(NEXT_DISMISS_MS / 2));
  expect(nextDismissed(page, 'c2', later(NEXT_DISMISS_MS))).toBe(true);
  dismissNext(page, 'c3', later(NEXT_DISMISS_MS));
  expect(Object.keys(JSON.parse(page.held[NEXT_DISMISSED_KEY]!))).toEqual(['c2', 'c3']);
});

it('存的值坏了当没记过，下次关闭照常记下', () => {
  for (const bad of ['{', 'null', '[1]', '"x"', '{"c1":"soon"}', '{"c1":null}']) {
    const page = pageWith({ [NEXT_DISMISSED_KEY]: bad });
    expect(nextDismissed(page, 'c1', at)).toBe(false);
    dismissNext(page, 'c1', at);
    expect(nextDismissed(page, 'c1', at)).toBe(true);
  }
});

it('浏览器不给存储时什么都不记，提示照常显示，也不报错', () => {
  expect(() => dismissNext(blocked, 'c1', at)).not.toThrow();
  expect(() => undoDismiss(blocked, 'c1')).not.toThrow();
  expect(nextDismissed(blocked, 'c1', at)).toBe(false);
});

it('提示行说的时长从同一个常量算出', () => {
  expect(NEXT_DISMISS_MS).toBe(3_600_000);
  expect(dismissedWords()).toBe('已关闭，1 小时内本页不再提示下一件');
});
