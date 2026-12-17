import { describe, expect, it } from 'vitest';
import { asksForHomeScreen, isProbePath } from '../src/lib/hosted-shell.ts';

// The hosted page before it is paired (总 plan PRD 功能 2 第 1 步): on an iPhone's browser it first asks
// to be added to the home screen, since Safari and the home screen app keep their storage apart and
// only the app gets notifications.

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1';
const IPAD_SAFARI =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15';
const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';

describe('asksForHomeScreen', () => {
  it('iPhone 和 iPad 的浏览器里提示先添加到主屏幕', () => {
    expect(asksForHomeScreen({ userAgent: IPHONE_SAFARI, maxTouchPoints: 5, standalone: false })).toBe(true);
    expect(asksForHomeScreen({ userAgent: IPAD_SAFARI, maxTouchPoints: 5, standalone: false })).toBe(true);
  });

  it('从主屏幕打开的不再提示', () => {
    expect(asksForHomeScreen({ userAgent: IPHONE_SAFARI, maxTouchPoints: 5, standalone: true })).toBe(false);
  });

  it('Mac 和 Android 的浏览器不提示', () => {
    expect(asksForHomeScreen({ userAgent: IPAD_SAFARI, maxTouchPoints: 0, standalone: false })).toBe(false);
    expect(asksForHomeScreen({ userAgent: ANDROID_CHROME, maxTouchPoints: 5, standalone: false })).toBe(false);
  });
});

describe('isProbePath', () => {
  it('只有 /probe（结尾的斜杠也算）是探测页', () => {
    expect(isProbePath('/probe')).toBe(true);
    expect(isProbePath('/probe/')).toBe(true);
    expect(isProbePath('/')).toBe(false);
    expect(isProbePath('/probe/x')).toBe(false);
    expect(isProbePath('/issues/probe')).toBe(false);
  });
});
