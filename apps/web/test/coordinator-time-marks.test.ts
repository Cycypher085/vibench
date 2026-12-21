import { describe, expect, it } from 'vitest';
import { fc } from '../../../packages/connection/test/support/property.ts';
import { pieceSpan, timeMarks } from '../src/lib/coordinator-time-marks.ts';
import type { DrawnPiece } from '../src/lib/coordinator-thread.ts';
import { routerCall, routerReply, systemEvent, userSays } from '../src/storybook/coordinator/build.ts';

/** Local wall-clock times: the day a mark falls on is the reader's. */
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();

let seq = 0;
function block(inputs: string[], reply: string | null = null, actions: string[] = []): DrawnPiece {
  const n = ++seq;
  const said = inputs.map((when) => userSays(++seq, when, '做', n));
  return {
    kind: 'block',
    n,
    after: 0,
    processing: reply === null,
    inputs: said,
    rows: said,
    actions: actions.map((when) => ({
      kind: 'tools',
      entries: [routerCall(++seq, when, n, 'list_tasks', {})],
      labels: [''],
    })),
    reply: reply ? routerReply(++seq, reply, n, '好') : null,
    caption: null,
  } as DrawnPiece;
}
const between = (when: string): DrawnPiece => ({
  kind: 'between',
  entry: systemEvent(++seq, when, { event: 'worker_archived', worker: 'w' } as never),
});
const gap = (): DrawnPiece => ({ kind: 'gap', after: ++seq });

const marks = (pieces: DrawnPiece[]) => {
  const map = timeMarks(pieces);
  return pieces.map((piece) => map.get(piece)?.kind ?? '-');
};

describe('一片的起止时间', () => {
  it('块从输入里最早的一条到回复、动作里最晚的一条', () => {
    const piece = block([at(21, 9, 5), at(21, 9, 0)], at(21, 9, 30), [at(21, 9, 10)]);
    expect(pieceSpan(piece)).toEqual({ start: Date.parse(at(21, 9, 0)), end: Date.parse(at(21, 9, 30)) });
  });
  it('块没有读到输入时从它最早的一条算起；缺口没有时间', () => {
    const piece = block([], at(21, 10, 0), [at(21, 9, 50)]);
    expect(pieceSpan(piece)).toEqual({ start: Date.parse(at(21, 9, 50)), end: Date.parse(at(21, 10, 0)) });
    expect(pieceSpan(gap())).toBeNull();
  });
});

describe('时间分隔', () => {
  it('第一片总有日期线；换天是日期线；同一天隔 1 小时以上写时刻，隔得短的没有', () => {
    expect(
      marks([
        block([at(20, 22, 0)], at(20, 22, 5)),
        block([at(20, 22, 40)], at(20, 22, 45)),
        block([at(21, 8, 0)], at(21, 8, 10)),
        block([at(21, 9, 10)], at(21, 9, 20)),
        block([at(21, 10, 19)], at(21, 10, 30)),
      ]),
    ).toEqual(['day', '-', 'day', 'gap', '-']);
  });
  it('块间的系统记录也算；缺口跳过，和它前一片比', () => {
    expect(marks([block([at(21, 8, 0)], at(21, 8, 5)), gap(), between(at(21, 9, 30)), block([at(21, 9, 40)])])).toEqual(
      ['day', '-', 'gap', '-'],
    );
  });
  it('只差 59 分钟不写；正好 60 分钟写', () => {
    expect(marks([block([at(21, 8, 0)]), block([at(21, 8, 59)]), block([at(21, 9, 59)])])).toEqual(['day', '-', 'gap']);
  });
  it('分隔写的是这一片开始的时刻', () => {
    const later = block([at(21, 11, 0)]);
    const map = timeMarks([block([at(21, 8, 0)]), later]);
    expect(map.get(later)).toEqual({ kind: 'gap', at: at(21, 11, 0) });
  });

  it('日期线恰好在换天处，时刻恰好在同一天隔 1 小时以上处，两者不同时出现', () => {
    const piece = fc.oneof(
      fc.record({
        kind: fc.constant('block' as const),
        steps: fc.array(fc.integer({ min: 0, max: 400 }), { minLength: 1, maxLength: 4 }),
      }),
      fc.record({ kind: fc.constant('between' as const), steps: fc.tuple(fc.integer({ min: 0, max: 400 })) }),
      fc.record({ kind: fc.constant('gap' as const), steps: fc.constant([] as number[]) }),
    );
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 14 }), (plan) => {
        let clock = new Date(2026, 11, 18, 6, 0).getTime();
        const times = (steps: number[]) => steps.map((step) => new Date((clock += step * 60_000)).toISOString());
        const pieces = plan.map(({ kind, steps }) =>
          kind === 'gap' ? gap() : kind === 'between' ? between(times(steps)[0]!) : block(times(steps)),
        );
        const map = timeMarks(pieces);
        let last: number | null = null;
        for (const each of pieces) {
          const span = pieceSpan(each);
          const mark = map.get(each);
          if (!span) {
            expect(mark).toBeUndefined();
            continue;
          }
          const newDay = last === null || new Date(last).toDateString() !== new Date(span.start).toDateString();
          const longGap = !newDay && span.start - last! >= 3_600_000;
          expect(mark?.kind ?? null).toBe(newDay ? 'day' : longGap ? 'gap' : null);
          if (mark) expect(Date.parse(mark.at)).toBe(span.start);
          last = span.end;
        }
      }),
    );
  });
});
