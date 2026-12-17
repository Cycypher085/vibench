/**
 * Rehearses the pending migrations on a copy of a database, never on the database itself: copies it with
 * `VACUUM INTO` from a read-only connection, opens the copy as the Server does (backup, migrations, the checks of
 * migrateSafely, the startup VACUUM), and prints what changed: the time, the sizes, the rows each migration's
 * `vibench:logs` statements changed, `foreign_key_check`, `integrity_check` and the row count of every table.
 * 第 6 期 B9（issue-on-sessions.md「每步的交付和验」B9）; B12 runs it again on live.
 *
 *   pnpm migration:drill <database> <directory for the copy>
 */
import { mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../db/client.ts';
import type { Logger } from '../logger.ts';

type Rows = Record<string, number>;

function rowCounts(path: string): Rows {
  const db = new DatabaseSync(path, { readOnly: true });
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((row) => String(row.name));
  const rows = Object.fromEntries(
    tables.map((t) => [t, Number(db.prepare(`SELECT count(*) AS n FROM "${t}"`).get()!.n)]),
  );
  db.close();
  return rows;
}

function copyOf(source: string, directory: string): string {
  mkdirSync(directory, { recursive: true });
  const copy = join(resolve(directory), `drill-${new Date().toISOString().replace(/[:.]/g, '')}.sqlite`);
  const db = new DatabaseSync(resolve(source), { readOnly: true });
  db.prepare('VACUUM INTO ?').run(copy);
  db.close();
  return copy;
}

function main(): void {
  const [source, directory] = process.argv.slice(2);
  if (!source || !directory) {
    console.error('usage: pnpm migration:drill <database> <directory for the copy>');
    process.exit(2);
  }
  const copy = copyOf(source, directory);
  console.log(`copy: ${copy} (${statSync(copy).size} bytes)`);
  const before = rowCounts(copy);
  const print = (level: string) => (message: string, fields?: unknown) =>
    console.log(`${level}: ${message} ${JSON.stringify(fields ?? {})}`);
  const logger: Logger = { info: print('info'), warn: print('warn'), error: print('error') };
  const started = Date.now();
  const db = openDatabase(copy, { logger });
  console.log(`opened in ${Date.now() - started} ms`);
  const client = db.$client;
  console.log(`foreign_key_check: ${JSON.stringify(client.prepare('PRAGMA foreign_key_check').all())}`);
  console.log(`integrity_check: ${JSON.stringify(client.prepare('PRAGMA integrity_check').all())}`);
  client.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  client.close();
  console.log(`size after: ${statSync(copy).size} bytes`);
  const after = rowCounts(copy);
  for (const table of new Set([...Object.keys(before), ...Object.keys(after)]))
    if (before[table] !== after[table]) console.log(`rows ${table}: ${before[table] ?? '-'} -> ${after[table] ?? '-'}`);
}

main();
