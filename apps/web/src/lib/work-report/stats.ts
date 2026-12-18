import type { CoordinatorWorkReport, ReportCommit } from '@vibench/http';
import { playback } from './at.ts';

export function workSpans(report: CoordinatorWorkReport) {
  return report.workers
    .flatMap((w) =>
      w.spans.map((s) => ({
        worker: w.name,
        from: Date.parse(s.from),
        to: Date.parse(s.to ?? report.endedAt ?? report.asOf),
        tasks: s.tasks,
      })),
    )
    .sort((a, b) => a.from - b.from);
}

export function stats(report: CoordinatorWorkReport, commits: readonly ReportCommit[] = []) {
  const replay = playback(report, commits);
  return replay.at(replay.end).stats;
}
