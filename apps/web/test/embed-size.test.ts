import type { PageSize } from '@vibench/connection/artifact-page';
import { describe, expect, it } from 'vitest';
import {
  converge,
  EMBED_FEEDBACK_MS,
  EMBED_MAX,
  EMBED_RESIZE_LIMIT,
  EMBED_SIZES_KEPT,
  EMBED_START,
  type EmbedSizing,
  forgetEmbedSizes,
  framedPageSize,
  rememberedFirstScreen,
  rememberedSize,
  rememberSize,
  startSizing,
} from '../src/lib/embed-size.ts';

// The size of an embedded preview's frame (kb/plans/2026-11-14-plan-artifact-links/inline-preview.md):
// the page reports its size, the frame grows to it and never shrinks. The rule is the prototype's
// (research/embed-prototype.md「converge」); the sequences below are the reports its test pages sent
// in Chromium and WebKit (tmp/2026-11-14-plan-artifact-preview/proto/results/measure-*-3.json), with
// the times they came at. The clock is the test's: `converge` is given the time. Since the measuring
// script also reports when the frame changes size, every resize is answered by one report from the
// new viewport; the sequences of 「改框之后」 and 「跟着视口走的页面」 are the ones two pages sent with
// it in Chromium and WebKit (tmp/2026-11-15-plan-artifact-links/pal-p2-fix-script.md「给前端」). A
// report here is measured in the frame's present viewport unless it says another `vw`, `vh`.

type Report = { at: number; h: number; w?: number; vw?: number; vh?: number };

/** The sizing after each report, and which reports resized the frame. */
function play(reports: Report[], start: EmbedSizing = startSizing()) {
  const resized: boolean[] = [];
  let sizing = start;
  for (const { at, h, w = 1280, vw = sizing.frame.w, vh = sizing.frame.h } of reports) {
    const next = converge(sizing, { w, h, vw, vh }, at);
    resized.push(next.frame !== sizing.frame);
    sizing = next;
  }
  return { sizing, resized };
}

describe('开始', () => {
  it('框从 1280×800 开始，页面多大还不知道', () => {
    expect(EMBED_START).toEqual({ w: 1280, h: 800 });
    expect(startSizing()).toMatchObject({ frame: { w: 1280, h: 800 }, content: undefined, resizes: 0, firstScreen: false });
  });

  it('常量：上限 2560×16000，最多改 12 次，500ms', () => {
    expect(EMBED_MAX).toEqual({ w: 2560, h: 16000 });
    expect(EMBED_RESIZE_LIMIT).toBe(12);
    expect(EMBED_FEEDBACK_MS).toBe(500);
  });
});

