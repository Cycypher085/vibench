import { describe, expect, it } from 'vitest';
import {
  boxHeight,
  clampView,
  cutOff,
  EMBED_BOX_MIN,
  EMBED_ZOOM_MAX,
  EMBED_ZOOM_STEP,
  type EmbedGeometry,
  type EmbedView,
  embedCap,
  fit,
  fitScale,
  pan,
  wheelView,
  zoomAt,
  zoomRange,
  zoomStep,
} from '../src/lib/embed-viewport.ts';

// The box of an embedded preview and what is seen in it
// (kb/plans/2026-11-14-plan-artifact-links/inline-preview.md): how high the box is, fit to width, zoom
// about a point, pan within the page. Two sets of numbers: a phone (a 390 × 844 screen, the plan's
// column 358 wide) and a desktop (a 900 high window, the column 720 wide).

const PHONE = { width: 358, cap: 422 };
const DESKTOP = { width: 720, cap: 450 };
/** #68's design page, and a page of the frame's starting size. */
const LONG = { w: 1280, h: 3891 };
const SCREEN = { w: 1280, h: 800 };
const SHORT = { w: 1280, h: 306 };

/** The page's point (in its own pixels) under a point of the box. */
const pageAt = (view: EmbedView, point: { x: number; y: number }) => ({
  x: (point.x - view.x) / view.s,
  y: (point.y - view.y) / view.s,
});

describe('框高', () => {
  it('上限约半屏：手机 422，桌面 450；很矮的窗口不低于 240', () => {
    expect(embedCap(844)).toBe(PHONE.cap);
    expect(embedCap(900)).toBe(DESKTOP.cap);
    expect(embedCap(300)).toBe(240);
  });

  it('适应宽度的比例：整页缩到框宽；比框窄的内容不放大', () => {
    expect(fitScale(PHONE.width, LONG)).toBeCloseTo(0.2797, 4);
    expect(fitScale(DESKTOP.width, LONG)).toBe(0.5625);
    expect(fitScale(DESKTOP.width, { w: 1800, h: 900 })).toBe(0.4);
    expect(fitScale(DESKTOP.width, { w: 200, h: 100 })).toBe(1);
  });

  it('还没有尺寸：按上限占位', () => {
    expect(boxHeight(undefined, PHONE.width, PHONE.cap)).toBe(422);
    expect(boxHeight(undefined, DESKTOP.width, DESKTOP.cap)).toBe(450);
  });

  it('内容更矮：缩到内容高 × 适应宽度的比例', () => {
    expect(boxHeight(SHORT, PHONE.width, PHONE.cap)).toBe(86);
    expect(boxHeight(SHORT, DESKTOP.width, DESKTOP.cap)).toBe(173);
    // A page of the starting size: 224 on the phone (less than half a screen), just the cap on the desktop.
    expect(boxHeight(SCREEN, PHONE.width, PHONE.cap)).toBe(224);
    expect(boxHeight(SCREEN, DESKTOP.width, DESKTOP.cap)).toBe(450);
    expect(boxHeight({ w: 1800, h: 900 }, DESKTOP.width, DESKTOP.cap)).toBe(360);
  });

  it('长内容：停在上限', () => {
    expect(boxHeight(LONG, PHONE.width, PHONE.cap)).toBe(422);
    expect(boxHeight(LONG, DESKTOP.width, DESKTOP.cap)).toBe(450);
  });

  it('小图不放大，按原来的高度；再矮也留得下按钮', () => {
    expect(boxHeight({ w: 200, h: 100 }, DESKTOP.width, DESKTOP.cap)).toBe(100);
    expect(boxHeight({ w: 64, h: 16 }, PHONE.width, PHONE.cap)).toBe(EMBED_BOX_MIN);
    expect(boxHeight({ w: 1280, h: 0 }, PHONE.width, PHONE.cap)).toBe(EMBED_BOX_MIN);
  });

  it('框宽还没量出来：按上限占位', () => {
    expect(boxHeight(LONG, 0, DESKTOP.cap)).toBe(450);
    expect(boxHeight(SHORT, 0, PHONE.cap)).toBe(422);
  });

  it('手机的缩略图：内容比框高才盖渐隐', () => {
    expect(cutOff(LONG, PHONE.width, PHONE.cap)).toBe(true);
    expect(cutOff(SCREEN, PHONE.width, PHONE.cap)).toBe(false);
    expect(cutOff(SHORT, PHONE.width, PHONE.cap)).toBe(false);
    expect(cutOff(undefined, PHONE.width, PHONE.cap)).toBe(false);
    // 1280 × 1508 comes to 421.77, a box of 422: within it.
    expect(cutOff({ w: 1280, h: 1508 }, PHONE.width, PHONE.cap)).toBe(false);
    expect(cutOff({ w: 1280, h: 1512 }, PHONE.width, PHONE.cap)).toBe(true);
  });
});

