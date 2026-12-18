import type { CoordinatorWorkReport, ReportCommit } from '@vibench/http';
import { playback } from './at.ts';
import { workSpans } from './stats.ts';

type Away = {
  kind: 'away';
  at: number;
  to: number;
  workers: number;
  workMinutes: number;
  finishedAt?: number;
  commits?: number;
};
export type Moment =
  | Away
  | { kind: 'peak'; at: number; working: number }
  | { kind: 'longestWait'; at: number; to: number; question: number }
  | { kind: 'mostVersions'; at: number; artifact: number; versions: number };

function away(
  report: CoordinatorWorkReport,
  commits: readonly ReportCommit[],
  interval: { from: number; to: number; workMinutes: number },
) {
  const { from: at, to, workMinutes } = interval;
  const spans = workSpans(report).filter((s) => s.from < to && s.to > at && s.to > s.from);
  const workers = new Set(spans.map((s) => s.worker)).size;
  const last = Math.max(...spans.map((s) => s.to));
  const best: Away = { kind: 'away', at, to, workMinutes, workers };
  if (to - last >= 3600000) best.finishedAt = last;
  const inside = commits.filter((c) => at <= Date.parse(c.at) && Date.parse(c.at) <= to);
  if (inside.length && inside.every((c) => c.worker !== null)) best.commits = inside.length;
  return best;
}

export function moments(report: CoordinatorWorkReport, commits: readonly ReportCommit[] = []): Moment[] {
  const result: Moment[] = [];
  const p = playback(report);
  const { peakAt, stats } = p.at(p.end);
  if (stats.peakWorking >= 2) result.push({ kind: 'peak', at: peakAt, working: stats.peakWorking });
  if (stats.longestAway && stats.longestAway.workMs >= 1800000) result.push(away(report, commits, stats.longestAway));
  let wait: Extract<Moment, { kind: 'longestWait' }> | undefined;
  for (const q of report.questions) {
    if (q.status !== 'answered' || !q.closedAt) continue;
    const at = Date.parse(q.askedAt),
      to = Date.parse(q.closedAt);
    if (to - at >= 1800000 && (!wait || to - at > wait.to - wait.at))
      wait = { kind: 'longestWait', at, to, question: q.n };
  }
  if (wait) result.push(wait);
  const versions = Object.groupBy(report.artifacts, (a) => a.n);
  let most: Extract<Moment, { kind: 'mostVersions' }> | undefined;
  for (const list of Object.values(versions)) {
    if (!list || list.length < 3 || list.length <= (most?.versions ?? 0)) continue;
    most = {
      kind: 'mostVersions',
      artifact: list[0]!.n,
      versions: list.length,
      at: Math.max(...list.map((a) => Date.parse(a.at))),
    };
  }
  if (most) result.push(most);
  return result;
}
