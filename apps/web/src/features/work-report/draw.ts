import type { MCommit, Model } from './model.ts';
import { awayLine, clock, whenText } from './say.ts';
import { dayShort, dur, escapeXml as esc, HEAD, hours } from './text.ts';

// Two drawings, both SVG text: the chart that is posted (wide 1600 × 900, tall 1080 × 1440) and the replay's
// strip. The bricks and the commit cells are drawn by the same functions in both. The chart's words and
// numbers come from the model, so the two layouts always say the same thing.

export const C = {
  ink: '#1d1d1d',
  soft: '#5f5f5f',
  blue: '#2a6bd1',
  green: '#1c8547',
  human: '#c2368a',
  up: '#e9f0fc',
  down: '#f4f4f2',
};
export const FONT =
  "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', 'Microsoft YaHei', sans-serif";

let ruler: CanvasRenderingContext2D | null = null;
/** The width of a text in the chart's font, measured in a canvas. */
export function wide(s: string, size: number, weight = 400) {
  ruler ??= document.createElement('canvas').getContext('2d');
  if (!ruler) return s.length * size * 0.6;
  ruler.font = `${weight} ${size}px ${FONT}`;
  return ruler.measureText(s).width;
}

/**
 * The wordmark of the landing page and the web: VIBENCH on a dark plate, the plate as tall as the capitals
 * of the title (0.72 of its size), its proportions the landing page's (plate 25 high: text 13, padding 10
 * and 7, radius 2).
 */
export function wordmark(size: number) {
  const h = size * 0.72,
    fs = (h * 13) / 25,
    ls = fs * 0.16;
  ruler ??= document.createElement('canvas').getContext('2d');
  let width = fs * 4.6,
    cap = fs * 0.72;
  if (ruler) {
    ruler.font = `800 ${fs}px ${FONT}`;
    const m = ruler.measureText('VIBENCH');
    width = m.width;
    cap = m.actualBoundingBoxAscent || cap;
  }
  const w = (h * 10) / 25 + width + ls * 7 + (h * 7) / 25;
  const draw = (x: number, base: number) =>
    `<g><rect x="${x.toFixed(1)}" y="${(base - h).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${((h * 2) / 25).toFixed(1)}" fill="#111d20"/>` +
    `<text x="${(x + (h * 10) / 25).toFixed(1)}" y="${(base - (h - cap) / 2).toFixed(1)}" font-size="${fs.toFixed(1)}" font-weight="800" letter-spacing="${ls.toFixed(2)}" fill="#f3f6f4" font-family="${esc(FONT)}">VIBENCH</text></g>`;
  return { w, h, draw };
}

/** The page head's wordmark, drawn at 100px and scaled by CSS in em. */
export function wordmarkSvg() {
  const k = wordmark(100);
  return {
    viewBox: `0 0 ${k.w.toFixed(1)} ${k.h.toFixed(1)}`,
    height: `${(k.h / 100).toFixed(3)}em`,
    inner: k.draw(0, k.h),
  };
}

/**
 * Stacked from the base line up. A start never moves: very short spans get a minimum width, and two spans
 * that touch in a lane lose the end of the first to show a gap.
 */
export function bricks(
  M: Model,
  { x, base, h, min = 2, gap = 2 }: { x: (at: number) => number; base: number; h: number; min?: number; gap?: number },
) {
  const step = h / Math.max(M.lanes.count, 4),
    r = Math.min(3, step / 4),
    last: { a: number; b: number; lane: number }[] = [],
    out: { a: number; b: number; lane: number }[] = [];
  for (const s of M.lanes.lanes) {
    const a = x(s.a),
      b = Math.max(x(s.b), a + min),
      prev = last[s.lane];
    if (prev && a - prev.b < gap) prev.b = Math.max(prev.a + min, a - gap);
    out.push((last[s.lane] = { a, b, lane: s.lane }));
  }
  return out
    .map(
      (o) =>
        `<rect x="${o.a.toFixed(1)}" y="${(base - step * (o.lane + 1) + gap / 2).toFixed(1)}" width="${(o.b - o.a).toFixed(1)}" height="${Math.max(1, step - gap).toFixed(1)}" rx="${Math.min(r, (o.b - o.a) / 2).toFixed(1)}"/>`,
    )
    .join('');
}

