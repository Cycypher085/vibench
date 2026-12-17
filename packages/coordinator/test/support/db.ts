import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/payload/sqlite';
import { asEvents, asItems, asOutbox, asSessions } from '@vibench/sessions';
import * as schema from '../../src/schema.ts';
import type { CoordinatorsDb } from '../../src/host.ts';

// The tables of both packages for the tests, made from their own schemas (K23: no second hand-written
// copy). The host's migrations are checked against the same schemas on the server's side (phase 7).

let ddl: Promise<string[]> | undefined;

/** CREATE statements of the sessions' and the coordinator's tables, as drizzle-kit writes them for an empty database. */
function schemaStatements(): Promise<string[]> {
  ddl ??= (async () =>
    generateMigration(
      await generateDrizzleJson({}),
      await generateDrizzleJson({ asSessions, asEvents, asItems, asOutbox, ...schema }),
    ))();
  return ddl;
}

export interface TestDb {
  db: CoordinatorsDb;
  client: DatabaseSync;
}

/** Drizzle runs the same SQL shapes at each tick, with new bindings and result mode each time. */
class TestConnection extends DatabaseSync {
  private readonly statements = new Map<string, StatementSync>();

  override prepare(sql: string): StatementSync {
    const cached = this.statements.get(sql);
    if (cached) return cached;
    const statement = super.prepare(sql);
    this.statements.set(sql, statement);
    return statement;
  }

  override close(): void {
    this.statements.clear();
    super.close();
  }
}

/** A fresh in-memory database with both packages' tables. */
export async function memoryDb(): Promise<TestDb> {
  const client = new TestConnection(':memory:');
  client.exec('PRAGMA foreign_keys = ON');
  for (const statement of await schemaStatements()) client.exec(statement);
  return { db: drizzle({ client }) as unknown as CoordinatorsDb, client };
}

export interface FileDb {
  /** The first connection, with the tables made. */
  first: TestDb;
  /** Another connection to the same file (a restarted server's). */
  open(): TestDb;
  /** Deletes the file. */
  remove(): void;
}

/**
 * A database in a file of its own under the system's temporary directory: a restart closes the
 * connection and opens the file again, so that nothing of a connection (a transaction left open, a
 * savepoint, a TEMP object) outlives it (review cb-p5-rv R2).
 */
export async function tempFileDb(): Promise<FileDb> {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-coordinator-'));
  const path = join(dir, 'test.sqlite');
  const open = (): TestDb => {
    const client = new TestConnection(path);
    client.exec('PRAGMA foreign_keys = ON');
    // The database file survives reopening. Keep the rollback journal in memory to avoid disk I/O
    // on each write transaction. These tests restart the connection, not the machine.
    client.exec('PRAGMA journal_mode = MEMORY');
    client.exec('PRAGMA synchronous = OFF');
    return { db: drizzle({ client }) as unknown as CoordinatorsDb, client };
  };
  const first = open();
  for (const statement of await schemaStatements()) first.client.exec(statement);
  return { first, open, remove: () => rmSync(dir, { recursive: true, force: true }) };
}