describe('converge：原型的报告序列', () => {
  it('普通长页面：改一次到 1280×3000；改完再报同样的尺寸，不跟', () => {
    const { sizing, resized } = play([
      { at: 15, h: 3000, vh: 800 },
      { at: 16, h: 3000, vh: 3000 },
    ]);
    expect(sizing).toMatchObject({ frame: { w: 1280, h: 3000 }, content: { w: 1280, h: 3000 }, resizes: 1 });
    expect(resized).toEqual([true, false]);
  });

  it('min-height:100vh、height:100vh 的应用布局：报的就是视口，框不动', () => {
    const { sizing, resized } = play([{ at: 7, h: 800 }]);
    expect(sizing).toMatchObject({ frame: { w: 1280, h: 800 }, content: { w: 1280, h: 800 }, resizes: 0 });
    expect(resized).toEqual([false]);
  });

  it('height:110vh：改到 880 后在新视口下又报 968，退回 800 再量又是 880，页面跟着视口走：停在 1280×800，只显示首屏', () => {
    const { sizing, resized } = play([
      { at: 6, h: 880, vh: 800 },
      { at: 15, h: 968, vh: 880 },
      { at: 24, h: 880, vh: 800 },
    ]);
    expect(sizing).toMatchObject({ frame: { w: 1280, h: 800 }, content: { w: 1280, h: 800 }, firstScreen: true, resizes: 2 });
    expect(resized).toEqual([true, true, false]);
  });

  it('加载后延迟长高（1.2 秒后）：跟', () => {
    const { sizing, resized } = play([
      { at: 6, h: 800, vh: 800 },
      { at: 1206, h: 2520, vh: 800 },
    ]);
    expect(sizing).toMatchObject({ frame: { w: 1280, h: 2520 }, resizes: 1 });
    expect(resized).toEqual([false, true]);
  });

  it('改了框之后过 1.5 秒又长高：再跟一次，一共改 2 次', () => {
    const { sizing, resized } = play([
      { at: 7, h: 1200, vh: 800 },
      { at: 15, h: 1200, vh: 1200 },
      { at: 1506, h: 3200, vh: 1200 },
    ]);
    expect(sizing).toMatchObject({ frame: { w: 1280, h: 3200 }, content: { w: 1280, h: 3200 }, resizes: 2 });
    expect(resized).toEqual([true, false, true]);
  });

  it('宽页面：宽和高一起改到 1800×900', () => {
    const { sizing, resized } = play([
      { at: 7, w: 1800, h: 900, vw: 1280, vh: 800 },
      { at: 15, w: 1800, h: 900, vw: 1800, vh: 900 },
    ]);
    expect(sizing).toMatchObject({ frame: { w: 1800, h: 900 }, content: { w: 1800, h: 900 }, resizes: 1 });
    expect(resized).toEqual([true, false]);
  });

  it('#68 的设计稿：一秒多以后才报，一次改到 3891', () => {
    const { sizing } = play([
      { at: 1217, h: 3891, vh: 800 },
      { at: 1398, h: 3891, vh: 3891 },
    ]);
    expect(sizing).toMatchObject({ frame: { w: 1280, h: 3891 }, resizes: 1 });
  });

  it('脚本没跑起来（没有报告）：一直是 1280×800，没有内容尺寸', () => {
    expect(play([]).sizing).toEqual(startSizing());
  });
});

