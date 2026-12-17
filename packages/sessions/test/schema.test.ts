import { describe, expect, it } from '@vibench/test-kit';
import { memoryDb, schemaStatements } from './support/db.ts';

// The four tables come from src/schema.ts (K23): the tests make them from it, the server migrates to it.
describe('the package’s tables', () => {
  it('are the four as_ tables, made from the schema', async () => {
    const { client } = await memoryDb();
    const tables = client
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all();
    expect(tables.map((row) => row.name)).toEqual(['as_events', 'as_items', 'as_outbox', 'as_sessions']);
  });

  it('have no foreign key out of them (K19)', async () => {
    const statements = await schemaStatements();
    expect(statements.join('\n')).not.toMatch(/REFERENCES/i);
  });

  it('an input’s uuid and order are unique in its session; an outbox event’s dedupe key too', async () => {
    const { client } = await memoryDb();
    const insert = client.prepare(
      "INSERT INTO as_items (session_id, ord, kind, data, input_uuid, created_at, updated_at) VALUES (?, ?, 'user_message', '{}', ?, 'now', 'now')",
    );
    insert.run('as_1', 1, 'u1');
    insert.run('as_2', 1, 'u1');
    expect(() => insert.run('as_1', 2, 'u1')).toThrow(/UNIQUE/);
    expect(() => insert.run('as_1', 1, 'u2')).toThrow(/UNIQUE/);
    const outbox = client.prepare(
      "INSERT INTO as_outbox (session_id, owner, kind, payload, dedupe_key, state, created_at) VALUES (?, 'o', ?, '{}', ?, 'ready', 'now')",
    );
    outbox.run('as_1', 'turn_ended', 'turn:1');
    outbox.run('as_1', 'settled', 'turn:1');
    expect(() => outbox.run('as_1', 'turn_ended', 'turn:1')).toThrow(/UNIQUE/);
  });
});