/**
 * Commits hang under the line, a cell each, in the column of their time: code first, then documents, then
 * the hollow ones not known whose. Crowded columns make every cell shorter, never taller than `h`.
 */
export function drips(
  list: readonly MCommit[],
  {
    x,
    x0,
    y,
    h,
    col,
    cell,
    gap = 1.5,
  }: { x: (at: number) => number; x0: number; y: number; h: number; col: number; cell: number; gap?: number },
) {
  const cols = new Map<number, MCommit[]>();
  for (const c of list) {
    const i = Math.floor((x(c.at) - x0) / col);
    cols.set(i, [...(cols.get(i) ?? []), c]);
  }
  const most = Math.max(1, ...[...cols.values()].map((v) => v.length)),
    u = Math.min(cell, h / most),
    g = u > 4 ? gap : u > 2.5 ? 0.7 : 0;
  const order = { c: 0, d: 1, q: 2 };
  return [...cols]
    .map(([i, v]) =>
      v
        .sort((a, b) => order[a.kind] - order[b.kind])
        .map((c, n) => {
          const o = c.kind === 'q' ? Math.min(0.75, u / 5) : 0;
          return `<rect class="g ${c.kind}" x="${(x0 + i * col + gap / 2 + o).toFixed(1)}" y="${(y + n * u + o).toFixed(1)}" width="${(col - gap - o * 2).toFixed(1)}" height="${(u - g - o * 2).toFixed(1)}" rx="${Math.min(2, u / 4).toFixed(1)}"/>`;
        })
        .join(''),
    )
    .join('');
}

/** The time ticks: clock times within a day, the date at midnight. `room` is the least space between two. */
export function ticks(M: Model, x: (at: number) => number, width: number, room: number) {
  const span = (M.end - M.begin) / 60_000;
  const every = [60, 120, 180, 240, 360, 720, 1440].find((e) => (width / span) * e >= room) ?? 1440;
  const out: { at: number; x: number; day: boolean; text: string }[] = [];
  const first = Math.ceil(M.local(M.begin) / 60_000 / every) * every;
  for (let m = first; m * 60_000 - M.off <= M.end; m += every) {
    const at = m * 60_000 - M.off;
    const day = m % 1440 === 0;
    out.push({ at, x: x(at), day, text: day ? dayShort(m * 60_000) : clock(M, at) });
  }
  return out;
}

