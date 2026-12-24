import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, vi } from '@vibench/test-kit';
import { eq, inArray, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { type Db, openDatabase } from '../src/db/client.ts';
import { reuseStatements } from '../src/db/statements.ts';
import { removeAfter } from './support/harness.ts';
import { fc } from './support/property.ts';
import { executedDuring } from './support/statements.ts';

const notes = sqliteTable('notes', { id: integer().primaryKey(), body: text().notNull().unique() });
const silent = { info() {}, warn() {}, error() {} };

/** The Server's own connection, with a table of the test's. */
function serverDb(path = ':memory:'): Db {
  const db = openDatabase(path, { logger: silent, backup: false });
  db.$client.exec('CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL UNIQUE)');
  db.insert(notes)
    .values([1, 2, 3].map((id) => ({ id, body: `note ${id}` })))
    .run();
  return db;
}

/** What run has SQLite prepare. */
function preparedDuring(run: () => void): string[] {
  const spy = vi.spyOn(DatabaseSync.prototype, 'prepare');
  try {
    run();
    return spy.mock.calls.map(([query]) => query);
  } finally {
    spy.mockRestore();
  }
}

const bodyOf = (db: Pick<Db, 'select'>, id: number) =>
  db.select({ body: notes.body }).from(notes).where(eq(notes.id, id)).get()?.body;

describe('同一段 SQL 只预编译一次', () => {
  it('参数不同、在事务里外执行都用同一条，每次的结果各是各的', () => {
    const db = serverDb();
    using _client = db.$client;
    const bodies: unknown[] = [];
    const read = () => {
      bodies.push(
        bodyOf(db, 1),
        bodyOf(db, 2),
        db.transaction((tx) => bodyOf(tx, 3)),
        bodyOf(db, 4),
      );
    };

    const { sql: executed } = executedDuring(() => {
      expect(preparedDuring(read).filter((query) => query.includes('notes'))).toHaveLength(1);
      expect(preparedDuring(read)).toEqual([]);
    });

    expect(bodies).toEqual(['note 1', 'note 2', 'note 3', undefined, 'note 1', 'note 2', 'note 3', undefined]);
    expect(executed.filter((query) => query.includes('notes'))).toHaveLength(8);
  });

  it('处理一条查询的结果时、在嵌套的事务里又执行同一条，结果都对', () => {
    const db = serverDb();
    using _client = db.$client;
    const above = (tx: Pick<Db, 'select'>, id: number) =>
      tx.select().from(notes).where(sql`${notes.id} > ${id}`).orderBy(notes.id).all();

    const seen = db.transaction((tx) =>
      above(tx, 0).map(({ id }) => [id, tx.transaction((inner) => above(inner, id).map((note) => note.body))]),
    );

    expect(seen).toEqual([
      [1, ['note 2', 'note 3']],
      [2, ['note 3']],
      [3, []],
    ]);
  });

  it('执行报错的那条之后照常能用，事务已经撤销', () => {
    const db = serverDb();
    using _client = db.$client;
    const insert = (tx: Pick<Db, 'insert'>, id: number, body: string) => tx.insert(notes).values({ id, body }).run();

    expect(() =>
      db.transaction((tx) => {
        insert(tx, 4, 'note 4');
        insert(tx, 5, 'note 1');
      }),
    ).toThrow();
    insert(db, 5, 'note 5');

    expect(
      db
        .select()
        .from(notes)
        .all()
        .map((note) => note.id),
    ).toEqual([1, 2, 3, 5]);
  });

  it('db.$client 是原来的连接：同一段 SQL 自己预编译的语句，不受 drizzle 改结果形状的影响', () => {
    const db = serverDb();
    using client = db.$client;
    const query = db.select().from(notes).where(eq(notes.id, 1));
    const own = client.prepare(query.toSQL().sql);
    query.all();

    expect(client).toBeInstanceOf(DatabaseSync);
    expect(own.get(1)).toEqual({ id: 1, body: 'note 1' });
  });
});

describe('留下的语句有上限', () => {
  it('满了先丢最久没用的，丢掉的再用时重新预编译', () => {
    using client = new DatabaseSync(':memory:');
    const reused = reuseStatements(client, 2);
    const read = (n: number) => Object.values(reused.prepare(`SELECT ${n}`).get()!);

    const prepared = preparedDuring(() => {
      expect([1, 2, 1, 3, 1, 2].map(read)).toEqual([[1], [2], [1], [3], [1], [2]]);
    });

    // 3 took the place of 2, which was used longer ago than 1.
    expect(prepared).toEqual(['SELECT 1', 'SELECT 2', 'SELECT 3', 'SELECT 2']);
  });

  // The naive way, a statement for each execution, is the reference: whatever the order of the reads and writes and
  // however few statements are kept, the results are the same.
  it('任意一串读写、嵌套事务和报错，与每次都重新预编译的结果相同', () => {
    const id = fc.integer({ min: 1, max: 6 });
    const step = fc.oneof(
      fc.record({ do: fc.constant('get' as const), id }),
      fc.record({ do: fc.constant('some' as const), ids: fc.array(id, { minLength: 1, maxLength: 4 }) }),
      fc.record({ do: fc.constant('values' as const), id }),
      fc.record({ do: fc.constant('insert' as const), id, body: fc.constantFrom('a', 'b', 'c', 'd') }),
      fc.record({ do: fc.constant('delete' as const), id }),
    );
    type Step = typeof step extends fc.Arbitrary<infer S> ? S : never;
    const block = fc.record({ steps: fc.array(step, { maxLength: 6 }), undone: fc.boolean() });

    const open = (keep?: number) => {
      const client = new DatabaseSync(':memory:');
      client.exec('CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL UNIQUE)');
      const db = drizzle({ client: keep === undefined ? client : (reuseStatements(client, keep) as DatabaseSync) });
      return { client, db };
    };
    type Tx = Pick<Db, 'select' | 'insert' | 'delete' | 'values'>;
    const apply = (tx: Tx, one: Step): unknown => {
      if (one.do === 'get') return tx.select().from(notes).where(eq(notes.id, one.id)).get();
      if (one.do === 'some') return tx.select().from(notes).where(inArray(notes.id, one.ids)).orderBy(notes.id).all();
      if (one.do === 'values') return tx.values(sql`select id, body from notes where id >= ${one.id} order by id`);
      if (one.do === 'delete') return tx.delete(notes).where(eq(notes.id, one.id)).run().changes;
      try {
        return tx.insert(notes).values({ id: one.id, body: one.body }).run().changes;
      } catch {
        return 'refused';
      }
    };
    const play = (db: Pick<Db, 'transaction'>, blocks: { steps: Step[]; undone: boolean }[]) =>
      blocks.map(({ steps, undone }) => {
        const results: unknown[] = [];
        try {
          db.transaction((tx) => {
            for (const one of steps)
              results.push(
                apply(tx, one),
                tx.transaction((inner) => apply(inner, one)),
              );
            if (undone) throw new Error('undone');
          });
        } catch (error) {
          if (!String(error).includes('undone')) throw error;
        }
        return results;
      });

    fc.assert(
      fc.property(fc.array(block, { maxLength: 4 }), fc.integer({ min: 1, max: 4 }), (blocks, keep) => {
        const reused = open(keep);
        const plain = open();
        using _reused = reused.client;
        using _plain = plain.client;
        expect(play(reused.db, blocks)).toEqual(play(plain.db, blocks));
        expect(reused.db.select().from(notes).all()).toEqual(plain.db.select().from(notes).all());
      })
    );
  });
});

it('留着语句也当场关好库：-wal 没了，全部写回主文件', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-statements-'));
  removeAfter(dir);
  const path = join(dir, 'vibench.sqlite');
  const db = serverDb(path);
  expect(bodyOf(db, 1)).toBe('note 1');
  expect(existsSync(`${path}-wal`)).toBe(true);

  db.$client.close();

  expect(existsSync(`${path}-wal`)).toBe(false);
  expect(() => bodyOf(db, 1)).toThrow();
});