describe('适应宽度', () => {
  it('桌面：比例是框宽 / 内容宽，从左上角开始', () => {
    expect(fit({ box: { w: 720, h: 450 }, content: LONG })).toEqual({ s: 0.5625, x: 0, y: 0 });
  });

  it('手机：同样的算法，比例更小', () => {
    const view = fit({ box: { w: 358, h: 422 }, content: LONG });
    expect(view.s).toBeCloseTo(358 / 1280, 10);
    expect(view).toMatchObject({ x: 0, y: 0 });
  });

  it('比框窄的内容（小图）：不放大，水平居中', () => {
    expect(fit({ box: { w: 720, h: 100 }, content: { w: 200, h: 100 } })).toEqual({ s: 1, x: 260, y: 0 });
  });
});

describe('缩放', () => {
  const g: EmbedGeometry = { box: { w: 720, h: 450 }, content: LONG };

  it('比例的范围：最小到整页放进框里（不小于适应宽度的 1/4），最大是页面本身的 3 倍', () => {
    expect(zoomRange(g)).toEqual({ min: 0.5625 / 4, max: EMBED_ZOOM_MAX });
    // The whole page already fits at fit-width: no further out.
    expect(zoomRange({ box: { w: 720, h: 450 }, content: SCREEN })).toEqual({ min: 0.5625, max: 3 });
    // Twice as high as the box at fit-width: out to half of it.
    expect(zoomRange({ box: { w: 720, h: 450 }, content: { w: 1280, h: 1600 } })).toEqual({ min: 0.28125, max: 3 });
    expect(EMBED_ZOOM_MAX).toBe(3);
  });

  it('以指针为中心：指针下的那一点缩放后还在指针下', () => {
    const point = { x: 300, y: 200 };
    const before = fit(g);
    const after = zoomAt(before, point, 2, g);
    expect(after.s).toBe(1.125);
    expect(pageAt(after, point).x).toBeCloseTo(pageAt(before, point).x, 6);
    expect(pageAt(after, point).y).toBeCloseTo(pageAt(before, point).y, 6);
    expect(after).toEqual({ s: 1.125, x: -300, y: -200 });
  });

  it('手机宽度下同样（带触摸屏的窄窗口）', () => {
    const phone: EmbedGeometry = { box: { w: 358, h: 422 }, content: LONG };
    const point = { x: 179, y: 300 };
    const before = pan(undefined, 0, -200, phone);
    const after = zoomAt(before, point, 1.5, phone);
    expect(after.s).toBeCloseTo((358 / 1280) * 1.5, 10);
    expect(pageAt(after, point).x).toBeCloseTo(pageAt(before, point).x, 6);
    expect(pageAt(after, point).y).toBeCloseTo(pageAt(before, point).y, 6);
  });

  it('没动过（undefined）就从适应宽度算起', () => {
    expect(zoomAt(undefined, { x: 300, y: 200 }, 2, g)).toEqual(zoomAt(fit(g), { x: 300, y: 200 }, 2, g));
  });

  it('夹在范围以内：到了头再缩放，画面不动', () => {
    const most = zoomAt(undefined, { x: 360, y: 225 }, 1000, g);
    expect(most.s).toBe(3);
    expect(zoomAt(most, { x: 100, y: 100 }, 2, g)).toEqual(most);
    const least = zoomAt(undefined, { x: 360, y: 225 }, 0.001, g);
    expect(least.s).toBe(0.5625 / 4);
    expect(zoomAt(least, { x: 100, y: 100 }, 0.5, g)).toEqual(least);
  });

  it('缩到比框窄：水平居中，贴着顶', () => {
    const least = zoomAt(undefined, { x: 360, y: 225 }, 0.001, g);
    // 1280 × 0.140625 = 180 wide in 720; 547 high, more than the box: from the top.
    expect(least).toEqual({ s: 0.140625, x: 270, y: 0 });
  });

  it('靠边缩小不露出内容以外', () => {
    const bottom = pan(undefined, 0, -100000, g);
    const out = zoomAt(bottom, { x: 360, y: 440 }, 0.5, g);
    expect(out.s).toBe(0.28125);
    expect(out.y).toBeCloseTo(450 - 3891 * 0.28125, 6);
    expect(out.x).toBe(180);
  });

  it('+ 放大 1.25 倍、− 缩小到 0.8 倍，以框的中心为准', () => {
    expect(EMBED_ZOOM_STEP).toBe(1.25);
    const zoomedIn = zoomStep(undefined, 'in', g);
    expect(zoomedIn.s).toBeCloseTo(0.5625 * 1.25, 10);
    expect(zoomedIn).toEqual(zoomAt(undefined, { x: 360, y: 225 }, 1.25, g));
    const back = zoomStep(zoomedIn, 'out', g);
    expect(back.s).toBeCloseTo(0.5625, 10);
    expect(zoomStep(undefined, 'out', g).s).toBeCloseTo(0.45, 10);
  });
});

