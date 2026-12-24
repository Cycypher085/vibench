import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { describe, expect, it } from '@vibench/test-kit';
import { DEVICE_MIGRATIONS, DEVICE_TRIGGER_NAMES, markBoot, type SessionsDb } from '../src/index.ts';
import { MODULE_PATH, readMigrations, renderModule } from '../scripts/device-migrations.ts';
import { claude } from '../src/testing.ts';
import { turn } from './support/flow.ts';
import { deviceDb, upgradedDeviceDb } from './support/db.ts';
import { DEVICE, openSession, rig } from './support/host.ts';

// The device store (kb/plans/2026-12-07-runtime-layering/sessions-on-device.md「数据变动」, step 5): its
// migrations make what the tests make, the generated module is drizzle/'s, every outbox event has its own uid,
// and markBoot keeps the change number of the first open that was not reconciled yet.

type Master = { type: string; name: string; tbl_name: string; sql: string | null };

function master(client: DatabaseSync): Master[] {
  return client
    .prepare("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name")
    .all() as Master[];
}

/**
 * A table's CREATE text with the layout taken out: SQLite's ALTER TABLE ADD COLUMN puts the new column's text
 * after the last one on the same line (", `x` text)"), while drizzle-kit lays a new table out one column to a line.
 * Same columns in the same order with the same types and defaults give the same text otherwise.
 */
function plain(rows: Master[]): Master[] {
  return rows.map((row) =>
    row.type === 'table' ? { ...row, sql: row.sql!.replace(/\s*([(),])\s*/g, '$1').replace(/\s+/g, ' ') } : row,
  );
}

function migrated(): DatabaseSync {
  const client = new DatabaseSync(':memory:');
  for (const migration of DEVICE_MIGRATIONS) for (const statement of migration.statements) client.exec(statement);
  return client;
}

