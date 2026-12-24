import { chmodSync, constants, copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabaseReadOnly } from '../db/client.ts';

// The throwaway copies perf:bench measures. They hold the user's real work, so each lives in a directory only the
// user can read, has no credential in it, and is gone when the process is.

/** What could log in, call an API on the user's account or send something out: not needed to measure a read. */
const CREDENTIAL_TABLES = [
  'push_subscriptions',
  'push_vapid_keys',
  'claude_api_credentials',
  'cli_clients',
  'logins',
  'pairing_codes',
  'passkey_links',
  'passkeys',
];

const PREFIX = 'vibench-perf-';

/**
 * Makes `target`, which must not exist, the database `source` is now, without its credentials. The source is only
 * read, also while a Server runs on it. Cloned rather than VACUUM INTO: live is 1 GB, which took minutes on a busy
 * disk and as much space again; and the copy keeps live's page layout.
 */
export function makeCopy(source: string, target: string): void {
  cloneRunning(resolve(source), target);
  const copy = new DatabaseSync(target);
  try {
    removeCredentials(copy);
    // One file, without a -wal beside it: cloneCopy takes it as it is.
    copy.exec('PRAGMA journal_mode = DELETE');
  } finally {
    copy.close();
  }
}

/**
 * The database file and then its -wal, both while a read transaction is open: with a reader SQLite does not write
 * over what the -wal still has to give, so the two together are what a crash at this moment would leave, which
 * opening the copy recovers.
 */
function cloneRunning(source: string, target: string): void {
  const reader = openDatabaseReadOnly(source);
  // The user's alone from the first byte.
  const umask = process.umask(0o077);
  try {
    reader.exec('BEGIN');
    reader.prepare('SELECT count(*) FROM sqlite_master').get();
    cloneCopy(source, target);
    if (existsSync(`${source}-wal`)) cloneCopy(`${source}-wal`, `${target}-wal`);
    reader.exec('COMMIT');
  } finally {
    process.umask(umask);
    reader.close();
  }
}

function removeCredentials(copy: DatabaseSync): void {
  const tables = new Set(
    copy
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => String(row.name)),
  );
  copy.exec('PRAGMA secure_delete = ON; PRAGMA foreign_keys = ON');
  for (const table of CREDENTIAL_TABLES) if (tables.has(table)) copy.exec(`DELETE FROM ${table}`);
  copy.exec(`UPDATE users SET passwordHash = ''; UPDATE devices SET tokenHash = NULL`);
}

/** A second file with the same content; on APFS the two share their blocks, so it costs neither time nor space. */
export function cloneCopy(copy: string, target: string): void {
  copyFileSync(copy, target, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
  chmodSync(target, 0o600);
}

/**
 * A directory for this process's copies, removed when the process ends, also by Ctrl-C. What a killed run left is
 * removed by the next one.
 */
export function temporaryDirectory(): string {
  for (const name of readdirSync(tmpdir())) {
    const pid = new RegExp(`^${PREFIX}(\\d+)-`).exec(name)?.[1];
    if (pid && !alive(Number(pid))) rmSync(join(tmpdir(), name), { recursive: true, force: true });
  }
  const directory = mkdtempSync(join(tmpdir(), `${PREFIX}${process.pid}-`));
  process.on('exit', () => rmSync(directory, { recursive: true, force: true }));
  // Not `once`: under pnpm Ctrl-C comes twice, and the second would kill the process before the copy is removed.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => process.exit(130));
  return directory;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}