describe('converge：规则的边', () => {
  it('不跟的时候原样交回同一个对象', () => {
    const first = converge(startSizing(), { w: 1280, h: 3000, vw: 1280, vh: 800 }, 10);
    // The report from the new viewport is taken note of once (the page fits); the frame and the content are the same objects.
    const fitted = converge(first, { w: 1280, h: 3000, vw: 1280, vh: 3000 }, 20);
    expect(fitted).toMatchObject({ frame: first.frame, content: first.content, resizes: 1 });
    expect(fitted.frame).toBe(first.frame);
    expect(converge(fitted, { w: 1280, h: 3000, vw: 1280, vh: 3000 }, 30)).toBe(fitted);
    // A report measured before the resize that overflows by much, soon after: not followed.
    const grown = converge(startSizing(), { w: 1280, h: 880, vw: 1280, vh: 800 }, 10);
    expect(converge(grown, { w: 1280, h: 968, vw: 1280, vh: 800 }, 20)).toBe(grown);
  });

  it('不是在框现在的视口下量的报告（改框之前发的）不能断定是什么：改完 500ms 以内溢出一大截的不跟，过了 500ms 照跟', () => {
    const grown = play([{ at: 0, h: 880 }]).sizing;
    expect(converge(grown, { w: 1280, h: 968, vw: 1280, vh: 800 }, 499).frame.h).toBe(880);
    expect(converge(grown, { w: 1280, h: 968, vw: 1280, vh: 800 }, 500).frame.h).toBe(968);
  });

  it('框的视口差 1px 以内算同一个（缩放时取整）', () => {
    const grown = play([{ at: 0, h: 1500 }]).sizing;
    const fitted = converge(grown, { w: 1280, h: 1500, vw: 1279, vh: 1499 }, 10);
    // Fitted in the new viewport: what comes 200ms later is the page's own, and followed.
    expect(converge(fitted, { w: 1280, h: 2600, vw: 1279, vh: 1499 }, 210).frame.h).toBe(2600);
  });

  it('要溢出不小于上一次增量的一半才去问：字体换上后多出的几 px 照跟', () => {
    const grown = play([{ at: 0, h: 3891 }]).sizing;
    expect(converge(grown, { w: 1280, h: 3909, vw: 1280, vh: 3891 }, 30).frame.h).toBe(3909);
    // 80 grown, 40 more: half of it, the frame goes back to ask; 39 is followed.
    const small = play([{ at: 0, h: 880 }]).sizing;
    expect(converge(small, { w: 1280, h: 920, vw: 1280, vh: 880 }, 30).frame).toEqual(EMBED_START);
    expect(converge(small, { w: 1280, h: 919, vw: 1280, vh: 880 }, 30).frame.h).toBe(919);
  });

  it('宽度同样：110vw 改一次，新视口下又宽出一截，退回 1280 再量变窄了：只显示首屏', () => {
    const { sizing, resized } = play([
      { at: 5, w: 1408, h: 800, vw: 1280 },
      { at: 15, w: 1549, h: 800, vw: 1408 },
      { at: 25, w: 1408, h: 800, vw: 1280 },
    ]);
    expect(sizing).toMatchObject({ frame: EMBED_START, content: EMBED_START, firstScreen: true });
    expect(resized).toEqual([true, true, false]);
  });

  it('只增不减：框改高以后页面报得更矮，框不缩，内容按报的算', () => {
    const { sizing, resized } = play([
      { at: 10, h: 5000 },
      { at: 900, h: 3800 },
    ]);
    expect(sizing).toMatchObject({ frame: { w: 1280, h: 5000 }, content: { w: 1280, h: 3800 }, resizes: 1 });
    expect(resized).toEqual([true, false]);
  });

  it('比 800 矮的页面：框不动，内容是报上来的高度；之后长高但没超过框，内容跟着长', () => {
    const { sizing, resized } = play([
      { at: 10, h: 306 },
      { at: 700, h: 500 },
    ]);
    expect(sizing).toMatchObject({ frame: { w: 1280, h: 800 }, content: { w: 1280, h: 500 }, resizes: 0 });
    expect(resized).toEqual([false, false]);
    expect(play([{ at: 10, h: 306 }]).sizing.content).toEqual({ w: 1280, h: 306 });
  });

  it('报上来的数先夹到上限以内：再大也只到 2560×16000', () => {
    const { sizing } = play([{ at: 10, w: 9000, h: 1e9 }]);
    expect(sizing).toMatchObject({ frame: { w: 2560, h: 16000 }, content: { w: 2560, h: 16000 }, resizes: 1 });
    // At the limit nothing more to follow.
    expect(converge(sizing, { w: 9000, h: 2e9, vw: 2560, vh: 16000 }, 5000).frame).toBe(sizing.frame);
  });

  it('带小数的往上取整', () => {
    expect(play([{ at: 10, w: 1280.4, h: 1000.2 }]).sizing.frame).toEqual({ w: 1281, h: 1001 });
  });

  it('最多改 12 次：一直在长的页面第 13 次起不跟', () => {
    // Each second 100 more; after each resize the report from the new viewport, in which the page fits.
    const reports = Array.from({ length: 20 }, (_, index) => [
      { at: (index + 1) * 1000, h: 900 + index * 100 },
      { at: (index + 1) * 1000 + 10, h: 900 + index * 100 },
    ]).flat();
    const { sizing, resized } = play(reports);
    expect(resized.filter(Boolean)).toHaveLength(12);
    expect(sizing).toMatchObject({ frame: { w: 1280, h: 2000 }, content: { w: 1280, h: 2000 }, resizes: 12 });
  });

  it('框还没排版（视口是 0）时的报告不算', () => {
    const start = startSizing();
    expect(converge(start, { w: 0, h: 0, vw: 0, vh: 0 }, 10)).toBe(start);
    expect(converge(start, { w: 1280, h: 3000, vw: 1280, vh: 0 }, 10)).toBe(start);
  });

});