describe('the device store’s migrations', () => {
  it('an empty store migrated has the tables, indexes and triggers the tests make, one by one', async () => {
    const made = master((await deviceDb()).client);
    expect(made.filter((row) => row.type === 'trigger')).toHaveLength(DEVICE_TRIGGER_NAMES.length);
    expect(plain(master(migrated()))).toEqual(plain(made));
  });

  it('have every trigger, by the names the store checks', () => {
    const triggers = master(migrated())
      .filter((row) => row.type === 'trigger')
      .map((row) => row.name);
    expect(triggers.sort()).toEqual([...DEVICE_TRIGGER_NAMES].sort());
    expect(DEVICE_TRIGGER_NAMES).toEqual([
      'as_sessions_sync',
      'as_sessions_change',
      'as_items_insert_change',
      'as_items_update_change',
      'as_outbox_uid_insert',
    ]);
  });

  it('the generated module is what drizzle/ has', () => {
    expect(readFileSync(MODULE_PATH, 'utf8')).toBe(renderModule(readMigrations()));
    expect(DEVICE_MIGRATIONS.map((migration) => migration.name)).toEqual(readMigrations().map((m) => m.name));
  });

  it('a part of a migration that is only comments is no statement (review S2: bun:sqlite will not run an empty one)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'device-migrations-'));
    try {
      mkdirSync(join(dir, '0001_x'));
      writeFileSync(
        join(dir, '0001_x', 'migration.sql'),
        'CREATE TABLE a (x integer);--> statement-breakpoint\n-- only a note\n  \n--> statement-breakpoint\n-- a note on b\nCREATE TABLE b (y integer);\n',
      );
      expect(readMigrations(dir)).toEqual([
        { name: '0001_x', statements: ['CREATE TABLE a (x integer);', '-- a note on b\nCREATE TABLE b (y integer);'] },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('have no foreign key (K19)', () => {
    expect(DEVICE_MIGRATIONS.flatMap((migration) => migration.statements).join('\n')).not.toMatch(/REFERENCES/i);
  });
});

describe('a store of the fifth period, migrated to the sixth', () => {
  const one = (client: DatabaseSync, sql: string) => client.prepare(sql).get() as Record<string, unknown>;

  it('keeps every row, and the new columns read as their defaults (release without a cause is an idle one)', () => {
    const { client } = upgradedDeviceDb();
    expect(one(client, "SELECT * FROM as_sessions WHERE id = 'as_old'")).toMatchObject({
      status: 'running',
      cwd: '/tmp/old',
      release: '{"at":"2026-12-01T10:00:00.000Z","runSeq":1}',
      // The session's policy is the default one, compacting and the rest are empty.
      policy: '{"afterHalt":"resume","tasks":null}',
      compacting: null,
      background_wait_since: null,
      background_stop: null,
      observed_model: null,
      observed_effort: null,
      retrying: null,
    });
    expect(one(client, "SELECT * FROM as_secrets WHERE session_id = 'as_old'")).toEqual({
      session_id: 'as_old',
      credential: 'mcp-secret',
      cli: null,
    });
    expect(one(client, "SELECT * FROM as_sync WHERE session_id = 'as_old'")).toMatchObject({
      change_seq: 2,
      detached: 0,
      detached_at: null,
    });
    expect(one(client, "SELECT value FROM as_meta WHERE key = 'store_id'")).toEqual({ value: 'store-1' });
    expect(one(client, "SELECT count(*) AS n FROM as_items WHERE session_id = 'as_old'")).toEqual({ n: 1 });
  });

  it('has its triggers still, and they fire: a change to the old session counts and is listed', () => {
    const { client } = upgradedDeviceDb();
    const names = master(client)
      .filter((row) => row.type === 'trigger')
      .map((row) => row.name);
    expect(names.sort()).toEqual([...DEVICE_TRIGGER_NAMES].sort());
    client.exec("UPDATE as_sessions SET observed_model = 'claude-x' WHERE id = 'as_old'");
    client.exec("INSERT INTO as_items (session_id, kind, data, created_at, updated_at) VALUES ('as_old', 'x', '{}', 'a', 'a')");
    expect(one(client, "SELECT change_seq FROM as_sync WHERE session_id = 'as_old'")).toEqual({ change_seq: 4 });
    expect(
      client.prepare("SELECT item_id, rev FROM as_changes WHERE session_id = 'as_old' ORDER BY item_id").all(),
    ).toEqual([
      { item_id: 0, rev: 3 },
      { item_id: 1, rev: 2 },
      { item_id: 2, rev: 4 },
    ]);
  });

  it('is the store the tests make: the same columns, in the same order, and the same indexes and triggers', async () => {
    const shape = (client: DatabaseSync) =>
      Object.fromEntries(
        (
          client
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
            .all() as { name: string }[]
        ).map(({ name }) => [name, client.prepare(`PRAGMA table_xinfo(${name})`).all()]),
      );
    const made = (await deviceDb()).client;
    const upgraded = upgradedDeviceDb().client;
    expect(shape(upgraded)).toEqual(shape(made));
    const rest = (client: DatabaseSync) => master(client).filter((row) => row.type !== 'table');
    expect(rest(upgraded)).toEqual(rest(made));
  });
});

describe('the triggers', () => {
  it('a session’s row and items each take the next change number; as_changes keeps the last of each row', async () => {
    const r = await rig();
    const id = openSession(r);
    const sync = () =>
      r.client.prepare('SELECT * FROM as_sync WHERE session_id = ?').get(id) as Record<string, unknown>;
    expect(sync()).toMatchObject({ change_seq: 1, acked_seq: 0, boot_seq: null, detached: 0 });
    await r.settle();
    await r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    await turn(r, id, 'hello');
    const changes = r.client
      .prepare('SELECT item_id, rev FROM as_changes WHERE session_id = ? ORDER BY rev')
      .all(id) as { item_id: number; rev: number }[];
    const seq = sync().change_seq as number;
    // One row per changed row, the last change of each; the newest is the change number.
    expect(new Set(changes.map((row) => row.item_id)).size).toBe(changes.length);
    expect(changes.at(-1)!.rev).toBe(seq);
    expect(changes.map((row) => row.item_id)).toContain(0);
    const items = r.client.prepare('SELECT id FROM as_items WHERE session_id = ?').all(id) as { id: number }[];
    expect(
      changes
        .map((row) => row.item_id)
        .filter((item) => item !== 0)
        .sort((a, b) => a - b),
    ).toEqual(items.map((item) => item.id).sort((a, b) => a - b));
  });

  it('every outbox row has a uid, and no two the same', async () => {
    const r = await rig();
    const ids = [openSession(r), openSession(r)];
    await r.settle();
    for (const id of ids) {
      r.runner.device(DEVICE).emit(id, claude.started());
      await r.settle();
      await turn(r, id, 'one');
      await turn(r, id, 'two');
    }
    const rows = r.client
      .prepare('SELECT o.id, u.uid FROM as_outbox o LEFT JOIN as_outbox_uid u ON u.outbox_id = o.id')
      .all() as { id: number; uid: string | null }[];
    expect(rows.length).toBeGreaterThan(4);
    for (const row of rows) expect(row.uid).toMatch(/^[0-9a-f]{32}$/);
    expect(new Set(rows.map((row) => row.uid)).size).toBe(rows.length);
  });
});

describe('markBoot', () => {
  const boot = (client: DatabaseSync) =>
    Object.fromEntries(
      (
        client.prepare('SELECT session_id, boot_seq FROM as_sync ORDER BY session_id').all() as {
          session_id: string;
          boot_seq: number | null;
        }[]
      ).map((row) => [row.session_id, row.boot_seq]),
    );
  const db = (client: DatabaseSync) => drizzle({ client }) as unknown as SessionsDb;

  it('fills the empty rows with their change number; a second open keeps the first one’s; a session made after has none', async () => {
    const r = await rig();
    const a = openSession(r);
    const b = openSession(r);
    await r.settle();
    r.runner.device(DEVICE).emit(a, claude.started());
    await r.settle();
    const seqOf = (id: string) =>
      (r.client.prepare('SELECT change_seq FROM as_sync WHERE session_id = ?').get(id) as { change_seq: number })
        .change_seq;
    const first = { [a]: seqOf(a), [b]: seqOf(b) };
    markBoot(db(r.client));
    expect(boot(r.client)).toEqual(first);
    // More changes, then the store is opened again without a reconciliation in between.
    await turn(r, a, 'more');
    expect(seqOf(a)).toBeGreaterThan(first[a]!);
    markBoot(db(r.client));
    expect(boot(r.client)).toEqual(first);
    // Reconciled (step 6 clears it): the next open marks it again.
    r.client.prepare('UPDATE as_sync SET boot_seq = NULL WHERE session_id = ?').run(a);
    const c = openSession(r);
    expect(boot(r.client)[c]).toBeNull();
    markBoot(db(r.client));
    expect(boot(r.client)).toEqual({ ...first, [a]: seqOf(a), [c]: seqOf(c) });
  });
});
