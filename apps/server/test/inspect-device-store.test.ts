import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { asReplicaSessions, asReplicaSync } from '@vibench/sessions';
import { afterAll, beforeAll, describe, expect, it } from '@vibench/test-kit';
import { openDatabase } from '../src/db/client.ts';
import { writeDeviceStore } from './support/device-store.ts';

// How session:inspect finds the device store an as_ session's events are in, and what it says when it cannot
// read them (kb/plans/2026-12-07-runtime-layering/sessions-on-device.md question 4, step 12).

const run = promisify(execFile);
const AT = '2026-12-04T08:00:00.000Z';
const started = (seq: number) => ({ seq, at: AT, name: 'session.started', payload: { n: seq } });

describe('session:inspect reads the events from the device store', () => {
  let tmp: string;
  let dbPath: string;
  let home: string;
  let storeA: string;
  let storeB: string;
  const aged = new Date(Date.now() - 8 * 24 * 3600_000).toISOString();

  /** Exits non-zero for what cannot be read: the result is the exit code, stdout and stderr either way. */
  const inspect = async (args: string[], env: Record<string, string> = {}) => {
    try {
      const done = await run(
        process.execPath,
        [join(import.meta.dirname, '../src/cli/session-inspect.ts'), ...args, '--db', dbPath],
        { env: { ...process.env, VIBENCH_HOME: home, ...env } },
      );
      return { code: 0, out: done.stdout, err: done.stderr };
    } catch (error) {
      const failed = error as { code: number; stdout: string; stderr: string };
      return { code: failed.code, out: failed.stdout, err: failed.stderr };
    }
  };

  beforeAll(() => {
    tmp = mkdtempSync(join(tmpdir(), 'vibench-inspect-device-'));
    dbPath = join(tmp, 'server.sqlite');
    home = join(tmp, 'home');
    // Two dispatchers' stores under the home; each has its own sessions.
    storeA = join(home, 'dispatcher', 'dsp_a@host', 'sessions.sqlite');
    storeB = join(home, 'dispatcher', 'dsp_b@host', 'sessions.sqlite');
    writeDeviceStore(storeA, [
      { id: 'as_on_a', events: [started(1), started(2)] },
      { id: 'ses_issue_on_a', events: [started(3)] },
    ]);
    writeDeviceStore(storeB, [
      { id: 'as_on_b', events: [started(7)] },
      { id: 'as_cleaned', status: 'ended', endedAt: aged },
      {
        id: 'as_recent',
        status: 'ended',
        endedAt: new Date(Date.now() - 6 * 24 * 3600_000).toISOString(),
        events: [
          {
            seq: 1,
            at: AT,
            name: 'session.message',
            payload: {
              message: {
                type: 'user',
                message: {
                  content: [
                    { type: 'image', source: { type: 'image/jpeg', bytes: 11 } },
                    { type: 'tool_result', content: [{ type: 'image', source: { type: 'image/png', bytes: 22 } }] },
                  ],
                },
              },
            },
          },
        ],
      },
      { id: 'as_quiet', status: 'running' },
    ]);
    const db = openDatabase(dbPath);
    try {
      const row = (id: string, deviceId: string) => ({
        id,
        owner: id.startsWith('ses_') ? 'issue' : 'coordinator',
        deviceId,
        cwd: '/repo',
        agent: 'claude' as const,
        launch: {},
        observeGit: false,
        status: 'ended' as const,
        createdAt: AT,
        updatedAt: AT,
      });
      const ids: [string, string, 'device' | 'legacy'][] = [
        ['as_on_a', 'dsp_a', 'device'],
        ['as_on_b', 'dsp_b', 'device'],
        ['as_cleaned', 'dsp_b', 'device'],
        ['as_recent', 'dsp_b', 'device'],
        ['as_quiet', 'dsp_b', 'device'],
        ['as_far', 'dsp_far', 'device'],
        ['as_old', 'dsp_a', 'legacy'],
        // An Issue's session on the device engine keeps the old module's id (spec 6BC「按前缀分流的七处」).
        ['ses_issue_on_a', 'dsp_a', 'device'],
      ];
      db.insert(asReplicaSessions)
        .values(ids.map(([id, deviceId]) => row(id, deviceId)))
        .run();
      db.insert(asReplicaSync)
        .values(ids.map(([sessionId, deviceId, origin]) => ({ sessionId, deviceId, origin })))
        .run();
    } finally {
      // The commands below open the file from other processes; Bun's close() alone is deferred to garbage collection.
      db.$client.exec('PRAGMA journal_mode = DELETE');
      db.$client.close();
    }
  });
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it('finds the store of the machine that has the session, among several', async () => {
    const onA = await inspect(['as_on_a', 'events', '--json']);
    expect(onA.code).toBe(0);
    expect(onA.out.trim().split('\n')).toHaveLength(2);
    const onB = await inspect(['as_on_b', 'events', '--json']);
    expect(JSON.parse(onB.out)).toMatchObject({ seq: 7, name: 'session.started' });
    expect((await inspect(['as_on_b'])).out).toContain('事件（events）：1 条');
  });

  it('an Issue session on the device engine (ses_ id) is read from the replica and the device store too', async () => {
    const events = await inspect(['ses_issue_on_a', 'events', '--json']);
    expect(events.code).toBe(0);
    expect(JSON.parse(events.out)).toMatchObject({ seq: 3, name: 'session.started' });
    const summary = await inspect(['ses_issue_on_a']);
    expect(summary.out).toContain('owner: issue');
    expect(summary.out).toContain('事件（events）：1 条');
  });

  it('reads the store --device-db names, and says so when that store does not have the session', async () => {
    const named = await inspect(['as_on_b', 'events', '--json', '--device-db', storeB]);
    expect(JSON.parse(named.out)).toMatchObject({ seq: 7 });
    const wrong = await inspect(['as_on_b', 'events', '--device-db', storeA]);
    expect(wrong.code).toBe(1);
    expect(wrong.err).toContain('读不到事件');
    expect(wrong.err).toContain(`你用 --device-db 指定的 ${storeA} 里没有 as_on_b`);
    const missing = await inspect(['as_on_b', 'events', '--device-db', join(tmp, 'nope.sqlite')]);
    expect(missing.code).toBe(1);
    expect(missing.err).toContain('nope.sqlite 不存在');
  });

  it('says which device a session is on when this machine has no store with it', async () => {
    const far = await inspect(['as_far', 'events']);
    expect(far.code).toBe(1);
    expect(far.err).toContain('没有 as_far 这条会话');
    expect(far.err).toContain('设备 dsp_far');
    // The summary still prints, and does not show the events as zero.
    const summary = await inspect(['as_far']);
    expect(summary.code).toBe(0);
    expect(summary.out).toContain('事件（events）：读不到：');
    expect(summary.out).not.toContain('事件（events）：0 条');
    // The items are the server's copy and are read all the same.
    expect(summary.out).toContain('时间线上的条目（items）：0 条');
  });

  it('says a session from before phase 5 has no events on any device', async () => {
    const old = await inspect(['as_old', 'events']);
    expect(old.code).toBe(1);
    expect(old.err).toContain('第 5 期之前开的旧会话');
    expect(old.err).toContain('before-sessions_replica');
  });

  it('says there is no store when the machine has none', async () => {
    const empty = join(tmp, 'empty-home');
    mkdirSync(empty);
    const none = await inspect(['as_on_a', 'events'], { VIBENCH_HOME: empty });
    expect(none.code).toBe(1);
    expect(none.err).toContain('本机没有设备库');
    expect(none.err).toContain(join(empty, 'dispatcher'));
  });

  it('shows both image summaries before expiry and explains missing events after 7 days', async () => {
    const recent = await inspect(['as_recent', 'events']);
    expect(recent.out).toContain('image/jpeg，11 字节');
    expect(recent.out).toContain('image/png，22 字节');
    const cleaned = await inspect(['as_cleaned', 'events']);
    expect(cleaned.code).toBe(1);
    expect(cleaned.err).toContain('超过 7 天');
    expect(cleaned.err).toContain(aged);
    // A session that has no events yet is empty, not unreadable.
    const quiet = await inspect(['as_quiet']);
    expect(quiet.out).toContain('事件（events）：0 条');
  });

  it('reads a store the Dispatcher still has open in WAL mode, with events only its -wal file holds', async () => {
    const path = join(home, 'dispatcher', 'dsp_d@host', 'sessions.sqlite');
    writeDeviceStore(path, [{ id: 'as_live', events: [started(1)] }]);
    const writer = new DatabaseSync(path);
    try {
      writer.exec('PRAGMA journal_mode = WAL');
      writer.exec('PRAGMA wal_autocheckpoint = 0');
      writer
        .prepare('INSERT INTO as_events (session_id, seq, name, payload, at) VALUES (?, ?, ?, ?, ?)')
        .run('as_live', 2, 'session.started', '{"n":2}', AT);
      const db = openDatabase(dbPath);
      try {
        db.insert(asReplicaSessions)
          .values({
            id: 'as_live',
            owner: 'coordinator',
            deviceId: 'dsp_d',
            cwd: '/repo',
            agent: 'claude',
            launch: {},
            observeGit: false,
            status: 'running',
            createdAt: AT,
            updatedAt: AT,
          })
          .run();
      } finally {
        db.$client.exec('PRAGMA journal_mode = DELETE');
        db.$client.close();
      }
      const live = await inspect(['as_live', 'events', '--json']);
      expect(live.out.trim().split('\n').map((line) => JSON.parse(line).seq)).toEqual([1, 2]);
    } finally {
      writer.close();
    }
  });

  it('keeps the events of a payload the device marked as a problem', async () => {
    const path = join(home, 'dispatcher', 'dsp_c@host', 'sessions.sqlite');
    writeDeviceStore(path, [
      {
        id: 'as_bad',
        events: [{ seq: 1, at: AT, name: 'session.message', payload: { x: 1 }, problem: 'not a stream-json message' }],
      },
    ]);
    const db = openDatabase(dbPath);
    try {
      db.insert(asReplicaSessions)
        .values({
          id: 'as_bad',
          owner: 'coordinator',
          deviceId: 'dsp_c',
          cwd: '/repo',
          agent: 'claude',
          launch: {},
          observeGit: false,
          status: 'ended',
          createdAt: AT,
          updatedAt: AT,
        })
        .run();
    } finally {
      db.$client.exec('PRAGMA journal_mode = DELETE');
      db.$client.close();
    }
    const bad = await inspect(['as_bad', 'events', '--json']);
    expect(JSON.parse(bad.out)).toMatchObject({ seq: 1, problem: 'not a stream-json message' });
  });
});
