import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { asReplicaSessions, asReplicaSync } from '@vibench/sessions';
import { afterAll, beforeAll, describe, expect, it } from '@vibench/test-kit';
import { openDatabase } from '../src/db/client.ts';
import { writeDeviceStore } from './support/device-store.ts';

// Which device stores session:inspect opens when it is not told one (VIBENCH_HOME unset): the home of the
// server database it reads, and never the live home (~/.vibench) for a dev database. A store in WAL mode with
// no -wal file is made readable by a read-write open that leaves -wal and -shm behind, so that open must not
// happen to a store that cannot have the session. The home directory is the process's HOME, here a temp one.

const run = promisify(execFile);
const AT = '2026-12-04T08:00:00.000Z';

function serverDb(path: string, sessions: [string, string, 'device' | 'legacy'][]): void {
  const db = openDatabase(path);
  try {
    db.insert(asReplicaSessions)
      .values(
        sessions.map(([id, deviceId]) => ({
          id,
          owner: 'coordinator' as const,
          deviceId,
          cwd: '/repo',
          agent: 'claude' as const,
          launch: {},
          observeGit: false,
          status: 'ended' as const,
          createdAt: AT,
          updatedAt: AT,
        })),
      )
      .run();
    db.insert(asReplicaSync)
      .values(sessions.map(([sessionId, deviceId, origin]) => ({ sessionId, deviceId, origin })))
      .run();
  } finally {
    db.$client.exec('PRAGMA journal_mode = DELETE');
    db.$client.close();
  }
}

describe('session:inspect does not open device stores it has no reason to open', () => {
  let tmp: string;
  let home: string;
  let devStore: string;
  let liveStore: string;
  let devDb: string;
  let liveDb: string;

  const inspect = async (args: string[], db: string) => {
    const env: Record<string, string | undefined> = { ...process.env, HOME: home };
    delete env.VIBENCH_HOME;
    try {
      const done = await run(
        process.execPath,
        [join(import.meta.dirname, '../src/cli/session-inspect.ts'), ...args, '--db', db],
        { env },
      );
      return { code: 0, out: done.stdout, err: done.stderr };
    } catch (error) {
      const failed = error as { code: number; stdout: string; stderr: string };
      return { code: failed.code, out: failed.stdout, err: failed.stderr };
    }
  };

  /** The live store is in WAL mode and closed cleanly: no -wal, so an open read-write would make one. */
  const filesBeside = (store: string) => readdirSync(dirname(store)).sort();

  beforeAll(() => {
    tmp = mkdtempSync(join(tmpdir(), 'vibench-inspect-home-'));
    home = join(tmp, 'home');
    devStore = join(home, '.vibench.dev', 'dispatcher', 'dsp_dev@host', 'sessions.sqlite');
    liveStore = join(home, '.vibench', 'dispatcher', 'dsp_live@host', 'sessions.sqlite');
    writeDeviceStore(devStore, [
      { id: 'as_on_dev', events: [{ seq: 1, at: AT, name: 'session.started', payload: { n: 1 } }] },
    ]);
    writeDeviceStore(liveStore, [
      { id: 'as_on_live', events: [{ seq: 1, at: AT, name: 'session.started', payload: { n: 1 } }] },
    ]);
    const live = new DatabaseSync(liveStore);
    live.exec('PRAGMA journal_mode = WAL');
    live.close();

    devDb = join(tmp, 'dev.sqlite');
    serverDb(devDb, [
      ['as_on_dev', 'dsp_dev', 'device'],
      ['as_missing', 'dsp_dev', 'device'],
      ['as_old', 'dsp_dev', 'legacy'],
      ['as_far', 'dsp_far', 'device'],
    ]);
    // The live server database is a file under ~/.vibench.
    mkdirSync(join(home, '.vibench', 'data'), { recursive: true });
    liveDb = join(home, '.vibench', 'data', 'vibench.sqlite');
    serverDb(liveDb, [['as_on_live', 'dsp_live', 'device']]);
  });
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it('does not touch the live store for a session of a dev database', async () => {
    expect(filesBeside(liveStore)).toEqual(['sessions.sqlite']);
    for (const id of ['as_on_dev', 'as_missing', 'as_old', 'as_far']) {
      await inspect([id, 'events', '--json'], devDb);
      expect(filesBeside(liveStore), id).toEqual(['sessions.sqlite']);
    }
  });

  it('reads the dev store for a dev database, and says the legacy and remote sessions are not in one', async () => {
    const found = await inspect(['as_on_dev', 'events', '--json'], devDb);
    expect(JSON.parse(found.out)).toMatchObject({ seq: 1 });
    const old = await inspect(['as_old', 'events'], devDb);
    expect(old.code).toBe(1);
    expect(old.err).toContain('不在设备库');
    expect(old.err).toContain('before-sessions_replica');
    expect(old.err).not.toContain(liveStore);
    const far = await inspect(['as_far', 'events'], devDb);
    expect(far.code).toBe(1);
    expect(far.err).toContain('不在本机的设备库');
    expect(far.err).toContain('设备 dsp_far');
    expect(far.err).not.toContain(liveStore);
  });

  it('reads the live store for the live database', async () => {
    const found = await inspect(['as_on_live', 'events', '--json'], liveDb);
    expect(JSON.parse(found.out)).toMatchObject({ seq: 1 });
  });
});

describe('session:inspect names the --device-db it was given when that is what failed', () => {
  let tmp: string;
  let storeA: string;
  let dbPath: string;

  const inspect = async (args: string[]) => {
    try {
      const done = await run(
        process.execPath,
        [join(import.meta.dirname, '../src/cli/session-inspect.ts'), ...args, '--db', dbPath],
        { env: { ...process.env, VIBENCH_HOME: join(tmp, 'home') } },
      );
      return { code: 0, out: done.stdout, err: done.stderr };
    } catch (error) {
      const failed = error as { code: number; stdout: string; stderr: string };
      return { code: failed.code, out: failed.stdout, err: failed.stderr };
    }
  };

  beforeAll(() => {
    tmp = mkdtempSync(join(tmpdir(), 'vibench-inspect-named-'));
    dbPath = join(tmp, 'server.sqlite');
    storeA = join(tmp, 'a', 'sessions.sqlite');
    writeDeviceStore(storeA, [{ id: 'as_on_a' }]);
    const other = join(tmp, 'home', 'dispatcher', 'dsp_b@host', 'sessions.sqlite');
    writeDeviceStore(other, [{ id: 'as_on_b' }]);
    serverDb(dbPath, [
      ['as_on_a', 'dsp_a', 'device'],
      ['as_on_b', 'dsp_b', 'device'],
    ]);
  });
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it('says the named store does not have the session, not that the machine has none', async () => {
    const wrong = await inspect(['as_on_b', 'events', '--device-db', storeA]);
    expect(wrong.code).toBe(1);
    expect(wrong.err).toContain(`你用 --device-db 指定的 ${storeA} 里没有 as_on_b`);
    expect(wrong.err).not.toContain('本机的设备库');
  });

  it('says the named store cannot be opened, with the reason', async () => {
    const notStore = join(tmp, 'plain.sqlite');
    new DatabaseSync(notStore).close();
    const broken = await inspect(['as_on_a', 'events', '--device-db', notStore]);
    expect(broken.code).toBe(1);
    expect(broken.err).toContain(`你用 --device-db 指定的 ${notStore} 打不开，或不是设备库`);
  });
});
