import { describe, expect, it } from 'vitest';
import { legacyRoutes } from '../src/app/legacy-routes.ts';
import { paletteAt, readThemeChoice, resolveTheme, saveThemeChoice, THEME_COLOR, THEME_KEY } from '../src/lib/theme.ts';

// The theme the user picked in the menu, kept in this browser, and the theme it comes to.

/** A storage that keeps what it is given. */
function memory(seed: Record<string, string> = {}) {
  const held = new Map(Object.entries(seed));
  return {
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => void held.set(key, value),
    held,
  };
}
/** The browser refuses to hand the storage out (a private window, blocked site data). */
const refused = () => {
  throw new DOMException('denied', 'SecurityError');
};
const throwing = {
  getItem: () => {
    throw new Error('quota');
  },
  setItem: () => {
    throw new Error('quota');
  },
};

describe('主题的选择', () => {
  it('没有存过时是自动', () => {
    expect(readThemeChoice(() => memory())).toBe('auto');
    expect(readThemeChoice(() => undefined)).toBe('auto');
  });

  it('存过的浅色、深色、自动读回来', () => {
    const storage = memory();
    saveThemeChoice('dark', () => storage);
    expect(storage.held.get(THEME_KEY)).toBe('dark');
    expect(readThemeChoice(() => storage)).toBe('dark');
    saveThemeChoice('light', () => storage);
    expect(readThemeChoice(() => storage)).toBe('light');
    saveThemeChoice('auto', () => storage);
    expect(readThemeChoice(() => storage)).toBe('auto');
  });

  it('存了不认识的值当作自动', () => {
    for (const value of ['', 'Dark', 'system', '"dark"', 'null']) {
      expect(readThemeChoice(() => memory({ [THEME_KEY]: value }))).toBe('auto');
    }
  });

  it('读取抛错时是自动，不抛出', () => {
    expect(readThemeChoice(refused)).toBe('auto');
    expect(readThemeChoice(() => throwing)).toBe('auto');
  });

  it('写入抛错时不抛出', () => {
    expect(() => saveThemeChoice('dark', refused)).not.toThrow();
    expect(() => saveThemeChoice('dark', () => throwing)).not.toThrow();
    expect(() => saveThemeChoice('dark', () => undefined)).not.toThrow();
  });
});

describe('解析出实际的主题', () => {
  it('自动跟随系统，浅色和深色不看系统', () => {
    expect(resolveTheme('auto', true)).toBe('dark');
    expect(resolveTheme('auto', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('light', false)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('dark', true)).toBe('dark');
  });

  it('地址栏的颜色是两种主题的底色', () => {
    expect(THEME_COLOR).toEqual({ light: '#dce8e3', dark: '#121a1e' });
  });
});

// Signal Box keeps the enamel; every other page, shared ones included, is in the Coordinator's greys.
describe('页面的配色', () => {
  it('/v1 下面是 Signal Box，别的都是 Coordinator', () => {
    for (const path of ['/v1', '/v1/', '/v1/devices', '/V1/workbench']) expect(paletteAt(path)).toBe('signal-box');
    for (const path of ['/', '/devices', '/devices/d1', '/account', '/connection', '/projects/p/settings', '/coordinators/c/report', '/login', '/v10', '/v1x']) {
      expect(paletteAt(path)).toBe('coordinator');
    }
  });

  it('旧书签首帧就是它要去的那一边的配色', () => {
    for (const [route, target] of Object.entries(legacyRoutes)) {
      const path = '/' + route.replace(/:\w+/g, 'x1');
      expect([path, paletteAt(path)]).toEqual([path, paletteAt(target(path))]);
    }
  });
});
