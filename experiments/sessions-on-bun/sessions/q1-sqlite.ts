// Q1: does the sessions package run on Bun unchanged, and with which of Bun's two SQLite bindings?
// For each binding: build the tables, check drizzle's transactions (commit, rollback, nested savepoint),
// then createSessions, open a session, send an input, feed a claude turn and read items and events.
// Run: bun q1-sqlite.ts [node|bun ...]   (also runs on node 24 for the node binding, as a baseline)
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from '../../../packages/sessions/node_modules/drizzle-orm/index.js';
import { claude, FakeRunner } from '../../../packages/sessions/src/testing.ts';
import { openDb, type SqliteKind } from './lib/db.ts';
import { DEVICE, hostOn, OWNER } from './lib/host.ts';
import { EVIDENCE, runtime } from './lib/paths.ts';

interface Check {
  name: string;
  ok: boolean;
  detail?: unknown;
}

async function transactions(kind: SqliteKind): Promise<Check[]> {
  const opened = await openDb(kind);
  const { db } = opened;
  opened.exec('CREATE TABLE t (x INTEGER)');
  const count = () => Number(opened.get('SELECT count(*) AS n FROM t')!.n);
  const checks: Check[] = [];

  db.transaction((tx) => {
    tx.run(sql`INSERT INTO t VALUES (1)`);
  });
  checks.push({ name: 'commit', ok: count() === 1 });

  try {
    db.transaction((tx) => {
      tx.run(sql`INSERT INTO t VALUES (2)`);
      throw new Error('boom');
    });
  } catch {}
  checks.push({ name: 'rollback on throw', ok: count() === 1 });

  db.transaction((tx) => {
    tx.run(sql`INSERT INTO t VALUES (3)`);
    try {
      tx.transaction((savepoint) => {
        savepoint.run(sql`INSERT INTO t VALUES (4)`);
        throw new Error('inner');
      });
    } catch {}
    tx.transaction((savepoint) => {
      savepoint.run(sql`INSERT INTO t VALUES (5)`);
    });
  });
  const rows = (opened.get('SELECT group_concat(x) AS xs FROM (SELECT x FROM t ORDER BY x)')!.xs as string) ?? '';
  checks.push({
    name: 'nested savepoint: inner rollback, sibling commit, outer commit',
    ok: rows === '1,3,5',
    detail: rows,
  });

  try {
    db.transaction((tx) => {
      tx.transaction((savepoint) => {
        savepoint.run(sql`INSERT INTO t VALUES (6)`);
      });
      throw new Error('outer');
    });
  } catch {}
  checks.push({ name: 'outer rollback undoes a committed savepoint', ok: count() === 3 });

  // Returning values through a transaction (the package does this everywhere).
  const back = db.transaction((tx) => tx.all(sql`SELECT x FROM t ORDER BY x`) as { x: number }[]);
  checks.push({
    name: 'transaction returns its value',
    ok: back.map((row) => row.x).join(',') === '1,3,5',
    detail: back,
  });

  // An async callback: drizzle's sync session should refuse or the package's rule (K11) is what keeps it out.
  let asyncOutcome = 'no error';
  try {
    await db.transaction(async (tx) => {
      tx.run(sql`INSERT INTO t VALUES (7)`);
    });
  } catch (error) {
    asyncOutcome = String(error);
  }
  checks.push({ name: 'async callback (informational)', ok: true, detail: { asyncOutcome, rowCommitted: count() === 4 } });
  opened.close();
  return checks;
}

