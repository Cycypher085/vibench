import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/payload/sqlite';
import * as schema from '../../src/schema.ts';
import * as deviceSchema from '../../src/device/schema.ts';
import type { SessionsDb } from '../../src/host.ts';
import { DEVICE_MIGRATIONS } from '../../src/device/migrations.ts';

// The package's tables for its tests, made from its own schema (K23: no second hand-written copy).
// The host's migrations are checked against the same schema on the server's side.

let ddl: Promise<string[]> | undefined;
let deviceDdl: Promise<string[]> | undefined;

/** CREATE statements of the package's tables, as drizzle-kit writes them for an empty database. */
export function schemaStatements(): Promise<string[]> {
  ddl ??= (async () => generateMigration(await generateDrizzleJson({}), await generateDrizzleJson({ ...schema })))();
  return ddl;
}

export interface TestDb {
  db: SessionsDb;
  client: DatabaseSync;
}

/**
 * A copy of a database as it is now, in memory (a store that goes back in time is a copy of an earlier one). Not a
 * file: each commit would wait for the disk, and a busy disk makes the tests that write on copies time out.
 */
export function copyOf(store: TestDb): TestDb {
  const client = new DatabaseSync(':memory:');
  client.deserialize(store.client.serialize());
  return { db: drizzle({ client }) as unknown as SessionsDb, client };
}

/** A fresh in-memory database with the package's tables. */
export async function memoryDb(): Promise<TestDb> {
  const client = new DatabaseSync(':memory:');
  client.exec('PRAGMA foreign_keys = ON');
  for (const statement of await schemaStatements()) client.exec(statement);
  return { db: drizzle({ client }) as unknown as SessionsDb, client };
}

/**
 * CREATE statements of the device store (sessions-on-device.md「数据变动」): the package's tables and the
 * device's own, made from the two schemas, then the triggers. The device's migrations must make the same.
 */
function deviceStatements(): Promise<string[]> {
  deviceDdl ??= (async () => [
    ...(await generateMigration(await generateDrizzleJson({}), await generateDrizzleJson({ ...schema, ...deviceSchema }))),
    ...deviceSchema.DEVICE_TRIGGERS,
  ])();
  return deviceDdl;
}

/** A fresh in-memory device store: where the package runs from phase 5 on. */
export async function deviceDb(): Promise<TestDb> {
  const client = new DatabaseSync(':memory:');
  client.exec('PRAGMA foreign_keys = ON');
  for (const statement of await deviceStatements()) client.exec(statement);
  return { db: drizzle({ client }) as unknown as SessionsDb, client };
}

/** Rows as a store of the fifth period holds them: one session (not ended, a release mark without cause), an item, the side rows. */
const FIFTH_PERIOD_ROWS = [
  `INSERT INTO as_sessions (id, owner, device_id, cwd, agent, launch, observe_git, status, release, created_at, updated_at)
   VALUES ('as_old', 'u', 'mac', '/tmp/old', 'claude', '{"interactive":false}', 1, 'running', '{"at":"2026-12-01T10:00:00.000Z","runSeq":1}', '2026-12-01T09:00:00.000Z', '2026-12-01T09:30:00.000Z')`,
  `INSERT INTO as_items (session_id, kind, data, created_at, updated_at)
   VALUES ('as_old', 'assistant_message', '{"text":"hi"}', '2026-12-01T09:10:00.000Z', '2026-12-01T09:10:00.000Z')`,
  `INSERT INTO as_secrets (session_id, credential) VALUES ('as_old', 'mcp-secret')`,
  `INSERT INTO as_meta (key, value) VALUES ('store_id', 'store-1')`,
];

/**
 * A device store the way the device migrations make it for a device that has run the fifth period: the first
 * migration, its rows, then every later one (the upgrade). With stopAt, only the migrations before it.
 */
export function upgradedDeviceDb(options: { stopAt?: string } = {}): TestDb {
  const client = new DatabaseSync(':memory:');
  client.exec('PRAGMA foreign_keys = ON');
  const [first, ...later] = DEVICE_MIGRATIONS;
  for (const statement of first!.statements) client.exec(statement);
  for (const statement of FIFTH_PERIOD_ROWS) client.exec(statement);
  for (const migration of later) {
    if (migration.name === options.stopAt) break;
    for (const statement of migration.statements) client.exec(statement);
  }
  return { db: drizzle({ client }) as unknown as SessionsDb, client };
}