describe('converge：改框之后，页面自己又长高（late-grow.html：1500，load 后 200ms 再加 1100）', () => {
  const full = { frame: { w: 1280, h: 2600 }, content: { w: 1280, h: 2600 }, resizes: 2, firstScreen: false };

  it('Chromium：新视口下先报 1500（没溢出），190ms 后报 2600，是页面自己长的，跟到底', () => {
    const { sizing, resized } = play([
      { at: 40, h: 1500, vh: 800 },
      { at: 48, h: 1500, vh: 1500 },
      { at: 235, h: 2600, vh: 1500 },
      { at: 250, h: 2600, vh: 2600 },
    ]);
    expect(sizing).toMatchObject(full);
    expect(resized).toEqual([true, false, true, false]);
  });

  it('WebKit 冷启动：新视口下的那一条晚到 147ms，页面长高紧跟在它后面，一样跟到底', () => {
    const { sizing, resized } = play([
      { at: 40, h: 1500, vh: 800 },
      { at: 187, h: 1500, vh: 1500 },
      { at: 242, h: 2600, vh: 1500 },
      { at: 271, h: 2600, vh: 2600 },
    ]);
    expect(sizing).toMatchObject(full);
    expect(resized).toEqual([true, false, true, false]);
  });

  it('页面稳定以后框又被改（700ms）：报的是同样的高度，什么都不变', () => {
    const { sizing } = play([
      { at: 40, h: 1500, vh: 800 },
      { at: 48, h: 1500, vh: 1500 },
      { at: 235, h: 2600, vh: 1500 },
      { at: 250, h: 2600, vh: 2600 },
    ]);
    expect(converge(sizing, { w: 1280, h: 2600, vw: 1280, vh: 2600 }, 760)).toBe(sizing);
  });

  it('长高和改框落在同一帧（新视口下第一条就是 2600）：分不出来，退回 800 问一次，页面没有跟着变矮，是它自己长的，跟到底', () => {
    const { sizing, resized } = play([
      { at: 40, h: 1500, vh: 800 },
      { at: 48, h: 2600, vh: 1500 },
      { at: 56, h: 2600, vh: 800 },
      { at: 64, h: 2600, vh: 2600 },
    ]);
    expect(sizing).toMatchObject({ ...full, resizes: 3 });
    expect(resized).toEqual([true, true, true, false]);
  });

  it('改框之前就发出的第二条（还是旧视口）先不跟，等新视口下的那一条', () => {
    const { sizing, resized } = play([
      { at: 40, h: 1000, vh: 800 },
      // Sent before the page saw the frame at 1000.
      { at: 42, h: 1400, vh: 800 },
      { at: 50, h: 1400, vh: 1000 },
      { at: 58, h: 1400, vh: 800 },
      { at: 66, h: 1400, vh: 1400 },
    ]);
    expect(sizing).toMatchObject({ frame: { w: 1280, h: 1400 }, content: { w: 1280, h: 1400 }, firstScreen: false });
    expect(resized).toEqual([true, false, true, true, false]);
  });
});

