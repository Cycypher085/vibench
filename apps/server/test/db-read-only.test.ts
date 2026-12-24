import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { format } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, vi } from '@vibench/test-kit';
import { openReadOnly as openCoordinatorInspect } from '../src/cli/coordinator-inspect.ts';
import { openReadOnly as openDevToLive } from '../src/cli/dev-to-live.ts';
import { issueMove } from '../src/cli/issue-move.ts';
import { openReadOnly as openSessionInspect } from '../src/cli/session-inspect.ts';
import { verificationRemove } from '../src/cli/verification-remove.ts';
import { MIGRATIONS_DIR, openDatabase, openDatabaseReadOnly } from '../src/db/client.ts';
import { appliedMigrations, checkIntegrity, migrateCheck, snapshot } from '../src/db/tools.ts';
import { removeAfter } from './support/harness.ts';

// server-on-bun M15: Bun's node:sqlite (macOS's SQLite) cannot open read-only a WAL database whose -wal is not there,
// "unable to open database file"; Node can. That is how Node leaves a database it closed cleanly, so it is what the
// first Bun version finds after an upgrade from a Node one (install.sh's `__db-tools migrations`, the upgrade's
// snapshot), and what the troubleshooting commands find next to a Server that is stopped.

const silentLogger = { info() {}, warn() {}, error() {} };
const MIGRATED = 'SELECT count(*) AS n FROM __drizzle_migrations';

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-read-only-'));
  removeAfter(dir);
  return dir;
}

/** A migrated database in WAL mode as Node leaves it closed: the main file alone, all in it. */
function walWithoutLog(): string {
  const dir = tempDir();
  const source = join(dir, 'source.sqlite');
  const db = openDatabase(source, { logger: silentLogger, backup: false });
  db.$client.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  const path = join(dir, 'vibench.sqlite');
  copyFileSync(source, path);
  db.$client.close();
  // Bytes 18 and 19 of the header are 2 in WAL mode.
  expect([...readFileSync(path).subarray(18, 20)]).toEqual([2, 2]);
  expect(existsSync(`${path}-wal`)).toBe(false);
  return path;
}

async function quietly(run: () => Promise<number>) {
  const err: string[] = [];
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const error = vi.spyOn(console, 'error').mockImplementation((...line) => void err.push(format(...line)));
  try {
    return { status: await run(), stderr: err.join('\n') };
  } finally {
    log.mockRestore();
    error.mockRestore();
  }
}

describe('只读打开没有 -wal 的 WAL 库（M15）', () => {
  it('openDatabaseReadOnly 打得开、读得到，写不进去，主文件不变', () => {
    const path = walWithoutLog();
    const before = readFileSync(path);
    const client = openDatabaseReadOnly(path);
    try {
      expect(Number(client.prepare(MIGRATED).get()!.n)).toBeGreaterThan(0);
      expect(() => client.exec('DELETE FROM __drizzle_migrations')).toThrow(/readonly/);
    } finally {
      client.close();
    }
    expect(readFileSync(path).equals(before)).toBe(true);
  });

  it('不是 WAL 的库照常只读打开，旁边不多出文件；不存在的文件照常报错、不建出来', () => {
    const dir = tempDir();
    const plain = join(dir, 'plain.sqlite');
    const db = new DatabaseSync(plain);
    db.exec('CREATE TABLE t (v TEXT); INSERT INTO t VALUES (1)');
    db.close();
    const client = openDatabaseReadOnly(plain);
    expect(client.prepare('SELECT count(*) AS n FROM t').get()).toEqual({ n: 1 });
    client.close();
    expect(existsSync(`${plain}-wal`)).toBe(false);

    const missing = join(dir, 'missing.sqlite');
    expect(() => openDatabaseReadOnly(missing)).toThrow();
    expect(existsSync(missing)).toBe(false);
  });

  it('db-tools：读迁移数、完整性检查、快照，在快照上做迁移演练', () => {
    const path = walWithoutLog();
    const migrations = appliedMigrations(path);
    expect(migrations).toBeGreaterThan(0);
    expect(checkIntegrity(path).ok).toBe(true);
    const copy = snapshot(path, join(tempDir(), 'snapshot'));
    expect(copy.migrations).toBe(migrations);
    // As the upgrade does: the migrations are tried on the snapshot, never on the database itself.
    expect(migrateCheck(copy.path, MIGRATIONS_DIR, silentLogger)).toMatchObject({ applied: [], migrations });
  });

  it('排查命令：session-inspect、coordinator-inspect、dev-to-live 的只读连接', () => {
    for (const open of [openSessionInspect, openCoordinatorInspect, openDevToLive]) {
      const db = open(walWithoutLog());
      try {
        expect(Number(db.$client.prepare(MIGRATED).get()!.n)).toBeGreaterThan(0);
      } finally {
        db.$client.close();
      }
    }
  });

  it('verification:remove 和 issue-move 的预览打得开库（Issue 不存在，照常报这个）', async () => {
    const removal = await quietly(() =>
      verificationRemove(['iss_missing', '--number', '1', '--db', walWithoutLog()], {}),
    );
    expect(removal).toEqual({ status: 1, stderr: 'verification:remove: Issue 不存在' });
    const move = await quietly(() => issueMove(['iss_missing', '--to', 'read-only', '--db', walWithoutLog()], {}));
    expect(move).toEqual({ status: 1, stderr: 'issue-move: 找不到 Issue iss_missing' });
  });
});

describe('openDatabaseReadOnly 的连接本身（审阅 S2）', () => {
  it('两条路上都等锁 5 秒：旁边有 -wal 的、要先建出 -wal 的', () => {
    const fresh = walWithoutLog();
    const viaOpener = openDatabaseReadOnly(fresh);
    const direct = openDatabaseReadOnly(fresh); // the -wal is there now
    try {
      for (const client of [viaOpener, direct]) expect(client.prepare('PRAGMA busy_timeout').get()).toEqual({ timeout: 5000 });
    } finally {
      direct.close();
      viaOpener.close();
    }
  });

  it('打开之后读不了（不是数据库的文件）：报 SQLite 的错，连接关掉，不留着', () => {
    const path = join(tempDir(), 'not-a-database.sqlite');
    writeFileSync(path, 'x'.repeat(4096));
    const close = vi.spyOn(DatabaseSync.prototype, 'close');
    try {
      expect(() => openDatabaseReadOnly(path)).toThrow(/not a database/);
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      close.mockRestore();
    }
  });

  it('路径是目录：报 SQLite 自己的错，不是读文件头时的 EISDIR', () => {
    const dir = join(tempDir(), 'a-directory.sqlite');
    mkdirSync(dir);
    const said = (open: () => DatabaseSync) => {
      try {
        open().close();
      } catch (error) {
        const { code, message } = error as NodeJS.ErrnoException;
        return { code, message };
      }
    };
    // What SQLite says of a folder is its own: macOS's cannot open it, the one Bun carries on Linux has a disk I/O error.
    const plain = said(() => {
      const client = new DatabaseSync(dir, { readOnly: true });
      client.exec('PRAGMA schema_version');
      return client;
    });
    expect(plain?.message).toMatch(/^(unable to open database file|disk I\/O error)$/);
    expect(plain?.code).toBe('ERR_SQLITE_ERROR');
    expect(said(() => openDatabaseReadOnly(dir))).toEqual(plain);
  });
});
