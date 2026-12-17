// Q5: one Node process and one Bun process read and write the same database file at the same time,
// with the server's settings (WAL, busy_timeout 5000). Each does N write transactions, each followed by reads.
// Run both at once: node q5/concurrent.ts <db> <n> <startAtMs> & bun q5/concurrent.ts <db> <n> <startAtMs>
import { DatabaseSync } from 'node:sqlite';

const [path, nArg, startArg] = process.argv.slice(2);
if (!path) throw new Error('usage: concurrent.ts <db> <n> <startAtMs>');
const n = Number(nArg ?? 500);
const startAt = Number(startArg ?? Date.now());
const who = typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`;

const db = new DatabaseSync(path);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA busy_timeout = 5000');
db.exec(
  'CREATE TABLE IF NOT EXISTS q5_concurrency (id INTEGER PRIMARY KEY, who TEXT NOT NULL, n INTEGER NOT NULL, payload BLOB NOT NULL)',
);

while (Date.now() < startAt) {}

const insert = db.prepare('INSERT INTO q5_concurrency (who, n, payload) VALUES (?, ?, ?)');
const mine = db.prepare('SELECT count(*) AS c FROM q5_concurrency WHERE who = ?');
const all = db.prepare('SELECT count(*) AS c FROM q5_concurrency');
const heavy = db.prepare('SELECT count(*) AS c, max(length(payload)) AS m FROM session_events');
const payload = new Uint8Array(8192).fill(7);
const errors: string[] = [];
const waits: number[] = [];
let committed = 0;
const t0 = performance.now();
for (let i = 0; i < n; i++) {
  const s = performance.now();
  try {
    db.exec('BEGIN IMMEDIATE');
    insert.run(who, i, payload);
    db.exec('COMMIT');
    committed++;
  } catch (error) {
    errors.push(String(error));
    try {
      db.exec('ROLLBACK');
    } catch {}
  }
  waits.push(performance.now() - s);
  if ((mine.get(who) as { c: number }).c !== committed) errors.push(`read-own-writes mismatch at ${i}`);
  all.get();
  if (i % 50 === 0) heavy.get();
}
const total = performance.now() - t0;
waits.sort((a, b) => a - b);
console.log(
  JSON.stringify({
    who,
    n,
    committed,
    errors: errors.length,
    firstErrors: errors.slice(0, 3),
    totalMs: Math.round(total),
    writeMedianMs: +waits[Math.floor(n / 2)]!.toFixed(3),
    writeP99Ms: +waits[Math.floor(n * 0.99)]!.toFixed(3),
    writeMaxMs: +waits[n - 1]!.toFixed(3),
    integrity: db.prepare('pragma quick_check').get(),
  }),
);
db.close();