describe('converge：跟着视口走的页面，退回首屏（landing-100vh.html：首屏 100vh，下面正文 2000）', () => {
  const landing: Report[] = [
    { at: 40, h: 2800, vh: 800 },
    // The frame at 2800: the first screen is 2800 now, the page 4800.
    { at: 52, h: 4800, vh: 2800 },
    // Back at 800 the page is 2800 again: it follows the frame.
    { at: 66, h: 2800, vh: 800 },
  ];

  it('改到 2800 后新视口下报 4800：退回 1280×800 问一次；页面跟着变矮，就停在那里，标记只显示首屏', () => {
    const asked = play(landing.slice(0, 2)).sizing;
    // Asked, not yet answered: back at the start, not yet said to be the first screen only.
    expect(asked).toMatchObject({ frame: EMBED_START, content: EMBED_START, firstScreen: false, resizes: 2 });
    const { sizing, resized } = play(landing);
    expect(sizing).toMatchObject({ frame: EMBED_START, content: EMBED_START, firstScreen: true, resizes: 2 });
    expect(resized).toEqual([true, true, false]);
  });

  it('退回以后不再改框：之后页面报什么都留在 1280×800', () => {
    const { sizing } = play(landing);
    expect(converge(sizing, { w: 1280, h: 2800, vw: 1280, vh: 800 }, 80)).toBe(sizing);
    for (const [at, h] of [
      [900, 3400],
      [5000, 9000],
    ] as const) {
      const later = converge(sizing, { w: 1280, h, vw: 1280, vh: 800 }, at);
      expect(later).toMatchObject({ frame: EMBED_START, content: EMBED_START, firstScreen: true, resizes: 2 });
    }
  });

  it('问的时候还在路上的旧报告（不是 800 的视口下量的）不算回答', () => {
    const asked = play(landing.slice(0, 2)).sizing;
    expect(converge(asked, { w: 1280, h: 4810, vw: 1280, vh: 2800 }, 60)).toBe(asked);
  });

  it('首屏只占一部分的也一样（50vh 的首屏加 2000）：2400 → 新视口下 3200 → 退回', () => {
    const { sizing } = play([
      { at: 40, h: 2400, vh: 800 },
      { at: 52, h: 3200, vh: 2400 },
      { at: 66, h: 2400, vh: 800 },
    ]);
    expect(sizing).toMatchObject({ frame: EMBED_START, content: EMBED_START, firstScreen: true });
  });

  it('只显示首屏时，比 800 矮的内容按报的高度算', () => {
    // A page 110vw wide and 300 high.
    const { sizing } = play([
      { at: 5, w: 1408, h: 300, vw: 1280 },
      { at: 15, w: 1549, h: 300, vw: 1408 },
      { at: 25, w: 1408, h: 300, vw: 1280 },
    ]);
    expect(sizing).toMatchObject({ frame: EMBED_START, content: { w: 1280, h: 300 }, firstScreen: true });
  });
});

