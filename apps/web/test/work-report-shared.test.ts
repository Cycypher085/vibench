import { describe, expect, it } from 'vitest';
import type { CoordinatorWorkReport, CoordinatorWorkReportCommits } from '@vibench/http';
import { buildModel, type Model, type MTask } from '../src/features/work-report/model.ts';
import { sharedText } from '../src/features/work-report/say.ts';
import { dur } from '../src/features/work-report/text.ts';
import optimize from '../src/storybook/data/work-report-optimize.json' with { type: 'json' };

// A Task joined halfway through another's work: its card counts none of that stretch (so the total does
// not grow), yet the stretch right under it says how long it lasted. Side by side the two read as a
// mistake unless the card says where the time went.

const ms = (m: number) => Date.UTC(2026, 0, 1, 4, m);
const iso = (m: number) => new Date(ms(m)).toISOString();
const moves = (from: number, to: number) => [
  { at: iso(from), status: 'todo' as const },
  { at: iso(from), status: 'doing' as const },
  { at: iso(to), status: 'done' as const },
];
function joined(titles: [string, string] = ['', '']): CoordinatorWorkReport {
  return {
    title: '',
    createdAt: iso(0),
    endedAt: iso(30),
    asOf: iso(30),
    workers: [
      {
        name: 'w',
        role: 'develop',
        agent: 'claude',
        open: [{ from: iso(0), to: iso(30) }],
        spans: [{ from: iso(0), to: iso(20), tasks: [1] }],
      },
    ],
    tasks: [
      { n: 1, title: titles[0], createdAt: iso(0), assigned: [{ worker: 'w', at: iso(0) }], moves: moves(0, 20) },
      { n: 2, title: titles[1], createdAt: iso(7), assigned: [{ worker: 'w', at: iso(7) }], moves: moves(7, 20) },
    ],
    questions: [],
    artifacts: [],
    you: [],
  };
}
const model = (report: CoordinatorWorkReport, pub = false) =>
  buildModel({ report, commits: { state: 'none' }, pub, timeZone: 'UTC' });
const onCard = (M: Model, n: number) => M.task.get(n)!;
const shown = (t: MTask) => t.segments.reduce((x, s) => x + s.b - s.a, 0);

describe('the card of a joined Task says where its time went', () => {
  it('names the Task the stretch is counted on, with how long it was', () => {
    const M = model(joined());
    const t2 = onCard(M, 2);
    expect(dur(t2.work)).toBe('不到 1 分钟');
    expect(dur(shown(t2))).toBe('13 分钟');
    expect(sharedText(M, t2)).toBe('另有 13 分钟和 T1 在同一段里，算在 T1 上。');
  });

  it('says nothing on a Task whose time is all its own', () => {
    const M = model(joined());
    expect(sharedText(M, onCard(M, 1))).toBe('');
  });

  it('uses the public title in the public version, never a T number', () => {
    const M = model(joined(['整理测试队列', '允许同时跑两个']), true);
    expect(sharedText(M, onCard(M, 2))).toBe('另有 13 分钟和「整理测试队列」在同一段里，算在那个任务上。');
  });

  it('says 未公开的任务 when the other Task has no public title', () => {
    const M = model(joined(['', '允许同时跑两个']), true);
    expect(sharedText(M, onCard(M, 2))).toBe('另有 13 分钟和一个未公开的任务在同一段里，算在那个任务上。');
  });

  // The design's three-day record (150 Workers, joined Tasks among them), private and public.
  it.each([false, true])(
    'on the three-day record (public: %s), every gap between the two numbers is explained',
    (pub) => {
      const data = optimize as unknown as { report: CoordinatorWorkReport; commits: CoordinatorWorkReportCommits };
      const M = buildModel({
        report: data.report,
        commits: data.commits,
        pub,
        timeZone: 'Asia/Shanghai',
      });
      let explained = 0;
      for (const t of M.tasks) {
        const gap = shown(t) - t.work;
        const said = sharedText(M, t);
        if (gap >= 30_000) {
          expect(said, `T${t.n}`).toContain(`另有 ${dur(gap)}`);
          if (pub) expect(said).not.toMatch(/T\d/);
          explained++;
        } else expect(said, `T${t.n}`).toBe('');
      }
      expect(explained).toBeGreaterThan(0);
    },
  );
});
