import type { CoordinatorWorkReport, ReportCommit } from '@vibench/http';

type Status = CoordinatorWorkReport['tasks'][number]['moves'][number]['status'];
type WorkerState = 'working' | 'idle' | 'closed';
function initial(time: number) {
  return {
    time,
    working: 0,
    peakWorking: 0,
    peakAt: time,
    workMs: 0,
    waits: [] as number[],
    previous: null as { time: number; workMs: number } | null,
    longestAway: null as { from: number; to: number; workMs: number; workMinutes: number } | null,
    messages: 0,
    answerSubmissions: 0,
    questions: 0,
    questionsAnswered: 0,
    commits: 0,
    codeCommits: 0,
    unknown: 0,
    artifactVersions: 0,
    workers: new Map<string, WorkerState>(),
    tasks: new Map<number, Status>(),
    waiting: new Map<number, number>(),
    worked: new Set<string>(),
    artifacts: new Set<number>(),
  };
}
type State = ReturnType<typeof initial>;
type Change = (s: State) => void;

function events(report: CoordinatorWorkReport, commits: readonly ReportCommit[]) {
  const changes = new Map<number, Change[]>();
  function add(date: string, change?: Change) {
    const time = Date.parse(date);
    const list = changes.get(time) ?? [];
    if (change) list.push(change);
    changes.set(time, list);
  }
  add(report.createdAt);
  add(report.endedAt ?? report.asOf);
  for (const w of report.workers) {
    for (const o of w.open) {
      add(o.from, (s) => {
        s.workers.set(w.name, 'idle');
      });
      if (o.to)
        add(o.to, (s) => {
          s.workers.set(w.name, 'closed');
        });
    }
    for (const span of w.spans) {
      add(span.from, (s) => {
        s.worked.add(w.name);
        s.working++;
        if (span.to !== span.from) s.workers.set(w.name, 'working');
      });
      if (span.to)
        add(span.to, (s) => {
          s.working--;
          if (s.workers.get(w.name) === 'working') s.workers.set(w.name, 'idle');
        });
    }
  }
  for (const task of report.tasks) {
    add(task.createdAt, (s) => {
      s.tasks.set(task.n, 'todo');
    });
    for (const m of task.moves)
      add(m.at, (s) => {
        s.tasks.set(task.n, m.status);
      });
    for (const a of task.assigned) add(a.at);
  }
  for (const q of report.questions) {
    add(q.askedAt, (s) => {
      s.questions++;
      s.waiting.set(q.n, s.time);
    });
    if (q.closedAt)
      add(q.closedAt, (s) => {
        s.waiting.delete(q.n);
        if (q.status === 'answered') {
          s.questionsAnswered++;
          s.waits.push(s.time - Date.parse(q.askedAt));
        }
      });
  }
  for (const a of report.artifacts)
    add(a.at, (s) => {
      s.artifacts.add(a.n);
      s.artifactVersions++;
    });
  for (const y of report.you)
    add(y.at, (s) => {
      if (y.kind === 'message') s.messages++;
      else s.answerSubmissions++;
      if (s.previous) {
        const workMs = s.workMs - s.previous.workMs;
        if (workMs > (s.longestAway?.workMs ?? 0))
          s.longestAway = { from: s.previous.time, to: s.time, workMs, workMinutes: Math.round(workMs / 60000) };
      }
      s.previous = { time: s.time, workMs: s.workMs };
    });
  for (const c of commits)
    add(c.at, (s) => {
      if (c.worker === null) s.unknown++;
      else {
        s.commits++;
        if (c.code) s.codeCommits++;
      }
    });
  return [...changes].sort(([a], [b]) => a - b);
}

function advance(s: State, time: number, changes: Change[] = []) {
  s.workMs += (time - s.time) * s.working;
  s.time = time;
  for (const change of changes) change(s);
  // 同一时刻先全部结算，交接时不会多算一个人。
  if (s.working > s.peakWorking) {
    s.peakWorking = s.working;
    s.peakAt = time;
  }
}

function snapshot(s: State) {
  const { time, workers, tasks, waiting, worked, artifacts, working, peakAt, waits, previous, ...counts } = s;
  waits.sort((a, b) => a - b);
  const mid = (waits.length - 1) / 2;
  const medianWaitMinutes = waits.length
    ? Math.round((waits[Math.floor(mid)]! + waits[Math.ceil(mid)]!) / 12000) / 10
    : null;
  return {
    time,
    workers,
    tasks,
    working,
    peakAt,
    waiting: new Map([...waiting].map(([n, start]) => [n, time - start])),
    stats: {
      ...counts,
      medianWaitMinutes,
      workers: workers.size,
      workersThatWorked: worked.size,
      tasks: tasks.size,
      tasksDone: [...tasks.values()].filter((x) => x === 'done').length,
      artifacts: artifacts.size,
      workMinutes: Math.round(s.workMs / 60000),
      interventions: s.messages + s.answerSubmissions,
    },
  };
}

/** 时间和等待时长都用毫秒。定位时二分查找，最多补放 63 个时间点。 */
export function playback(report: CoordinatorWorkReport, commits: readonly ReportCommit[] = []) {
  const start = Date.parse(report.createdAt),
    end = Date.parse(report.endedAt ?? report.asOf);
  const timeline = events(report, commits);
  const stops = timeline.map(([time]) => time).filter((t) => start <= t && t <= end);
  const state = initial(start);
  const checkpoints = [structuredClone(state)];
  const stride = 64;
  timeline.forEach(([time, changes], i) => {
    advance(state, time, changes);
    if ((i + 1) % stride === 0) checkpoints.push(structuredClone(state));
  });
  function at(requested: number) {
    const time = Math.min(end, Math.max(start, requested));
    let lo = 0,
      hi = timeline.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (timeline[mid]![0] <= time) lo = mid + 1;
      else hi = mid;
    }
    const index = Math.floor(lo / stride);
    const s = structuredClone(checkpoints[index]!);
    for (let i = index * stride; i < lo; i++) advance(s, ...timeline[i]!);
    advance(s, time);
    return snapshot(s);
  }
  return { start, end, stops, at };
}
