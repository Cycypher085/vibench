import type { CoordinatorWorkReport } from '@vibench/http';
import { workSpans } from './stats.ts';

type Range = { from: number; to: number };
type Segment = Range & { worker: string };
function union(spans: Range[]) {
  const result: Range[] = [];
  for (const { from, to } of spans.sort((a, b) => a.from - b.from)) {
    const last = result.at(-1);
    if (last && last.to >= from) last.to = Math.max(last.to, to);
    else result.push({ from, to });
  }
  return result;
}

function group(report: CoordinatorWorkReport, spans: ReturnType<typeof workSpans>) {
  const byTask = new Map<number, Segment[]>();
  const loose: Segment[] = [];
  const assignments = report.tasks
    .flatMap((t) => t.assigned.map((a) => ({ n: t.n, worker: a.worker, at: Date.parse(a.at) })))
    .sort((a, b) => a.at - b.at);
  for (const { worker, from, to, tasks } of spans) {
    const starts = new Map(tasks.map((n) => [n, from]));
    for (const a of assignments) {
      if (a.at >= to) break;
      if (a.worker === worker && a.at >= from && !starts.has(a.n)) starts.set(a.n, a.at);
    }
    const first = Math.min(to, ...starts.values());
    if (first > from) loose.push({ worker, from, to: first });
    for (const [n, start] of starts) {
      const list = byTask.get(n) ?? [];
      list.push({ worker, from: start, to });
      byTask.set(n, list);
    }
  }
  return { byTask, loose };
}

function duration(spans: Range[]) {
  return spans.reduce((sum, s) => sum + s.to - s.from, 0);
}

/** 用指定时区的日期变化找次日零点，夏令时切换日也只画一张卡。 */
function nextDay(from: number, format: Intl.DateTimeFormat) {
  const date = format.format(from);
  let low = from,
    high = from + 36 * 3600000;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (format.format(mid) === date) low = mid;
    else high = mid;
  }
  return high;
}

export function layout(report: CoordinatorWorkReport, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const format = new Intl.DateTimeFormat('sv-SE', { timeZone });
  const end = Date.parse(report.endedAt ?? report.asOf);
  const spans = workSpans(report);
  const { byTask, loose } = group(report, spans);
  const days = [];
  for (let from = Date.parse(report.createdAt); from <= end; ) {
    const next = nextDay(from, format);
    const to = Math.min(next, end);
    const clip = (list: Segment[]) =>
      list
        .filter((s) => s.to > from && s.from < to)
        .map((s) => ({ worker: s.worker, from: Math.max(from, s.from), to: Math.min(to, s.to) }));
    const work = clip(spans);
    const tasks = report.tasks
      .flatMap((t) => {
        const start = Date.parse(t.createdAt);
        const last = t.moves.at(-1);
        const closed = last && (last.status === 'done' || last.status === 'dropped') ? Date.parse(last.at) : null;
        const segments = clip(byTask.get(t.n) ?? []);
        if (!segments.length && (start >= next || (closed !== null && closed < from))) return [];
        return [
          {
            n: t.n,
            start,
            spans: segments,
            workMs: duration(segments),
            continued: start < from,
            continues: next <= end && (closed === null || closed >= next),
            done: last?.status === 'done' && closed !== null && closed >= from && closed < next,
          },
        ];
      })
      .sort((a, b) => a.start - b.start || a.n - b.n);
    const longest = new Set(tasks.toSorted((a, b) => b.workMs - a.workMs).slice(0, 12));
    const visible = tasks.length > 20 ? tasks.filter((t) => longest.has(t)) : tasks;
    const hidden = tasks.length > 20 ? tasks.filter((t) => !longest.has(t)) : [];
    const other = hidden.length ? { count: hidden.length, spans: union(hidden.flatMap((t) => t.spans)) } : null;
    days.push({
      date: format.format(from),
      from,
      to,
      workers: new Set(work.map((s) => s.worker)).size,
      tasksDone: tasks.filter((t) => t.done).length,
      workMs: duration(work),
      tasks,
      visible,
      other,
      loose: clip(loose),
    });
    from = next;
  }
  return days;
}
