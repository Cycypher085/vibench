// Q5: run the server's full migration chain (apps/server/src/db/client.ts openDatabase) on a database file,
// in whichever runtime runs this script, then report schema, row counts and integrity.
// Run: node q5/migrate.ts <db path> [--backup] ; bun q5/migrate.ts <db path> [--backup]
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../../../../apps/server/src/db/client.ts';

const path = process.argv[2];
if (!path) throw new Error('usage: migrate.ts <db path> [--backup]');
const runtime = typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`;
const quiet = { info: () => {}, warn: console.warn, error: console.error, child: () => quiet } as never;

const t0 = performance.now();
const db = openDatabase(path, { backup: process.argv.includes('--backup'), logger: quiet });
const ms = performance.now() - t0;
// drizzle's node-sqlite session keeps the client on $client
(db as unknown as { $client: DatabaseSync }).$client.close();

const client = new DatabaseSync(path);
const version = (client.prepare('select sqlite_version() as v').get() as { v: string }).v;
const migrations = (client.prepare('select count(*) as n from __drizzle_migrations').get() as { n: number }).n;
const integrity = client.prepare('pragma integrity_check').all();
const fk = client.prepare('pragma foreign_key_check').all();
const tables = client
  .prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name")
  .all() as { name: string }[];
const counts = Object.fromEntries(
  tables.map(({ name }) => [name, (client.prepare(`select count(*) as n from "${name}"`).get() as { n: number }).n]),
);
client.close();
console.log(
  JSON.stringify({
    runtime,
    sqlite: version,
    path,
    migrateMs: Math.round(ms),
    migrations,
    integrity,
    foreignKeyProblems: fk.length,
    counts,
  }),
);