describe('平移', () => {
  const g: EmbedGeometry = { box: { w: 720, h: 450 }, content: LONG };

  it('适应宽度时只能上下：拖得到底，过了头停在底', () => {
    expect(pan(undefined, 0, -300, g)).toEqual({ s: 0.5625, x: 0, y: -300 });
    expect(pan(undefined, -200, -300, g)).toEqual({ s: 0.5625, x: 0, y: -300 });
    const bottom = pan(undefined, 0, -100000, g);
    expect(bottom.y).toBeCloseTo(450 - 3891 * 0.5625, 6);
    // The page's last row is at the box's last row.
    expect(pageAt(bottom, { x: 0, y: 450 }).y).toBeCloseTo(3891, 6);
    expect(pan(undefined, 0, 500, g)).toEqual(fit(g));
  });

  it('放大以后四个方向都能拖，都不拖出内容以外', () => {
    const zoomed = zoomAt(undefined, { x: 0, y: 0 }, 2, g);
    expect(pan(zoomed, -150, -120, g)).toEqual({ s: 1.125, x: -150, y: -120 });
    expect(pan(zoomed, 100, 100, g)).toEqual({ s: 1.125, x: 0, y: 0 });
    const corner = pan(zoomed, -100000, -100000, g);
    expect(corner.x).toBeCloseTo(720 - 1280 * 1.125, 6);
    expect(corner.y).toBeCloseTo(450 - 3891 * 1.125, 6);
  });

  it('手机宽度下同样：适应宽度时拖到底', () => {
    const phone: EmbedGeometry = { box: { w: 358, h: 422 }, content: LONG };
    const bottom = pan(undefined, 0, -100000, phone);
    expect(bottom.x).toBe(0);
    expect(bottom.y).toBeCloseTo(422 - (3891 * 358) / 1280, 6);
  });

  it('内容比框矮（矮页面）：不动', () => {
    const short: EmbedGeometry = { box: { w: 720, h: boxHeight(SHORT, 720, 450) }, content: SHORT };
    expect(pan(undefined, -50, -50, short)).toEqual(fit(short));
    expect(fit(short)).toEqual({ s: 0.5625, x: 0, y: 0 });
  });
});