describe('记住的尺寸：重新挂上时', () => {
  const remembered = { w: 1280, h: 3891 };

  it('框仍从 1280×800 开始重新量，内容先按记住的算', () => {
    expect(startSizing(remembered)).toMatchObject({ frame: { w: 1280, h: 800 }, content: remembered, resizes: 0 });
  });

  it('量的过程中内容不低于记住的（先报矮的、后报全的：正文不跳）', () => {
    const start = startSizing(remembered);
    const early = converge(start, { w: 1280, h: 800, vw: 1280, vh: 800 }, 10);
    expect(early).toBe(start);
    const { sizing } = play([{ at: 1200, h: 3891, vh: 800 }], early);
    expect(sizing).toMatchObject({ frame: { w: 1280, h: 3891 }, content: remembered, resizes: 1 });
  });

  it('这次量出来更大：内容跟着长', () => {
    const { sizing } = play([{ at: 1200, w: 1800, h: 3909 }], startSizing(remembered));
    expect(sizing).toMatchObject({ frame: { w: 1800, h: 3909 }, content: { w: 1800, h: 3909 } });
  });

  it('记住是只显示首屏的页面：重新挂上直接是首屏，框一次都不改', () => {
    const reports: Report[] = [
      { at: 6, h: 2800, vh: 800 },
      { at: 15, h: 4800, vh: 2800 },
      { at: 24, h: 2800, vh: 800 },
    ];
    const once = play(reports).sizing;
    const start = startSizing(once.content, once.firstScreen);
    expect(start).toMatchObject({ frame: EMBED_START, content: EMBED_START, firstScreen: true, resizes: 0 });
    const again = play(reports.slice(0, 1), start);
    expect(again.resized).toEqual([false]);
    expect(again.sizing).toBe(start);
  });

  it('按文件 id 记和取；没记过是 undefined；再记一次换成新的；只显示首屏一起记', () => {
    expect(rememberedSize('fil_never')).toBeUndefined();
    expect(rememberedFirstScreen('fil_never')).toBe(false);
    rememberSize('fil_landing', EMBED_START, true);
    expect(rememberedSize('fil_landing')).toEqual(EMBED_START);
    expect(rememberedFirstScreen('fil_landing')).toBe(true);
    rememberSize('fil_landing', { w: 1280, h: 2600 });
    expect(rememberedFirstScreen('fil_landing')).toBe(false);
    rememberSize('fil_d_1', { w: 1280, h: 3891 });
    rememberSize('fil_d_2', { w: 1800, h: 900 });
    expect(rememberedSize('fil_d_1')).toEqual({ w: 1280, h: 3891 });
    expect(rememberedSize('fil_d_2')).toEqual({ w: 1800, h: 900 });
    rememberSize('fil_d_1', { w: 1280, h: 3909 });
    expect(rememberedSize('fil_d_1')).toEqual({ w: 1280, h: 3909 });
  });

  it(`只留最近记的 ${EMBED_SIZES_KEPT} 个：最久没记的先忘`, () => {
    rememberSize('fil_old', { w: 1, h: 1 });
    rememberSize('fil_kept', { w: 2, h: 2 });
    for (let index = 0; index < EMBED_SIZES_KEPT - 1; index++) {
      rememberSize(`fil_cap_${index}`, { w: 1280, h: index });
      // Recorded again on the way: it is no longer the oldest.
      if (index === 10) rememberSize('fil_kept', { w: 2, h: 2 });
    }
    expect(rememberedSize('fil_old')).toBeUndefined();
    expect(rememberedSize('fil_kept')).toEqual({ w: 2, h: 2 });
    expect(rememberedSize(`fil_cap_${EMBED_SIZES_KEPT - 2}`)).toEqual({ w: 1280, h: EMBED_SIZES_KEPT - 2 });
  });

  it('全部忘掉（每个故事开始时）：尺寸和只显示首屏都不再记得', () => {
    rememberSize('fil_landing', EMBED_START, true);
    rememberSize('fil_d_1', { w: 1280, h: 3891 });
    forgetEmbedSizes();
    expect(rememberedSize('fil_landing')).toBeUndefined();
    expect(rememberedFirstScreen('fil_landing')).toBe(false);
    expect(rememberedSize('fil_d_1')).toBeUndefined();
  });
});

describe('本机页面的框发来的尺寸', () => {
  const frame = { name: 'the frame' };
  const size: PageSize = { w: 1280, h: 3891, vw: 1280, vh: 800 };
  const data = { vibenchPageSize: size };

  it('只收自己那个框的窗口发来的、来源是 "null"（没有同源的沙箱框）、readPageSize 认得出的', () => {
    expect(framedPageSize({ origin: 'null', source: frame, data }, frame)).toEqual(size);
    expect(framedPageSize({ origin: 'null', source: frame, data: { vibenchPageSize: { ...size, cause: 'x' } } }, frame)).toEqual(size);
  });

  it('别的窗口、别的来源、框还没有窗口、不是尺寸：不收', () => {
    expect(framedPageSize({ origin: 'null', source: { name: 'another frame' }, data }, frame)).toBeUndefined();
    expect(framedPageSize({ origin: 'null', source: null, data }, null)).toBeUndefined();
    expect(framedPageSize({ origin: 'null', source: undefined, data }, undefined)).toBeUndefined();
    expect(framedPageSize({ origin: 'https://vibench-dev.localhost', source: frame, data }, frame)).toBeUndefined();
    expect(framedPageSize({ origin: 'null', source: frame, data: { vibenchPageSize: { ...size, h: -1 } } }, frame)).toBeUndefined();
    expect(framedPageSize({ origin: 'null', source: frame, data: { v: 1, type: 'size', ...size } }, frame)).toBeUndefined();
  });
});
