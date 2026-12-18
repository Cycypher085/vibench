import type { CoordinatorWorkReport, ReportLabel, ReportSubject } from '@vibench/http';

export interface TitleHit {
  kind: 'path' | 'email' | 'url' | 'ip' | 'device';
  start: number;
  end: number;
}

const patterns: [TitleHit['kind'], RegExp][] = [
  ['email', /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g],
  ['url', /(?:[a-z][a-z\d+.-]*:\/\/|www\.)[^\s，。！？、；（）<>]+/gi],
  ['url', /(?:[\w-]+\.)+[a-z]{2,}\b(?::\d+)?(?:\/[^\s，。！？、；（）<>]*)?/gi],
  ['path', /(?:[a-z]:|~|\.{1,2}|[\w.-]+)?[\\/][^\s，。！？、；（）<>]+/gi],
  ['ip', /\b(?:\d{1,3}\.){3}\d{1,3}\b/g],
  ['ip', /(?:[\da-f]{1,4}:){7}[\da-f]{1,4}|(?:[\da-f]{1,4}:){0,6}[\da-f]{0,4}::(?:[\da-f]{1,4}:)*[\da-f]{0,4}/gi],
];

// UTF-16 offsets for String.slice. Prefer the outer match (e.g. a URL containing a path).
export function checkTitle(text: string, names: readonly string[]): TitleHit[] {
  const hits: TitleHit[] = [];
  for (const [kind, pattern] of patterns) {
    for (const match of text.matchAll(pattern)) {
      hits.push({ kind, start: match.index, end: match.index + match[0].length });
    }
  }
  for (const name of names) {
    if (!name.trim()) continue;
    const literal = name.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
    for (const match of text.matchAll(new RegExp(literal, 'giu'))) {
      hits.push({ kind: 'device', start: match.index, end: match.index + match[0].length });
    }
  }
  const result: TitleHit[] = [];
  for (const hit of hits.sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (hit.start >= (result.at(-1)?.end ?? 0)) result.push(hit);
  }
  return result;
}

export function titleLength(text: string) {
  let units = 0;
  for (const char of text) units += /[a-z]/i.test(char) ? 1 : 2;
  return Math.ceil(units / 2);
}

export function editLabel(label: ReportLabel, text: string): ReportLabel {
  return text === label.text ? label : { ...label, text, allowed: false, check: false, by: 'user' };
}

type ReviewInput = {
  report: Pick<CoordinatorWorkReport, 'title' | 'tasks' | 'workers'>;
  labels: ReportLabel[];
  checkNames: string[];
};

export function checkReportLabels({ report, labels, checkNames }: ReviewInput, { confirmedOnly = false } = {}) {
  let unconfirmed = 0;
  const sources = new Map<ReportSubject, string>([['coordinator', report.title]]);
  for (const task of report.tasks) sources.set(`task:${task.n}`, task.title);
  for (const { role } of report.workers) if (role) sources.set(`role:${role}`, role);
  const saved = new Map(labels.map((label) => [label.subject, label]));
  const titles = new Map<ReportSubject, string>();
  const rows = Array.from(sources, ([subject, source]) => {
    const current = saved.get(subject);
    const label = current?.source === source ? current : undefined;
    const text = label?.text ?? '';
    const hits = checkTitle(text, checkNames);
    const length = titleLength(text);
    const state = label?.hidden
      ? 'hidden'
      : !text.trim()
        ? 'missing'
        : length > 24 || label?.check || (hits.length && !label?.allowed)
          ? 'pending'
          : 'ready';
    if (state === 'ready') {
      if (label?.confirmedText !== text) unconfirmed++;
      if (!confirmedOnly || label?.confirmedText === text) titles.set(subject, text);
    }
    return { subject, source, label, hits, length, state } as const;
  });
  const pending = rows.filter((row) => row.state === 'pending').length;
  const missing = rows.filter((row) => row.state === 'missing').length;
  return { rows, titles, pending, missing, unconfirmed, canExport: pending === 0 };
}
