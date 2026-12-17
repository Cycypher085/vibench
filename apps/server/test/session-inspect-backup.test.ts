import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from '@vibench/test-kit';
import { openDatabase } from '../src/db/client.ts';

// Review rl-p6-rev9 S1: the raw events of a session from before the switch are in the backup the switch's migrations
// made, named after the first migration that ran (<db>.bak-<time>-before-<first pending>). The command line reads such
// a backup by its structure (session_events there, the replica tables of then), and the note on the database after
// the upgrade names the backups it finds next to it.

const dir = mkdtempSync(join(tmpdir(), 'vibench-inspect-backup-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const T0 = '2026-11-01T09:00:00.000Z';

function inspect(args: string[]) {
  return spawnSync(process.execPath, [resolve('src/cli/session-inspect.ts'), ...args], {
    encoding: 'utf8',
    env: { ...process.env, VIBENCH_DB_PATH: '/unused' },
  });
}

/** The session's business row; its issue is not what is looked at here (foreign keys off for it). */
const SESSION_ROW = `PRAGMA foreign_keys = OFF;
  INSERT INTO sessions (id, issueId, deviceId, role, source, cwd, prompt, planMode, name, status, createdAt, updatedAt)
  VALUES ('ses_old', 'iss_x', 'd', 'coding', 'start', '/code', '', 0, 'old', 'ended', '${T0}', '${T0}');
  PRAGMA foreign_keys = ON;`;

/** A database as it is now, the session's business row in it, and its backup from before the switch next to it. */
function databases() {
  const path = join(mkdtempSync(join(dir, 'case-')), 'vibench.sqlite');
  const db = openDatabase(path);
  db.$client.exec(`INSERT INTO devices (id, name, version, os, arch, createdAt) VALUES ('d', 'mac', '0.1.0', 'darwin', 'arm64', '${T0}');
    INSERT INTO projects (id, deviceId, name, path, createdAt) VALUES ('p', 'd', 'vibench', '/code', '${T0}');`);
  db.$client.exec(SESSION_ROW);
  db.$client.close();
  const backup = `${path}.bak-20261201T000000Z-before-0079_issue_sessions_columns`;
  const old = openDatabase(backup);
  // As before the switch: the old event table, the replica without the columns the switch added.
  old.$client.exec(SESSION_ROW);
  old.$client.exec(`ALTER TABLE as_replica_sessions DROP COLUMN policy;
    CREATE TABLE session_events (sessionId text NOT NULL, seq integer NOT NULL, name text NOT NULL, ts text NOT NULL, receivedAt text NOT NULL, payload text NOT NULL);
    INSERT INTO session_events VALUES ('ses_old', 1, 'session.started', '${T0}', '${T0}', '{"claudeSessionId":"c-1","cwd":"/code"}');
    INSERT INTO session_events VALUES ('ses_old', 2, 'session.ended', '${T0}', '${T0}', '{"reason":"stopped"}');`);
  old.$client.close();
  return { path, backup };
}

describe('读升级前的备份', () => {
  it('--db 指向实际的升级前备份：按它的表结构读出原始事件', () => {
    const { backup } = databases();
    const read = inspect(['ses_old', 'events', '--head', '1', '--db', backup]);
    expect(read.stderr).not.toContain('no such column');
    expect(read.status, read.stderr).toBe(0);
    expect(read.stdout).toContain('session.started');
    expect(read.stdout).not.toContain('session.ended');
  });

  it('升级后的库里读不到：提示里写出旁边找到的备份', () => {
    const { path, backup } = databases();
    const read = inspect(['ses_old', 'events', '--db', path]);
    expect(read.status).toBe(1);
    expect(read.stderr).toContain(backup);
  });
});
