// Q6: WAL + synchronous NORMAL, SIGKILL in the middle of writing. Does a transaction that committed survive
// the process being killed? The writer stores events through the sessions package (handleEvent) and, after
// each returns, writes the seq to stdout with writeSync (in the kernel's pipe before the next event starts).
// The parent kills it at a random moment, reopens the database and checks every reported seq is there.
// Run: bun q6/kill.ts <dir> [rounds]
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../../../../apps/server/src/db/client.ts';
import { createSessions, type SessionsDb, type SessionsHost } from '../../../../packages/sessions/src/index.ts';
import { FakeRunner, claude } from '../../../../packages/sessions/src/testing.ts';

const quiet = { info: () => {}, warn: () => {}, error: console.error } as never;

async function writer(path: string) {
  const db = openDatabase(path, { backup: false, logger: quiet });
  const client = (db as unknown as { $client: DatabaseSync }).$client;
  client.exec('PRAGMA synchronous = NORMAL');
  const runner = new FakeRunner();
  let ids = 0;
  let uuids = 0;
  const host: SessionsHost = {
    db: db as unknown as SessionsDb,
    now: () => new Date(),
    newId: () => `as_${++ids}`,
    newUuid: () => `00000000-0000-4000-8000-${String(++uuids).padStart(12, '0')}`,
    secret: 'bench',
    runner,
    serverUrl: () => 'http://127.0.0.1:1',
    claudeBlocked: () => false,
    recordQuota: () => {},
    declineRequest: () => ({ behavior: 'deny', message: 'no' }),
    codexDeclined: () => 'declined',
  };
  const sessions = createSessions(host);
  const device = runner.device('mac');
  device.connect(sessions);
  const settle = async () => {
    for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => setImmediate(resolve));
  };
  const id = host.db.transaction((tx) =>
    sessions.open(tx, { owner: 'u', deviceId: 'mac', cwd: '/tmp/w', agent: 'claude' }),
  );
  await settle();
  device.emit(id, claude.started());
  writeSync(1, `session ${id}\n`);
  const text = 'y'.repeat(8192);
  for (;;) {
    const event = device.emit(id, claude.text(text));
    writeSync(1, `committed ${event.seq}\n`);
    await settle();
  }
}

async function parent(dir: string, rounds: number) {
  mkdirSync(dir, { recursive: true });
  const results = [];
  for (let round = 0; round < rounds; round++) {
    const path = join(dir, `kill-${round}.sqlite`);
    for (const suffix of ['', '-wal', '-shm']) rmSync(path + suffix, { force: true });
    const child = spawn(process.execPath, [import.meta.filename, '--writer', path], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let out = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    const killAfter = 300 + Math.floor(Math.random() * 1200);
    await new Promise((resolve) => setTimeout(resolve, killAfter));
    child.kill('SIGKILL');
    await new Promise((resolve) => child.on('exit', resolve));
    const reported = [...out.matchAll(/committed (\d+)/g)].map((m) => Number(m[1]));
    const session = /session (\S+)/.exec(out)?.[1];
    const lastReported = reported.at(-1) ?? 0;
    const reopened = new DatabaseSync(path);
    const stored = reopened
      .prepare('select max(seq) as max, count(*) as n from as_events where session_id = ?')
      .get(session ?? '') as {
      max: number | null;
      n: number;
    };
    const integrity = (reopened.prepare('pragma integrity_check').get() as { integrity_check: string }).integrity_check;
    reopened.close();
    const lost = lastReported > (stored.max ?? 0);
    results.push({ round, killAfter, lastReported, storedMax: stored.max, storedRows: stored.n, lost, integrity });
    for (const suffix of ['', '-wal', '-shm']) rmSync(path + suffix, { force: true });
  }
  const runtime = typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`;
  console.log(JSON.stringify({ runtime, rounds, anyLost: results.some((r) => r.lost), results }, null, 1));
}

if (process.argv[2] === '--writer') await writer(process.argv[3]!);
else await parent(process.argv[2] ?? 'kill-out', Number(process.argv[3] ?? 20));