async function sessionTurn(kind: SqliteKind): Promise<Check[]> {
  const opened = await openDb(kind);
  const runner = new FakeRunner();
  const h = hostOn(opened, runner);
  const device = runner.device(DEVICE);
  device.connect(h.sessions);
  const checks: Check[] = [];

  const sessionId = opened.db.transaction((tx) =>
    h.sessions.open(tx, { owner: OWNER, deviceId: DEVICE, cwd: '/tmp/work', agent: 'claude' }),
  );
  await h.settle();
  checks.push({ name: 'open → start command', ok: runner.of('start', sessionId).length === 1 });
  device.emit(sessionId, claude.started());
  await h.settle();

  const itemId = opened.db.transaction((tx) => h.sessions.send(tx, sessionId, 'hello on bun'));
  await h.settle();
  const inputId = runner.inputId(sessionId, 'hello on bun');
  device.emitAll(
    sessionId,
    claude.turn({
      inputs: [inputId],
      talk: ['thinking'],
      tools: [{ id: 'tool-1', name: 'Bash', input: { command: 'date' }, result: 'Mon' }],
      reply: 'done',
    }),
  );
  await h.settle();
  await h.tick(5_000);

  const state = h.sessions.get(sessionId);
  const items = h.sessions.items(sessionId);
  const kinds = h.taken.map((event) => event.kind);
  checks.push({
    name: 'input delivered in turn 1',
    ok: h.sessions.input(sessionId, itemId)?.delivery === 'delivered' && h.sessions.input(sessionId, itemId)?.turn === 1,
    detail: h.sessions.input(sessionId, itemId),
  });
  checks.push({ name: 'turn_ended taken', ok: kinds.includes('turn_ended'), detail: kinds });
  checks.push({
    name: 'items written and read',
    ok: items.items.length > 0,
    detail: items.items.map((item) => (item as { kind: string }).kind),
  });
  checks.push({ name: 'session state', ok: state !== undefined, detail: state && { status: state.status } });
  checks.push({ name: 'no logged errors', ok: h.errors.length === 0, detail: h.errors });

  // Stop, then a restart on the same database (closes, recovers).
  opened.db.transaction((tx) => h.sessions.stop(tx, sessionId));
  await h.settle();
  device.emit(sessionId, claude.ended('stopped'));
  await h.settle();
  checks.push({
    name: 'stop → ended',
    ok: h.sessions.get(sessionId)?.status === 'ended',
    detail: h.sessions.get(sessionId)?.status,
  });
  h.sessions.close();
  opened.close();
  return checks;
}

const kinds = (process.argv.slice(2) as SqliteKind[]).filter((kind) => kind === 'node' || kind === 'bun');
const run = kinds.length ? kinds : (['node', 'bun'] as SqliteKind[]);
const report: Record<string, unknown> = { runtime, at: new Date().toISOString() };
let failed = 0;
for (const kind of run) {
  const results: Record<string, Check[] | string> = {};
  for (const [label, fn] of [
    ['transactions', transactions],
    ['session turn', sessionTurn],
  ] as const) {
    try {
      results[label] = await fn(kind);
    } catch (error) {
      results[label] = `THREW: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`;
    }
  }
  report[kind] = results;
  console.log(
    `\n== ${runtime} · ${kind === 'node' ? 'node:sqlite + drizzle-orm/node-sqlite' : 'bun:sqlite + drizzle-orm/bun-sqlite'}`,
  );
  for (const [label, checks] of Object.entries(results)) {
    if (typeof checks === 'string') {
      failed++;
      console.log(`  ${label}: ${checks}`);
      continue;
    }
    for (const check of checks) {
      if (!check.ok) failed++;
      console.log(
        `  ${check.ok ? 'ok  ' : 'FAIL'} ${label} · ${check.name}${check.detail === undefined ? '' : ` — ${JSON.stringify(check.detail)}`}`,
      );
    }
  }
}
mkdirSync(join(EVIDENCE, 'q1'), { recursive: true });
const file = join(EVIDENCE, 'q1', `${runtime.split(' ')[0]}-${run.join('-')}.json`);
writeFileSync(file, JSON.stringify(report, null, 1));
console.log(`\n${failed} failed · ${file}`);
process.exitCode = failed ? 1 : 0;