describe('框或内容变了', () => {
  it('动过的画面夹回新的范围以内', () => {
    const g: EmbedGeometry = { box: { w: 720, h: 450 }, content: LONG };
    const bottom = pan(undefined, 0, -100000, g);
    // The window got narrower: the same scale shows less across, nothing is left outside.
    const narrower: EmbedGeometry = { box: { w: 500, h: 450 }, content: LONG };
    expect(clampView(bottom, narrower)).toEqual({ s: 0.5625, x: 0, y: bottom.y });
    // The page turned out shorter: the view comes back up to its end.
    const shorter: EmbedGeometry = { box: { w: 720, h: 450 }, content: { w: 1280, h: 1600 } };
    expect(clampView(bottom, shorter)).toEqual({ s: 0.5625, x: 0, y: -450 });
    // A scale below the new range's least comes up to it.
    const least = zoomAt(undefined, { x: 0, y: 0 }, 0.001, g);
    expect(clampView(least, { box: { w: 720, h: 450 }, content: SCREEN }).s).toBe(0.5625);
  });

  it('没动过的（undefined）就是新的适应宽度', () => {
    const g: EmbedGeometry = { box: { w: 500, h: 450 }, content: LONG };
    expect(clampView(undefined, g)).toEqual(fit(g));
  });
});

describe('滚轮', () => {
  const g: EmbedGeometry = { box: { w: 720, h: 450 }, content: LONG };
  const point = { x: 300, y: 200 };

  it('上下滚：以指针为中心缩放，往上放大、往下缩小', () => {
    const zoomedIn = wheelView(undefined, { deltaX: 0, deltaY: -100, deltaMode: 0, ctrlKey: false }, point, g);
    expect(zoomedIn.s).toBeCloseTo(0.5625 * Math.exp(0.15), 10);
    expect(pageAt(zoomedIn, point).x).toBeCloseTo(pageAt(fit(g), point).x, 6);
    const zoomedOut = wheelView(zoomedIn, { deltaX: 0, deltaY: 100, deltaMode: 0, ctrlKey: false }, point, g);
    expect(zoomedOut.s).toBeCloseTo(0.5625, 10);
  });

  it('触控板捏合（带 ctrlKey，数值小）：同样缩放，更灵敏', () => {
    const view = wheelView(undefined, { deltaX: 0, deltaY: -10, deltaMode: 0, ctrlKey: true }, point, g);
    expect(view.s).toBeCloseTo(0.5625 * Math.exp(0.1), 10);
  });

  it('按行报的滚轮（Firefox）：一行当 16px', () => {
    const lines = wheelView(undefined, { deltaX: 0, deltaY: -3, deltaMode: 1, ctrlKey: false }, point, g);
    const pixels = wheelView(undefined, { deltaX: 0, deltaY: -48, deltaMode: 0, ctrlKey: false }, point, g);
    expect(lines).toEqual(pixels);
  });

  it('左右滑：水平平移，不缩放', () => {
    const zoomed = pan(zoomAt(undefined, { x: 0, y: 0 }, 2, g), -300, -100, g);
    expect(wheelView(zoomed, { deltaX: 40, deltaY: 0, deltaMode: 0, ctrlKey: false }, point, g)).toEqual({ ...zoomed, x: -340 });
    expect(wheelView(zoomed, { deltaX: -40, deltaY: 0, deltaMode: 0, ctrlKey: false }, point, g)).toEqual({ ...zoomed, x: -260 });
  });
});
