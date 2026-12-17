// Q5: which SQLite each runtime links, and how it was compiled.
// Run: node q5/versions.ts ; bun q5/versions.ts
import { DatabaseSync } from 'node:sqlite';

const runtime = typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`;

function describe(label: string, all: (sql: string) => Record<string, unknown>[]) {
  const version = all('select sqlite_version() as v')[0]?.v;
  const options = all('pragma compile_options').map((row) => Object.values(row)[0]);
  console.log(JSON.stringify({ runtime, module: label, version, options }));
}

const node = new DatabaseSync(':memory:');
describe('node:sqlite', (sql) => node.prepare(sql).all() as Record<string, unknown>[]);

if (typeof Bun !== 'undefined') {
  const { Database } = await import('bun:sqlite');
  const bun = new Database(':memory:');
  describe('bun:sqlite', (sql) => bun.query(sql).all() as Record<string, unknown>[]);
}
