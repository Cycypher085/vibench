// Q6: what one event costs when the sessions package stores it (one transaction per event, handleEvent),
// against the Dispatcher's durable append (fsync + F_FULLFSYNC per event). 200 events of 8 KiB, as the
// 2026-10-10 measurement did (private archive: 2026-10-10-non-claude-reliability-astra.md).
// Run: bun q6/bench.ts <mode> <dir> [count] [bytes]
//   mode: dispatcher | normal | full | full-fullfsync | off
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../../../../apps/server/src/db/client.ts';
import { createSessions, type SessionsDb, type SessionsHost } from '../../../../packages/sessions/src/index.ts';
import { FakeRunner, claude } from '../../../../packages/sessions/src/testing.ts';

const [mode, dir, countArg, bytesArg] = process.argv.slice(2);
if (!mode || !dir) throw new Error('usage: bench.ts <mode> <dir> [count] [bytes]');
const count = Number(countArg ?? 200);
const bytes = Number(bytesArg ?? 8192);
mkdirSync(dir, { recursive: true });
const text = 'x'.repeat(bytes);
const quiet = { info: () => {}, warn: console.warn, error: console.error } as never;

const stats = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const at = (p: number) => +s[Math.min(s.length - 1, Math.floor(s.length * p))]!.toFixed(3);
  return { median: at(0.5), p95: at(0.95), max: at(1), total: Math.round(xs.reduce((a, b) => a + b, 0)) };
};

async function dispatcher() {
  const { DiskEventStore } = await import('../../../../apps/dispatcher/src/event-store.ts');
  const store = new DiskEventStore(join(dir, 'events'), quiet);
  store.load();
  store.begin('s1', 1);
  const times: number[] = [];
  for (let seq = 1; seq <= count; seq++) {
    const event = {
      kind: 'event',
      sessionId: 's1',
      seq,
      name: 'session.message',
      ts: new Date().toISOString(),
      payload: claude.text(text).payload,
    } as never;
    const t = performance.now();
    store.append(event);
    times.push(performance.now() - t);
  }
  return { append: stats(times) };
}

async function sessions() {
  const db = openDatabase(join(dir, 'bench.sqlite'), { backup: false, logger: quiet });
  const client = (db as unknown as { $client: DatabaseSync }).$client;
  if (mode === 'normal') client.exec('PRAGMA synchronous = NORMAL');
  if (mode === 'full' || mode === 'full-fullfsync') client.exec('PRAGMA synchronous = FULL');
  if (mode === 'off') client.exec('PRAGMA synchronous = OFF');
  if (mode === 'full-fullfsync') {
    client.exec('PRAGMA fullfsync = ON');
    client.exec('PRAGMA checkpoint_fullfsync = ON');
  }
  const pragmas = {
    synchronous: (client.prepare('PRAGMA synchronous').get() as { synchronous: number }).synchronous,
    fullfsync: (client.prepare('PRAGMA fullfsync').get() as { fullfsync: number }).fullfsync,
  };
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
  const sdb = host.db;
  sessions.onEvent('u', (event) => {
    sdb.transaction((tx) => {
      sessions.consume(tx, event.id);
    });
  });
  const device = runner.device('mac');
  device.connect(sessions);
  const settle = async () => {
    for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => setImmediate(resolve));
  };
  const id = sdb.transaction((tx) =>
    sessions.open(tx, { owner: 'u', deviceId: 'mac', cwd: '/tmp/work', agent: 'claude' }),
  );
  await settle();
  device.emit(id, claude.started());
  await settle();
  const handle: number[] = [];
  const withDelivery: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = performance.now();
    device.emit(id, claude.text(text)); // handleEvent: one transaction, synchronous
    handle.push(performance.now() - t);
    await settle(); // what the commit schedules: delivery to the owner, its consume transaction
    withDelivery.push(performance.now() - t);
  }
  const stored = (client.prepare('select count(*) as n from as_events').get() as { n: number }).n;
  sessions.close();
  client.close();
  return { pragmas, stored, handleEvent: stats(handle), withDelivery: stats(withDelivery) };
}

const runtime = typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`;
const result = mode === 'dispatcher' ? await dispatcher() : await sessions();
console.log(JSON.stringify({ runtime, mode, count, bytes, ...result }));
