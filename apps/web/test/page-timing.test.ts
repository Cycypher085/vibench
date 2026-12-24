import { afterEach, describe, expect, it, vi } from 'vitest';
import { PageTiming, STALL_MS } from '../src/lib/page-timing.ts';
import { recordExport, TrafficRecorder } from '../src/lib/traffic-recorder.ts';
import { playedPage } from './support/page-signs.ts';

/** A recorder on a clock and a page the test plays. */
function recorded({ on = true, hidden = false } = {}) {
  const time = { now: 0 };
  const { page, signs } = playedPage();
  page.hidden = hidden;
  const recorder = new TrafficRecorder({ on, now: () => time.now, signs });
  return { recorder, page, time, at: (ms: number) => (time.now = ms) };
}

const NOT_YET = { paintMs: null, pushMs: null, contentMs: null, hidden: false };

afterEach(() => vi.unstubAllGlobals());

describe('没打开记录', () => {
  it('不装观察器，推送和内容来了也不留数据', () => {
    const { recorder, page, at } = recorded({ on: false });
    at(300);
    recorder.message('{"type":"ready"}');
    recorder.contentDrawn();
    page.frame();
    expect(page.watching).toBe(0);
    expect(recorder.summary()).toMatchObject({ opening: NOT_YET, stalls: { count: 0, longestMs: 0 } });
  });

  it('默认的记录器（浏览器的那一套）不碰浏览器的观察接口', () => {
    const touched = vi.fn();
    vi.stubGlobal('PerformanceObserver', touched);
    vi.stubGlobal('requestAnimationFrame', touched);
    vi.stubGlobal('document', { addEventListener: touched, visibilityState: 'visible' });
    const recorder = new TrafficRecorder();
    recorder.message('{"type":"ready"}');
    recorder.contentDrawn();
    recorder.reset();
    expect(touched).not.toHaveBeenCalled();
  });

  it('关掉之后观察器都拆了，已有的数忘掉', () => {
    const { recorder, page, at } = recorded();
    page.paint(200);
    page.frame();
    at(900);
    page.frame();
    recorder.turn(false);
    expect(page.watching).toBe(0);
    expect(recorder.summary()).toMatchObject({ opening: NOT_YET, stalls: { count: 0, longestMs: 0 } });
  });
});

describe('打开页面的各阶段', () => {
  it('首次绘制、推送就绪、内容显示都从页面开始算；内容要等画出来才算', () => {
    const { recorder, page, at } = recorded();
    page.paint(212);
    at(700);
    recorder.message('{"type":"ready","streamId":"x"}');
    at(1_100);
    recorder.contentDrawn();
    expect(recorder.summary().opening.contentMs).toBeNull();
    at(1_140);
    page.frame();
    expect(recorder.summary().opening).toEqual({ paintMs: 212, pushMs: 700, contentMs: 1_140, hidden: false });
  });

  it('只认第一次：断线重连的就绪、之后去的页面都不改', () => {
    const { recorder, page, at } = recorded();
    at(700);
    recorder.message('{"type":"ready"}');
    recorder.contentDrawn();
    page.frame();
    at(60_000);
    recorder.message('{"type":"ready"}');
    recorder.contentDrawn();
    page.frame();
    expect(recorder.summary().opening).toMatchObject({ pushMs: 700, contentMs: 700 });
  });

  it('「重新开始」只清卡顿，打开的耗时留着', () => {
    const { recorder, page, at } = recorded();
    page.paint(200);
    page.frame();
    at(500);
    page.frame();
    recorder.reset();
    expect(recorder.summary()).toMatchObject({ opening: { paintMs: 200 }, stalls: { count: 0, longestMs: 0 } });
    // The time since the last frame before it is not a stall of the new recording.
    at(900);
    page.frame();
    expect(recorder.summary().stalls.count).toBe(0);
  });

  it('内容出现之前到过后台要说出来；之后再去后台不算', () => {
    const early = recorded();
    early.page.turn(true);
    expect(early.recorder.summary().opening.hidden).toBe(true);
    expect(recorded({ hidden: true }).recorder.summary().opening.hidden).toBe(true);
    const late = recorded();
    late.recorder.contentDrawn();
    late.page.frame();
    late.page.turn(true);
    expect(late.recorder.summary().opening.hidden).toBe(false);
  });
});

describe('卡顿：相邻两帧隔太久', () => {
  it('达到界限才算；记次数和最长一次', () => {
    const { recorder, page, at } = recorded();
    for (const ms of [0, 16, 115, 215, 231, 651]) {
      at(ms);
      page.frame();
    }
    expect(recorder.summary().stalls).toEqual({ overMs: 100, count: 2, longestMs: 420 });
  });

  it('在后台的时间不算，不管回来时先到的是哪一个', () => {
    const { recorder, page, at } = recorded();
    page.frame();
    at(10);
    page.turn(true);
    at(60_000);
    page.turn(false);
    at(60_016);
    page.frame();
    at(60_020);
    page.hidden = true;
    page.frame();
    at(90_000);
    page.turn(false);
    page.frame();
    expect(recorder.summary().stalls.count).toBe(0);
  });

  it('对任何一串帧和进出后台都成立：等于一直在前台时隔够久的相邻两帧', () => {
    let state = 20261222;
    const next = (max: number) => {
      state = (Math.imul(state, 1103515245) + 12345) >>> 0;
      return (state >>> 8) % max;
    };
    for (let run = 0; run < 200; run++) {
      const { page, signs } = playedPage();
      let now = 0;
      const timing = new PageTiming(signs, () => now);
      timing.start();
      const gaps: number[] = [];
      let last: number | undefined;
      for (let step = 0; step < 60; step++) {
        now += next(3) ? next(40) : next(400);
        if (next(5) === 0) {
          page.turn(!page.hidden);
          last = undefined;
        } else if (!page.hidden) {
          page.frame();
          if (last !== undefined && now - last >= STALL_MS) gaps.push(now - last);
          last = now;
        }
      }
      expect(timing.stalls).toEqual({ count: gaps.length, longestMs: Math.max(0, ...gaps) });
      timing.stop();
    }
  });
});

it('复制出来的摘要里没有 ID、名字和正文', async () => {
  const { recorder, page, time, at } = recorded();
  const [id, name, words] = ['crd_01K6A8Q2ZB7M3X9T4V5W6Y7Z8A', 'search-api-worker', '把首页改快一点'];
  page.paint(200);
  recorder.message('{"type":"ready"}');
  recorder.message(JSON.stringify({ type: 'coordinator.updated', summary: { id, title: words } }));
  await (
    await recorder.fetch(async () => new Response(words), `/api/coordinators/${id}/workers/${name}/items?session=2`)
  ).text();
  recorder.contentDrawn();
  page.frame();
  at(450);
  page.frame();
  const json = JSON.stringify(
    recordExport(recorder.summary(), {
      mode: 'hosted',
      build: 'abc',
      page: `/coordinators/${id}?worker=${name}`,
      userAgent: 'Safari',
      exportedAt: new Date(time.now),
    }),
  );
  for (const secret of [id, name, words]) expect(json).not.toContain(secret);
  expect(JSON.parse(json)).toMatchObject({
    opening: { paintMs: 200, pushMs: 0, contentMs: 0, hidden: false },
    stalls: { overMs: 100, count: 1, longestMs: 450 },
  });
});
