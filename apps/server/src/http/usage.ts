import { eq, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import { routePath } from 'hono/route';
import type { Db } from '../db/client.ts';
import { logins, usageDaily } from '../db/schema.ts';

export const sources = ['local', 'hosted', 'client', 'session', 'agent_check'] as const;
type Source = (typeof sources)[number];

export function localDay(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

export function countUsage(db: Db, entry: string, source: Source, markLogin?: string) {
  const { day, entry: template, source: origin, count } = usageDaily;
  if (markLogin) db.update(logins).set({ agentCheck: true }).where(eq(logins.tokenHash, markLogin)).run();
  db.insert(usageDaily)
    .values({ day: localDay(new Date()), entry, source, count: 1 })
    .onConflictDoUpdate({ target: [day, template, origin], set: { count: sql`${count} + 1` } })
    .run();
}

export function countWrite(db: Db, c: Context, source: Source) {
  if (!['POST', 'PATCH', 'PUT', 'DELETE'].includes(c.req.method) || !c.res.ok) return;
  const template = routePath(c, -1);
  if (template === '/api/usage/pages') return;
  countUsage(db, c.req.method + ' ' + template, source);
}
