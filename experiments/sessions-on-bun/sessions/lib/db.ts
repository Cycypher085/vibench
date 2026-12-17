// The two ways to open the package's database on Bun (Q1): node:sqlite + drizzle-orm/node-sqlite (what
// the server and the package's tests use), and bun:sqlite + drizzle-orm/bun-sqlite. Tables come from the
// package's own schema, as packages/sessions/test/support/db.ts makes them.
import { schemaStatements } from '../../../../packages/sessions/test/support/db.ts';
import type { SessionsDb } from '../../../../packages/sessions/src/index.ts';

export type SqliteKind = 'node' | 'bun';

export interface OpenedDb {
  kind: SqliteKind;
  db: SessionsDb;
  exec(sql: string): void;
  /** One row of a raw query. */
  get(sql: string): Record<string, unknown> | undefined;
  close(): void;
}

export async function openDb(kind: SqliteKind, path = ':memory:'): Promise<OpenedDb> {
  const statements = await schemaStatements();
  if (kind === 'node') {
    const { DatabaseSync } = await import('node:sqlite');
    const { drizzle } = await import('../../../../packages/sessions/node_modules/drizzle-orm/node-sqlite/index.js');
    const client = new DatabaseSync(path);
    client.exec('PRAGMA foreign_keys = ON');
    for (const statement of statements) client.exec(statement);
    return {
      kind,
      db: drizzle({ client }) as unknown as SessionsDb,
      exec: (sql) => client.exec(sql),
      get: (sql) => client.prepare(sql).get() as Record<string, unknown> | undefined,
      close: () => client.close(),
    };
  }
  const { Database } = await import('bun:sqlite');
  const { drizzle } = await import('../../../../packages/sessions/node_modules/drizzle-orm/bun-sqlite/index.js');
  const client = new Database(path);
  client.exec('PRAGMA foreign_keys = ON');
  for (const statement of statements) client.exec(statement);
  return {
    kind,
    db: drizzle({ client }) as unknown as SessionsDb,
    exec: (sql) => client.exec(sql),
    get: (sql) => (client.query(sql).get() ?? undefined) as Record<string, unknown> | undefined,
    close: () => client.close(),
  };
}
