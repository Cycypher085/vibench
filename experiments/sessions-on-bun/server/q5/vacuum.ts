// Q5: VACUUM INTO (the server's pre-migration backup and the admin snapshots) timed in this runtime,
// then the copy checked the way client.ts checks it (integrity_check, rows per table).
// Run: bun q5/vacuum.ts <db> <out> ; node q5/vacuum.ts <db> <out>
import { statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const [path, out] = process.argv.slice(2);
if (!path || !out) throw new Error('usage: vacuum.ts <db> <out>');
const runtime = typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`;

const counts = (db: DatabaseSync) =>
  Object.fromEntries(
    (
      db.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%'").all() as {
        name: string;
      }[]
    ).map(({ name }) => [name, (db.prepare(`select count(*) as n from "${name}"`).get() as { n: number }).n]),
  );

const source = new DatabaseSync(path);
source.exec('PRAGMA busy_timeout = 5000');
const version = (source.prepare('select sqlite_version() as v').get() as { v: string }).v;
const t0 = performance.now();
source.prepare('VACUUM INTO ?').run(out);
const vacuumMs = performance.now() - t0;
const before = counts(source);
source.close();

const copy = new DatabaseSync(out);
const t1 = performance.now();
const integrity = copy.prepare('pragma integrity_check').all();
const integrityMs = performance.now() - t1;
const after = counts(copy);
copy.close();
console.log(
  JSON.stringify({
    runtime,
    sqlite: version,
    path,
    bytes: statSync(out).size,
    vacuumMs: Math.round(vacuumMs),
    integrityMs: Math.round(integrityMs),
    integrity,
    countsEqual: JSON.stringify(before) === JSON.stringify(after),
  }),
);
