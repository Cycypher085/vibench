import { expect, it } from 'vitest';
import type { CoordinatorWorkReport, ReportCommit } from '@vibench/http';
import { playback } from '../src/lib/work-report/at.ts';
import { stats } from '../src/lib/work-report/stats.ts';
import { moments } from '../src/lib/work-report/moments.ts';
import { gaps } from '../src/lib/work-report/gaps.ts';
import { layout } from '../src/lib/work-report/layout.ts';
import { words } from '../src/lib/work-report/words.ts';

const ms = (m: number) => Date.UTC(2026, 0, 1, 12, m);
const iso = (m: number) => new Date(ms(m)).toISOString();
const worker = (name: string, from: number, to: number, tasks: number[] = []) => ({
  name,
  role: null,
  agent: 'test',
  open: [{ from: iso(0), to: iso(to) }],
  spans: [{ from: iso(from), to: iso(to), tasks }],
});
function report(end = 90): CoordinatorWorkReport {
  return {
    title: '',
    createdAt: iso(0),
    endedAt: null,
    asOf: iso(end),
    workers: [],
    tasks: [],
    questions: [],
    artifacts: [],
    you: [],
  };
}
const task = (n: number, at: number, name = 'w') => ({
  n,
  title: '',
  createdAt: iso(0),
  assigned: [{ worker: name, at: iso(at) }],
  moves: [
    { at: iso(0), status: 'todo' as const },
    { at: iso(at), status: 'doing' as const },
  ],
});
const question = (n: number, end: number) => ({
  n,
  worker: null,
  group: 1,
  askedAt: iso(0),
  closedAt: iso(end),
  status: 'answered' as const,
});
const commit = (worker: string | null): ReportCommit => ({
  worker,
  at: iso(15),
  tasks: [],
  code: true,
  title: null,
});

it('加派到关闭为止，原任务保留，同一段工作只算一次', () => {
  const r = report();
  r.workers = [worker('w', 0, 40, [1])];
  r.tasks = [task(1, 0), task(2, 10)];
  for (const count of [2, 3]) {
    const rows = layout(r)[0]!.tasks;
    expect(rows.map((t) => t.spans.map((s) => [s.from, s.to]))).toEqual(
      Array.from({ length: count }, (_, i) => [[ms(i * 10), ms(40)]]),
    );
    expect(stats(r).workMinutes).toBe(40);
    expect(playback(r).at(ms(40)).workers.get('w')).toBe('closed');
    r.tasks.push(task(3, 20));
  }
});

it('按日切分，保留无任务段，超过二十项只展示最长十二项和合并行', () => {
  const r = report(1500);
  r.workers = [worker('free', 0, 10)];
  for (let i = 1; i <= 21; i++) {
    r.workers.push(worker(String(i), 0, i, [i]));
    r.tasks.push(task(i, 0, String(i)));
  }
  const days = layout(r, 'UTC');
  expect(days).toHaveLength(2);
  const first = days[0]!;
  expect(first.loose[0]?.worker).toBe('free');
  expect(first.visible.map((t) => t.n)).toEqual(Array.from({ length: 12 }, (_, i) => 10 + i));
  expect(first.other?.count).toBe(9);
  expect(first.other?.spans).toEqual([{ from: ms(0), to: ms(9) }]);
  expect(first.tasks[0]?.continues).toBe(true);
  expect(days[1]!.tasks[0]?.continued).toBe(true);
  r.tasks.pop();
  expect(layout(r, 'UTC')[0]!.visible).toHaveLength(20);
});

it('空档含四十五分钟和八成边界', () => {
  expect(gaps(report(44))[0]).toMatchObject({ long: false, waiting: 0 });
  const r = report(45);
  r.questions = [question(1, 36), question(2, 31.5)];
  expect(gaps(r)[0]).toMatchObject({ long: true, waiting: 1 });
});

