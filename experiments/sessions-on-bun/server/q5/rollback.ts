// Q5, the rollback path: a database that Bun (system SQLite) has migrated and written to is opened by
// Node with its own SQLite, through the server's openDatabase (nothing pending), read, then checked.
// Run with the old package's Node: ~/.vibench/current/node/bin/node q5/rollback.ts <db written by bun>
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../../../../apps/server/src/db/client.ts';

const path = process.argv[2];
if (!path) throw new Error('usage: rollback.ts <db>');
const runtime = typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`;
const quiet = { info: () => {}, warn: console.warn, error: console.error } as never;

const db = openDatabase(path, { backup: true, logger: quiet });
const client = (db as unknown as { $client: DatabaseSync }).$client;
const version = (client.prepare('select sqlite_version() as v').get() as { v: string }).v;
const bunRows = client.prepare("select count(*) as n from q5_concurrency where who like 'bun%'").get();
const lastBunRow = client
  .prepare("select length(payload) as len from q5_concurrency where who like 'bun%' order by id desc limit 1")
  .get();
const issues = client.prepare('select count(*) as n from issues').get();
// write once more with node, as the old version would after a rollback
client.exec('BEGIN IMMEDIATE');
client.prepare("insert into q5_concurrency (who, n, payload) values ('node-after-rollback', 0, x'00')").run();
client.exec('COMMIT');
client.close();
console.log(JSON.stringify({ runtime, sqlite: version, openedWithOpenDatabase: true, bunRows, lastBunRow, issues }));
