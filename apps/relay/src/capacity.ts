import { count, eq, isNull } from 'drizzle-orm';
import type { DatabaseSync } from 'node:sqlite';
import type { DB, Tx } from './members.ts';
import { capacity, capacityChanges, hosts } from './schema.ts';

export const MAX_HOST_LIMIT = 100000;

/**
 * The official instance's hard limit on unrevoked hosts. It lives in the database so a restart or a restore from the
 * six-hourly snapshot keeps it. It is added in place without raising PRAGMA user_version (the backup program and the
 * release smoke accept schema 2 only). The triggers make the limit only ever go up and keep the row once it exists,
 * so no code path can fall back to unlimited admission. A database with no row is a self-hosted relay: not enforced.
 */
export const CAPACITY_SQL = `
CREATE TABLE IF NOT EXISTS capacity (
 id INTEGER PRIMARY KEY CHECK(id = 1),
 hostLimit INTEGER NOT NULL CHECK(hostLimit BETWEEN 1 AND ${MAX_HOST_LIMIT}),
 updatedAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS capacity_changes (
 id INTEGER PRIMARY KEY,
 fromLimit INTEGER NOT NULL,
 toLimit INTEGER NOT NULL,
 createdAt TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS capacity_no_lower BEFORE UPDATE ON capacity
WHEN NEW.hostLimit < OLD.hostLimit OR NEW.id <> OLD.id
BEGIN SELECT RAISE(ABORT, 'capacity_lower'); END;
CREATE TRIGGER IF NOT EXISTS capacity_keep BEFORE DELETE ON capacity
BEGIN SELECT RAISE(ABORT, 'capacity_keep'); END;
`;

/** Runs inside the startup transaction: a table of the same name with other columns fails the whole upgrade. */
export function migrate(database: DatabaseSync) {
  database.exec(CAPACITY_SQL);
  database.prepare('SELECT id, hostLimit, updatedAt FROM capacity LIMIT 1').all();
  database.prepare('SELECT id, fromLimit, toLimit, createdAt FROM capacity_changes LIMIT 1').all();
}

/** undefined when the instance has no limit; throws when the table cannot be read, which callers treat as paused. */
export function read(db: DB | Tx) {
  const row = db.select({ limit: capacity.hostLimit }).from(capacity).where(eq(capacity.id, 1)).get();
  if (!row) return;
  const used = db.select({ n: count() }).from(hosts).where(isNull(hosts.revokedAt)).get()!.n;
  return { limit: row.limit, used };
}

const valid = (value: number) => Number.isInteger(value) && value >= 1 && value <= MAX_HOST_LIMIT;

export function seed(db: DB, limit: number, now: string) {
  if (!valid(limit)) throw new Error('capacity_invalid');
  db.insert(capacity).values({ id: 1, hostLimit: limit, updatedAt: now }).onConflictDoNothing().run();
}

/** Confirms one target. Repeating it, even after the limit moved, changes nothing; a different current value is a conflict. */
export function raise(tx: Tx, from: number, to: number, now: string) {
  if (!valid(from) || !valid(to) || to <= from) throw new Error('capacity_invalid');
  const current = read(tx);
  if (!current) throw new Error('capacity_not_enforced');
  if (current.limit === to) return { limit: to, changed: false };
  if (current.limit !== from) throw new Error('capacity_conflict');
  tx.update(capacity).set({ hostLimit: to, updatedAt: now }).where(eq(capacity.id, 1)).run();
  tx.insert(capacityChanges).values({ fromLimit: from, toLimit: to, createdAt: now }).run();
  return { limit: to, changed: true };
}