const T = (x: number, y: number, s: string, size: number, o: { w?: number; c?: string; a?: string } = {}) =>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="${o.w ?? 400}" fill="${o.c ?? C.ink}"${o.a ? ` text-anchor="${o.a}"` : ''}>${esc(s)}</text>`;

export interface Card {
  w: number;
  h: number;
  /** What the chart says, for a screen reader and the alt text. */
  say: string;
  /** The left and right ends of the time axis, in the chart's units. */
  from: number;
  to: number;
  /** The band of the time line, which the cover lets the user point into. */
  y0: number;
  y1: number;
  /** The whole chart, standalone. */
  svg: string;
  /** Without the time band, which the cover lays over it. */
  still: string;
  /** Only the time band. */
  line: string;
}

/** The chart: the agents above the time axis, the people below it. */
export function card(M: Model, tall: boolean): Card {
  const W = M.W,
    S = M.stats,
    w = tall ? 1080 : 1600,
    h = tall ? 1440 : 900,
    p = tall ? 64 : 80;
  const x = (at: number) => p + ((at - M.begin) / (M.end - M.begin)) * (w - p * 2);
  const when = whenText(M, { year: true });
  const away = M.moments.find((m) => m.kind === 'away'),
    peak = M.moments.find((m) => m.kind === 'peak');
  const g = tall
    ? {
        mark: 86.6,
        title: 141,
        name: 189,
        when: 229,
        hero: 429,
        l1: 499,
        l2: 555,
        l3: 611,
        top: 751,
        base: 861,
        zone: 919,
        axis: 955,
        tick: 967,
        tickH: 40,
        me: 1234,
        m1: 1302,
        m2: 1356,
        size: 152,
        line: 42,
      }
    : {
        mark: 70.6,
        title: 125,
        name: 70,
        when: 102,
        hero: 313,
        l1: 261,
        l2: 317,
        l3: 0,
        top: 409,
        base: 519,
        zone: 565,
        axis: 595,
        tick: 609,
        tickH: 30,
        me: 851,
        m1: 799,
        m2: 855,
        size: 140,
        line: 42,
      };
  const mine = M.mine.length;
  // The tall one leaves the same room under the last line on the right, however many lines there are.
  if (tall) g.top = M.unknown && mine ? 751 : mine ? 718 : 662;
  // No commits: no band for them, the bricks stand on the divide.
  if (!M.commits.length) g.base = g.zone;
  const num = hours(S.workMinutes),
    touches = S.interventions;
  const span = (n: string, unit: string) => wide(n, g.size, 700) + 10 + wide(unit, g.size * 0.36, 600);
  const edge = p - 6 + Math.max(span(num, '小时'), span(String(touches), '次'));
  const hero = (y: number, n: string, unit: string) => {
    const x0 = tall ? p - 6 : edge - span(n, unit);
    return T(x0, y, n, g.size, { w: 700 }) + T(x0 + wide(n, g.size, 700) + 10, y, unit, g.size * 0.36, { w: 600 });
  };
  const A = hero(g.hero, num, '小时'),
    B = hero(g.me, String(touches), '次');
  const col = tall ? p : edge + 52,
    tx = col + 38;
  const name = `「${M.title}」`,
    mark = wordmark(48);
  const tk = ticks(M, x, w - p * 2, tall ? 170 : 150);
  const lanes = Math.max(M.lanes.count, 4);
  let peakPart = '';
  if (peak) {
    const text = `${peak.working} 个同时在工作`,
      pw = wide(text, 28, 600);
    const px = Math.min(Math.max(x(peak.at), p + pw / 2), w - p - pw / 2);
    const py = g.base - ((g.base - g.top) / lanes) * M.lanes.count;
    peakPart = T(px, py - 16, text, 28, { w: 600, a: 'middle' });
  }
  const ay = g.tick + g.tickH + 12;
  let awayPart = '',
    awayText = '';
  if (away) {
    awayText = awayLine(M, away);
    const aw = wide(awayText, 28, 600),
      mid = (x(away.at) + x(away.to)) / 2,
      ax = Math.min(Math.max(mid, p + aw / 2), w - p - aw / 2);
    awayPart =
      `<path d="M${x(away.at) + 3} ${ay - 8}v8H${x(away.to) - 3}v-8M${mid} ${ay}v12" fill="none" stroke="${C.ink}" stroke-width="2.5"/>` +
      T(ax, ay + 42, awayText, 28, { w: 600, a: 'middle' });
  }
  const idle = M.gaps
    .filter((q) => q.long)
    .map((q) => {
      const l1 = `停了 ${dur(q.b - q.a)}`,
        l2 = q.waiting ? `${q.waiting} 个问题在等${W.me}` : '',
        room = x(q.b) - x(q.a);
      if (room < wide(l1, 25) + 10) return '';
      const c = (x(q.a) + x(q.b)) / 2;
      return (
        T(c, g.base - 64, l1, 25, { c: C.soft, a: 'middle' }) +
        (l2 ? T(c, g.base - 30, l2, 25, { c: C.soft, a: 'middle' }) : '')
      );
    })
    .join('');
  const note = '工作时间从派活算到交回，含中间的等待',
    note2 = M.unknown && mine ? `空心的 ${M.unknown} 次认不出是谁交的，没有算进去` : '';
  // The commits' words are their own legend: a green cell before them.
  const long = `${mine} 次提交，${M.codeCount} 次改了代码`,
    l2 = `${S.tasks} 个${M.pub ? '任务' : ' Task '}做完 ${S.tasksDone} 个`;
  // Too long for the wide one's line: smaller first, down to 36, then only the number of commits.
  const room = w - p - tx - 82,
    need = (t: string) => (mine ? wide(l2 + t, g.line) : 0);
  const small = tall ? g.line : Math.min(g.line, Math.max(36, Math.floor((g.line * room) / Math.max(1, need(long)))));
  const made = tall || (need(long) * small) / g.line <= room ? long : `${mine} 次提交`;
  const key = (kx: number, ky: number, text: string) =>
    `<rect x="${kx}" y="${ky - 29}" width="26" height="26" rx="5" fill="${C.green}"/>` +
    T(kx + 38, ky, text, small, { c: C.soft });
  const keyX = tall ? col : tx + wide(l2, small) + 44;
  const parts = {
    back: `<rect width="${w}" height="${g.zone}" fill="${C.up}"/><rect y="${g.zone}" width="${w}" height="${h - g.zone}" fill="${C.down}"/>`,
    head:
      mark.draw(p, g.mark) +
      T(p, g.title, HEAD, 48, { w: 600 }) +
      (tall
        ? T(p - 15, g.name, name, 32, { w: 500 }) + T(p, g.when, when, 28, { c: C.soft })
        : T(w - p + 14, g.name, name, 30, { w: 500, a: 'end' }) + T(w - p, g.when, when, 24, { c: C.soft, a: 'end' })),
    agents:
      A +
      `<rect x="${col}" y="${g.l1 - 29}" width="26" height="26" rx="5" fill="${C.blue}"/>` +
      T(tx, g.l1, `${S.workers} 个 ${W.workers} 加起来的工作时间`, g.line, { w: 600 }) +
      T(tx, g.l2, l2, small, { c: C.soft }) +
      (mine ? key(keyX, tall ? g.l3 : g.l2, made) : '') +
      (note2
        ? tall
          ? T(col + 38, g.l3 + 36, note2, 24, { c: C.soft })
          : T(Math.min(keyX + 38, w - p - wide(note2, 22)), g.l2 + 32, note2, 22, { c: C.soft })
        : ''),
    strip:
      `<g fill="${C.blue}">${bricks(M, { x, base: g.base - 3, h: g.base - g.top, min: 3, gap: 3 })}</g>` +
      `<g class="made">${drips(M.commits, { x, x0: p, y: g.base + 7, h: g.zone - g.base - 12, col: 11, cell: 11, gap: 2 })}</g>` +
      idle +
      peakPart +
      `<path d="M${p} ${g.base}H${w - p}" stroke="${C.ink}" stroke-width="3"/>` +
      tk
        .map(
          (t) =>
            `<path d="M${t.x} ${g.zone}v8" stroke="${C.ink}" stroke-width="2"/>${T(t.x, g.axis + 2, t.text, 26, { c: t.day ? C.ink : C.soft, w: t.day ? 600 : 400, a: 'middle' })}`,
        )
        .join('') +
      `<g fill="${C.human}">${M.you.map((y) => `<rect x="${(x(y.at) - 2).toFixed(1)}" y="${g.tick}" width="4" height="${g.tickH}" rx="2"/>`).join('')}</g>` +
      awayPart,
    me:
      B +
      `<rect x="${col + 10}" y="${g.m1 - 32}" width="6" height="32" rx="3" fill="${C.human}"/>` +
      T(tx, g.m1, `${W.me}介入的次数`, g.line, { w: 600 }) +
      T(tx, g.m2, `发了 ${S.messages} 次消息，分 ${S.answerSubmissions} 次答了 ${S.questionsAnswered} 个问题`, small, {
        c: C.soft,
      }),
    brand: tall
      ? T(p, h - 32, 'vibench.dev', 28, { w: 600 }) + T(w - p, h - 32, note, 24, { c: C.soft, a: 'end' })
      : T(w - p, g.m1, 'vibench.dev', 30, { w: 600, a: 'end' }) +
        T(w - p, g.when + 26, note, 20, { c: C.soft, a: 'end' }),
  };
  const say = `Vibench ${HEAD}：${name}，${when}。${S.workers} 个 ${W.workers} 一共工作 ${num} 小时，最多 ${S.peakWorking} 个同时在工作，${l2}${mine ? `，留下 ${made}` : ''}。${W.me}介入 ${touches} 次：发了 ${S.messages} 次消息，分 ${S.answerSubmissions} 次答了 ${S.questionsAnswered} 个问题。${awayText ? `${awayText}。` : ''}`;
  const top = peak ? g.base - ((g.base - g.top) / lanes) * M.lanes.count - 50 : g.top - 10;
  const y0 = Math.min(top, g.top - 10),
    y1 = away ? ay + 54 : g.tick + g.tickH + 8;
  const open = `<svg xmlns="http://www.w3.org/2000/svg" font-family="${esc(FONT)}"`;
  const css = `<style>.made .c,.made .d{fill:${C.green}}.made .q{fill:none;stroke:${C.green};stroke-width:1.5}</style>`;
  const still = css + parts.back + parts.head + parts.agents + parts.me + parts.brand;
  return {
    w,
    h,
    say,
    y0,
    y1,
    from: p,
    to: w - p,
    svg: `${open} viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(say)}">${still}${parts.strip}</svg>`,
    still: `${open} viewBox="0 0 ${w} ${h}" aria-hidden="true">${still}</svg>`,
    line: `${open} viewBox="0 ${y0} ${w} ${y1 - y0}" aria-hidden="true">${css}${parts.strip}</svg>`,
  };
}