it('关键时刻按达标条件出现，空心提交隐藏次数', () => {
  const r = report();
  r.you = [0, 90].map((m) => ({ at: iso(m), worker: null, kind: 'message' }));
  r.workers = [worker('w', 0, 29)];
  r.questions = [question(1, 29)];
  r.artifacts = [1, 2].map((version) => ({ n: 1, version, worker: 'w', at: iso(version), title: '' }));
  expect(moments(r)).toEqual([]);
  r.workers.push(worker('x', 0, 1));
  r.questions.push(question(2, 30));
  r.artifacts.push({ ...r.artifacts[0]!, version: 3, at: iso(3) });
  expect(moments(r, [commit('w')])).toEqual([
    { kind: 'peak', at: ms(0), working: 2 },
    { kind: 'away', at: ms(0), to: ms(90), workers: 2, workMinutes: 30, finishedAt: ms(29), commits: 1 },
    { kind: 'longestWait', at: ms(0), to: ms(30), question: 2 },
    { kind: 'mostVersions', at: ms(3), artifact: 1, versions: 3 },
  ]);
  expect(moments(r, [commit('w'), commit(null)])[1]).not.toHaveProperty('commits');
  expect(stats(r)).toMatchObject({
    medianWaitMinutes: 29.5,
    longestAway: { from: ms(0), to: ms(90), workMinutes: 30 },
  });
  expect(words.public).toMatchObject({ worker: 'Agent', task: '任务', me: '人' });
  expect(words.private).toMatchObject({ worker: 'Worker', task: 'Task', me: '你' });
});

it('固定种子生成指派和事件，任意定位和终点都与直接重放一致', () => {
  let seed = 7718;
  const pick = (n: number) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n;
  for (let run = 0; run < 40; run++) {
    const r = report();
    r.you = Array.from({ length: 90 }, (_, i) => ({ at: iso(i), kind: 'message', worker: null }));
    const commits = [commit('0'), commit(null)];
    for (let i = 0; i < 20; i++) {
      const from = pick(30),
        to = 31 + pick(60);
      r.workers.push(worker(String(i), from, to, [i]));
      r.tasks.push(task(i, from, String(i)), task(i + 20, from + pick(to - from), String(i)));
      r.tasks[i * 2]!.moves.push({ at: iso(to), status: 'done' });
      r.questions.push({ ...question(i, to), group: i });
      r.you.push({ at: iso(to), worker: null, kind: 'answer' });
    }
    const p = playback(r, commits);
    for (const minute of [90, pick(91), 0, pick(91)]) {
      const t = ms(minute),
        state = p.at(t);
      const spans = r.workers.flatMap((w) => w.spans);
      const end = (i: number) => Date.parse(spans[i]!.to!);
      const start = (i: number) => Date.parse(spans[i]!.from);
      const done = spans.filter((_, i) => end(i) <= t).length;
      const working = (x: number) => spans.filter((_, i) => start(i) <= x && x < end(i)).length;
      expect(state.workers).toEqual(
        new Map(r.workers.map((w, i) => [w.name, end(i) <= t ? 'closed' : start(i) <= t ? 'working' : 'idle'])),
      );
      expect(state.tasks).toEqual(
        new Map(r.tasks.map((task) => [task.n, task.moves.filter((m) => Date.parse(m.at) <= t).at(-1)!.status])),
      );
      expect(state.waiting).toEqual(new Map(r.questions.filter((_, i) => end(i) > t).map((q) => [q.n, t - ms(0)])));
      expect(state.stats).toMatchObject({
        workers: 20,
        tasks: 40,
        tasksDone: done,
        questionsAnswered: done,
        answerSubmissions: done,
        messages: Math.min(90, minute + 1),
        interventions: done + Math.min(90, minute + 1),
        commits: +(minute >= 15),
        codeCommits: +(minute >= 15),
        unknown: +(minute >= 15),
        peakWorking: Math.max(0, ...spans.map((_, i) => (start(i) <= t ? working(start(i)) : 0))),
        workMs: spans.reduce((sum, _, i) => sum + Math.max(0, Math.min(end(i), t) - start(i)), 0),
      });
      if (minute === 90) expect(state.stats).toEqual(stats(r, commits));
    }
  }
});
