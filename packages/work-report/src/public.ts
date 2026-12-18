import type { CoordinatorWorkReport, CoordinatorWorkReportResponse, CoordinatorWorkReportCommits } from '@vibench/http';
import { checkReportLabels } from './check.ts';

export interface InternalReport {
  report: CoordinatorWorkReport;
  commits: CoordinatorWorkReportCommits;
  timeZone: string;
  internal: true;
}

export interface PublicReport {
  report: CoordinatorWorkReport;
  commits: CoordinatorWorkReportCommits;
  timeZone: 'UTC';
}

// 只取开始时的偏移，避免跨夏令时改变工作时长。
function startOffset(at: string, timeZone: string) {
  const start = new Date(at);
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  });
  const parts = Object.fromEntries(format.formatToParts(start).map(({ type, value }) => [type, Number(value)]));
  const local = Date.UTC(
    parts.year!,
    parts.month! - 1,
    parts.day!,
    parts.hour!,
    parts.minute!,
    parts.second!,
    start.getUTCMilliseconds(),
  );
  return local - start.getTime();
}

export function toPublicReport(
  data: CoordinatorWorkReportResponse,
  commits: CoordinatorWorkReportCommits,
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
  options: { confirmedOnly?: boolean } = {},
): PublicReport {
  const { report } = data;
  const { titles } = checkReportLabels(data, options);
  const offset = startOffset(report.createdAt, timeZone);
  const shift = (at: string) => new Date(Date.parse(at) + offset).toISOString();
  const optional = (at: string | null) => (at === null ? null : shift(at));

  // 先登记所有 Worker，再为仅出现在历史引用里的名字分配代号。
  const names = new Map<string, string>();
  function alias(name: string) {
    const existing = names.get(name);
    if (existing) return existing;
    const id = 'w' + (names.size + 1);
    names.set(name, id);
    return id;
  }
  for (const w of report.workers) alias(w.name);
  const reference = (name: string | null) => (name === null ? null : alias(name));

  return {
    timeZone: 'UTC',
    report: {
      title: titles.get('coordinator') ?? '工作报告',
      createdAt: shift(report.createdAt),
      endedAt: optional(report.endedAt),
      asOf: shift(report.asOf),
      workers: report.workers.map(({ name, role, agent, open, spans }) => ({
        name: alias(name),
        role: role ? (titles.get(`role:${role}`) ?? null) : null,
        agent,
        open: open.map(({ from, to }) => ({ from: shift(from), to: optional(to) })),
        spans: spans.map(({ from, to, tasks }) => ({ from: shift(from), to: optional(to), tasks: tasks.slice() })),
      })),
      tasks: report.tasks.map(({ n, createdAt, moves, assigned }) => ({
        n,
        title: titles.get(`task:${n}`) ?? '未公开的任务',
        createdAt: shift(createdAt),
        moves: moves.map(({ at, status }) => ({ at: shift(at), status })),
        assigned: assigned.map(({ at, worker }) => ({ at: shift(at), worker: alias(worker) })),
      })),
      questions: report.questions.map(({ n, group, status, worker, askedAt, closedAt }) => ({
        n,
        group,
        status,
        worker: reference(worker),
        askedAt: shift(askedAt),
        closedAt: optional(closedAt),
      })),
      artifacts: report.artifacts.map(({ n, version, worker, at }) => ({
        n,
        version,
        title: '',
        worker: alias(worker),
        at: shift(at),
      })),
      you: report.you.map(({ at, kind, worker }) => ({ at: shift(at), kind, worker: reference(worker) })),
    },
    commits:
      commits.state === 'ready'
        ? {
            state: 'ready',
            elsewhere: 0,
            commits: commits.commits.map(({ at, code, tasks, worker }) => ({
              at: shift(at),
              code,
              tasks: tasks.slice(),
              worker: reference(worker),
              title: null,
            })),
          }
        : { state: 'none' },
  };
}

export function serializePublicReport(report: PublicReport | InternalReport): string {
  return JSON.stringify(report)
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
}