export interface Strip {
  x: (at: number) => number;
  k: number;
  p: number;
  width: number;
  total: number;
  zone: number;
  /** Drawn twice: grey for what has not happened yet, coloured and cut at the play head. */
  body: string;
  /** The line, the ticks, the long gaps and the key moments' flags, over both. */
  over: string;
}

/** The replay's strip: the same bricks, cells and marks as the chart, in a band of the page's width. */
export function strip(M: Model, width: number, small: boolean): Strip {
  const W = M.W,
    p = 10,
    h = small ? 56 : 70,
    top = 26,
    base = top + h,
    zh = M.commits.length ? (small ? 20 : 26) : 0,
    zone = base + zh,
    axis = zone + 16,
    hy = zone + 23,
    hh = small ? 12 : 14,
    total = hy + hh + 9;
  const k = (width - p * 2) / (M.end - M.begin),
    x = (at: number) => p + (at - M.begin) * k;
  const perMinute = k * 60_000;
  const marks = M.you
    .map(
      (y) =>
        `<rect class="m" x="${(x(y.at) - 1).toFixed(1)}" y="${hy}" width="${perMinute < 1 ? 1.5 : 2}" height="${hh}"/>`,
    )
    .join('');
  const waits = M.waits
    .map(
      ({ a, b }) =>
        `<rect class="w" x="${x(a).toFixed(1)}" y="${hy + hh + 2}" width="${Math.max(2, x(b) - x(a)).toFixed(1)}" height="4" rx="1"/>`,
    )
    .join('');
  const body = `<g class="b">${bricks(M, { x, base: base - 1, h, min: 2, gap: perMinute < 1 ? 1 : 1.5 })}</g>${drips(M.commits, { x, x0: p, y: base + 3, h: zh - 5, col: 6, cell: 6, gap: 1 })}${marks}${waits}`;
  const gaps = M.gaps
    .filter((g) => g.long)
    .map((g) => {
      const mid = (x(g.a) + x(g.b)) / 2,
        room = x(g.b) - x(g.a) - 8,
        l1 = `停了 ${dur(g.b - g.a)}`,
        l2 = g.waiting ? `${g.waiting} 个问题在等${W.me}` : '';
      if (room < wide(l1, 12)) return '';
      const fits = l2 && room >= wide(l2, 12);
      return `<text class="gap" x="${mid}" y="${base - (fits ? 26 : 10)}" text-anchor="middle">${l1}</text>${fits ? `<text class="gap" x="${mid}" y="${base - 10}" text-anchor="middle">${l2}</text>` : ''}`;
    })
    .join('');
  let edge = -20;
  const flags = M.moments
    .map((m, i) => {
      const fx = Math.min(width - 10, Math.max(10, x(m.at), edge + 21));
      edge = fx;
      return `<g class="flag" data-moment="${i}"><path d="M${x(m.at).toFixed(1)} ${top - 5}V${base}"/><circle cx="${fx.toFixed(1)}" cy="11" r="9"/><text x="${fx.toFixed(1)}" y="15" text-anchor="middle">${i + 1}</text></g>`;
    })
    .join('');
  const axes = ticks(M, x, width, small ? 60 : 70)
    .filter((t) => t.x > 14 && t.x < width - 14)
    .map(
      (t) =>
        `<path d="M${t.x} ${zone}v4"/><text class="tick${t.day ? ' day' : ''}" x="${t.x}" y="${axis}" text-anchor="middle">${t.text}</text>`,
    )
    .join('');
  return {
    x,
    k,
    p,
    width,
    total,
    zone,
    body,
    over: `${gaps}<path class="base" d="M${p} ${base}H${width - p}"/>${axes}${flags}`,
  };
}
