import type { CoordinatorWorkReport } from '@vibench/http';
import { workSpans } from './stats.ts';

export function gaps(report: CoordinatorWorkReport) {
  const end = Date.parse(report.endedAt ?? report.asOf);
  const questions = report.questions.map((q) => ({
    from: Date.parse(q.askedAt),
    to: q.closedAt ? Date.parse(q.closedAt) : end,
  }));
  const result = [];
  let from = Date.parse(report.createdAt);
  for (const span of [...workSpans(report).filter((s) => s.to > s.from), { from: end, to: end }]) {
    const to = span.from;
    if (to > from) {
      const duration = to - from;
      const waiting = questions.filter((q) => (Math.min(q.to, to) - Math.max(q.from, from)) * 5 >= duration * 4).length;
      result.push({ from, to, duration, waiting, long: duration >= 45 * 60000 });
    }
    from = Math.max(from, span.to);
  }
  return result;
}
