import { homedir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { usagePages } from '@vibench/connection/usage';
import { resolveVibenchHome } from '@vibench/home';
import { openDatabaseReadOnly } from '../db/client.ts';
import { API_ROUTES } from '../http/api-contract.ts';
import { localDay, sources } from '../http/usage.ts';

// /agent/v1 is outside the Web contract. Retired commands always return 410.
const entries = [
  ...usagePages.map((page) => 'page ' + page),
  ...API_ROUTES.filter(
    (route) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(route.method) && route.path !== '/api/usage/pages',
  ).map((route) => route.method + ' ' + route.path),
  'POST /agent/v1/comments',
  'POST /agent/v1/issues/:number/comments',
  'POST /agent/v1/reports',
];

export function usageReport(db: DatabaseSync, days: number, now: Date) {
  const first = new Date(now);
  first.setDate(first.getDate() - days + 1);
  if (!Number.isSafeInteger(days) || days < 1 || !Number.isFinite(first.getTime()))
    throw new Error('--days 需要正整数');
  const start = localDay(first);
  const end = localDay(now);
  const totals = new Map<string, { last: string; counts: Map<string, number> }>();
  for (const entry of entries) totals.set(entry, { last: '', counts: new Map() });
  const rows = db
    .prepare(`
    SELECT entry, source, max(day) AS last, sum(CASE WHEN day >= ? THEN count ELSE 0 END) AS n
    FROM usage_daily WHERE day <= ? GROUP BY entry, source
  `)
    .all(start, end);
  for (const row of rows) {
    const entry = String(row.entry);
    const total = totals.get(entry) ?? { last: '', counts: new Map<string, number>() };
    if (String(row.last) > total.last) total.last = String(row.last);
    total.counts.set(String(row.source), Number(row.n));
    totals.set(entry, total);
  }
  const lines = [start + ' 至 ' + end, ['入口', '次数', '最近一天（含此前）', ...sources].join('\t')];
  for (const [entry, total] of totals) {
    const counts = sources.map((source) => total.counts.get(source) ?? 0);
    lines.push([entry, counts.reduce((a, b) => a + b, 0), total.last || '从未', ...counts].join('\t'));
  }
  return lines.join('\n');
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { days: { type: 'string', default: '14' }, db: { type: 'string' } } });
  const path =
    values.db ??
    process.env.VIBENCH_DB_PATH ??
    join(resolveVibenchHome(process.env, homedir()), 'data', 'vibench.sqlite');
  const db = openDatabaseReadOnly(path);
  try {
    console.log(usageReport(db, Number(values.days), new Date()));
  } finally {
    db.close();
  }
}
