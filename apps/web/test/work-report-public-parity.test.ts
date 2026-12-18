import { expect, it } from 'vitest';
import type { CoordinatorWorkReport, ReportCommit } from '@vibench/http';
import { playback } from '../src/lib/work-report/at.ts';
import { stats } from '../src/lib/work-report/stats.ts';
import { moments } from '../src/lib/work-report/moments.ts';
import { gaps } from '../src/lib/work-report/gaps.ts';
import { layout } from '../src/lib/work-report/layout.ts';
import { toPublicReport } from '../src/lib/work-report/public.ts';

function generate(random: (limit: number) => number) {
  const start = Date.parse('2026-12-16T15:30:00.123Z');
  const iso = (m: number) => new Date(start + m * 60000).toISOString();
  const end = 240 + random(1800);
  const report: CoordinatorWorkReport = {
    title: '内部',
    createdAt: iso(0),
    asOf: iso(end),
    endedAt: random(2) ? iso(end) : null,
    workers: [],
    tasks: [],
    artifacts: [],
    questions: [],
    you: [
      { at: iso(0), worker: null, kind: 'message' },
      { at: iso(end), worker: null, kind: 'answer' },
    ],
  };
  const commits: ReportCommit[] = [];
  const count = 2 + random(24);
  for (let i = 0; i < count; i++) {
    const worker = 'private-' + i;
    const n = 33 + i;
    const from = random(20);
    const to = 90 + random(end - 150);
    report.workers.push({
      name: worker,
      role: null,
      agent: 'codex',
      open: [{ from: iso(0), to: null }],
      spans: [{ from: iso(from), to: iso(to), tasks: random(2) ? [n] : [] }],
    });
    report.tasks.push({
      n,
      title: '内部',
      createdAt: iso(from),
      assigned: [{ worker, at: iso(from + 1) }],
      moves: [
        { at: iso(from), status: 'doing' },
        { at: iso(to), status: random(2) ? 'done' : 'submitted' },
      ],
    });
    const status = (['answered', 'open', 'cancelled', 'skipped'] as const)[i % 4]!;
    report.questions.push({
      n,
      group: Math.floor(i / 2) + 1,
      worker,
      askedAt: iso(from),
      closedAt: status === 'open' ? null : iso(to),
      status,
    });
    const versions = i === 0 ? 3 : random(5);
    for (let version = 1; version <= versions; version++)
      report.artifacts.push({ n, version, worker, title: '草稿', at: iso(from + version) });
    commits.push({ at: iso(to), worker: random(3) ? worker : null, tasks: [n], title: '提交', code: !!random(2) });
  }
  return { report, commits };
}

function results(
  report: CoordinatorWorkReport,
  commits: ReportCommit[],
  zone: string,
  offset: number,
  aliases: Map<string, string>,
) {
  const replay = playback(report, commits);
  const snapshot = replay.at(replay.start + offset);
  const result = {
    stats: stats(report, commits),
    snapshot,
    stops: replay.stops.map((t) => t - replay.start),
    moments: moments(report, commits),
    gaps: gaps(report),
    days: layout(report, zone),
  };
  // Only absolute timestamps move. Durations and question waiting times stay unchanged.
  const times = new Set(['time', 'peakAt', 'from', 'to', 'at', 'finishedAt', 'start']);
  return JSON.parse(
    JSON.stringify(result, (key, value) => {
      if (value instanceof Map) return Array.from(value, ([k, v]) => [aliases.get(k) ?? k, v]);
      if (typeof value === 'number' && times.has(key)) return value - replay.start;
      if (key === 'worker') return aliases.get(value) ?? value;
      return value;
    }),
  );
}

it('跨上海零点的公开回放与原报告的五项计算一致', () => {
  let seed = 20261218;
  function random(limit: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * limit);
  }
  for (let i = 0; i < 60; i++) {
    const { report, commits } = generate(random);
    const zone = 'Asia/Shanghai';
    const out = toPublicReport(
      { report, labels: [], checkNames: [], rewrite: null },
      { state: 'ready', commits, elsewhere: 1 },
      zone,
    );
    expect(out.timeZone).toBe('UTC');
    expect(out.report.createdAt).toBe('2026-12-16T23:30:00.123Z');
    if (out.commits.state !== 'ready') throw new Error('丢失提交');
    const aliases = new Map(report.workers.map((w, j) => [w.name, 'w' + (j + 1)]));
    const offset = random(Date.parse(report.asOf) - Date.parse(report.createdAt));
    const original = results(report, commits, zone, offset, aliases);
    expect(original.days.length).toBeGreaterThan(1);
    expect(results(out.report, out.commits.commits, out.timeZone, offset, new Map())).toEqual(original);
    // These associations are used by the detail view, outside the five calculations.
    expect(out.commits.commits.map((c) => [c.worker, c.tasks])).toEqual(
      commits.map((c) => [c.worker === null ? null : aliases.get(c.worker), c.tasks]),
    );
    expect(out.report.questions.map((q) => [q.n, q.group, q.status, q.worker])).toEqual(
      report.questions.map((q) => [q.n, q.group, q.status, aliases.get(q.worker!)]),
    );
  }
});
