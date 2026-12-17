// Q8: verification-remove.test.ts builds a template database, closes it and copies the main file only.
// Under Bun five of its cases then fail on FOREIGN KEY: are the template's rows still in the -wal after close()?
// Run: node q8/close-copy.ts <dir> ; bun q8/close-copy.ts <dir>
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dir = process.argv[2];
if (!dir) throw new Error('usage: close-copy.ts <dir>');
const runtime = typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`;
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });

function trial(label: string, prepareBeforeClose: boolean, checkpoint: boolean, execOnly = false) {
  const path = join(dir, `${label}.sqlite`);
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)');
  if (execOnly) for (let i = 0; i < 100; i++) db.exec(`INSERT INTO t (v) VALUES ('${'x'.repeat(100)}')`);
  else {
    const insert = db.prepare('INSERT INTO t (v) VALUES (?)');
    for (let i = 0; i < 100; i++) insert.run('x'.repeat(100));
  }
  if (prepareBeforeClose) db.prepare('SELECT count(*) FROM t').get(); // a statement left un-finalized
  if (checkpoint) db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  db.close();
  const walAfterClose = existsSync(`${path}-wal`) ? statSync(`${path}-wal`).size : null;
  const copy = join(dir, `${label}-copy.sqlite`);
  copyFileSync(path, copy);
  const reopened = new DatabaseSync(copy);
  let rows: number | string | undefined;
  try {
    rows = (reopened.prepare('SELECT count(*) AS n FROM t').get() as { n: number } | undefined)?.n;
  } catch (error) {
    rows = String(error);
  }
  reopened.close();
  return { label, walAfterClose, rowsInCopiedMainFile: rows };
}

async function bunNative(label: string) {
  const { Database } = await import('bun:sqlite');
  const path = join(dir, `${label}.sqlite`);
  const db = new Database(path);
  db.run('PRAGMA journal_mode = WAL');
  db.run('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)');
  for (let i = 0; i < 100; i++) db.run('INSERT INTO t (v) VALUES (?)', ['x'.repeat(100)]);
  db.close();
  const walAfterClose = existsSync(`${path}-wal`) ? statSync(`${path}-wal`).size : null;
  const copy = join(dir, `${label}-copy.sqlite`);
  copyFileSync(path, copy);
  const reopened = new Database(copy);
  let rows: unknown;
  try {
    rows = (reopened.query('SELECT count(*) AS n FROM t').get() as { n: number }).n;
  } catch (error) {
    rows = String(error);
  }
  reopened.close();
  return { label, walAfterClose, rowsInCopiedMainFile: rows };
}

const results = [];
for (const [label, prepared, checkpoint] of [
  ['plain', false, false],
  ['with-statements', true, false],
  ['checkpoint-before-close', true, true],
] as const) {
  try {
    results.push(trial(label, prepared, checkpoint));
  } catch (error) {
    results.push({ label, error: String(error) });
  }
}
results.push(trial('exec-only-no-statements', false, false, true));
if (typeof Bun !== 'undefined') results.push(await bunNative('bun-sqlite-native'));
console.log(JSON.stringify({ runtime, results }));
