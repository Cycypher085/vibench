import { afterAll, describe, expect, it } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import { asApplied, asOutboxUid, asSecrets, asSync } from '../src/device/schema.ts';
import { claude } from '../src/testing.ts';
import { input, removeCopies, started, syncOf, turn, world, type World } from './support/device.ts';

// sessions.forget on the device (issue-on-sessions.md I31, step A6): the server deleted the session. Its process
// stops, it is marked detached with the time, its credentials go at once; 30 days after it was marked its rows go
// from every table. A session the device does not have is forgotten all the same. The server's other way of saying
// it does not know a session (D25, the welcome) detaches it the same way.

afterAll(removeCopies);

const DAY = 24 * 60 * 60_000;

async function connected(): Promise<World> {
  const w = await world();
  w.connect();
  await w.settle();
  return w;
}

const forget = (w: World, sessionId: string, commandId = w.uuid()) =>
  w.device.command('sessions.forget', { sessionId, commandId });

const secretOf = (w: World, sessionId: string) =>
  w.store.db.select().from(asSecrets).where(eq(asSecrets.sessionId, sessionId)).get();

/** Each table's rows of the session on the device. */
function rowsIn(w: World, sessionId: string): Record<string, number> {
  const count = (sql: string) => (w.store.client.prepare(sql).get(sessionId) as { n: number }).n;
  return {
    as_sessions: count('SELECT count(*) AS n FROM as_sessions WHERE id = ?'),
    as_items: count('SELECT count(*) AS n FROM as_items WHERE session_id = ?'),
    as_events: count('SELECT count(*) AS n FROM as_events WHERE session_id = ?'),
    as_outbox: count('SELECT count(*) AS n FROM as_outbox WHERE session_id = ?'),
    as_outbox_uid: count(
      'SELECT count(*) AS n FROM as_outbox_uid WHERE outbox_id IN (SELECT id FROM as_outbox WHERE session_id = ?)',
    ),
    as_sync: count('SELECT count(*) AS n FROM as_sync WHERE session_id = ?'),
    as_changes: count('SELECT count(*) AS n FROM as_changes WHERE session_id = ?'),
    as_reports: count('SELECT count(*) AS n FROM as_reports WHERE session_id = ?'),
    as_applied: count('SELECT count(*) AS n FROM as_applied WHERE session_id = ?'),
    as_secrets: count('SELECT count(*) AS n FROM as_secrets WHERE session_id = ?'),
  };
}

const none = (rows: Record<string, number>) => Object.values(rows).every((n) => n === 0);

/** A session past one turn, then stopped and ended: nothing of it left unacknowledged (hello does not list it). */
async function endedAndSeen(w: World, sessionId: string): Promise<void> {
  await started(w, sessionId, { cliCredential: `cli-of-${sessionId}` });
  const inputId = w.uuid();
  input(w, sessionId, inputId, 'work');
  await w.settle();
  await turn(w, sessionId, [inputId]);
  await w.tick(10_000);
  w.device.command('sessions.stop', { sessionId, commandId: w.uuid() });
  await w.settle();
  w.emit(sessionId, [claude.ended('stopped')]);
  await w.tick(10_000);
}

describe('sessions.forget', () => {
  it('a running session: its process is stopped, it is detached with the time, its credentials are gone', async () => {
    const w = await connected();
    await started(w, 'as_1', { cliCredential: 'cli-of-as_1' });
    expect(secretOf(w, 'as_1')).toBeDefined();
    const answer = forget(w, 'as_1');
    expect(answer).toEqual({ ok: true, value: {} });
    await w.settle();
    expect(w.device.runner.of('stop', 'as_1')).toHaveLength(1);
    expect(syncOf(w.store.db, 'as_1')).toMatchObject({ detached: true, detachedAt: w.clock.now().toISOString() });
    expect(secretOf(w, 'as_1')).toBeUndefined();
    // Its end is not the server's to hear any more.
    w.emit('as_1', [claude.ended('stopped')]);
    await w.tick(1_000);
    expect(w.server.events.filter((event) => event.sessionId === 'as_1' && event.event === 'ended')).toEqual([]);
  });

  it('an ended session whose rows were all acknowledged (the hello lists it no more) is detached all the same', async () => {
    const w = await connected();
    await endedAndSeen(w, 'as_1');
    expect(w.device.sync.hello().sync.map((entry) => entry.sessionId)).not.toContain('as_1');
    w.connect();
    await w.settle();
    expect(forget(w, 'as_1').ok).toBe(true);
    expect(syncOf(w.store.db, 'as_1')).toMatchObject({ detached: true });
    expect(secretOf(w, 'as_1')).toBeUndefined();
  });

  it('a session the device does not have: answered as done, nothing kept of it', async () => {
    const w = await connected();
    expect(forget(w, 'as_9')).toEqual({ ok: true, value: {} });
    expect(w.store.db.select().from(asApplied).where(eq(asApplied.sessionId, 'as_9')).all()).toEqual([]);
    expect(w.store.db.select().from(asSync).where(eq(asSync.sessionId, 'as_9')).all()).toEqual([]);
  });

  it('the same forget again: the same answer, the mark not moved', async () => {
    const w = await connected();
    await started(w, 'as_1');
    const commandId = w.uuid();
    forget(w, 'as_1', commandId);
    const at = syncOf(w.store.db, 'as_1')!.detachedAt;
    await w.tick(DAY);
    expect(forget(w, 'as_1', commandId)).toEqual({ ok: true, value: {} });
    expect(syncOf(w.store.db, 'as_1')).toMatchObject({ detached: true, detachedAt: at });
  });

  it('30 days after it was detached its rows are gone from every table; a day before, they are all there', async () => {
    const w = await connected();
    await endedAndSeen(w, 'as_1');
    await endedAndSeen(w, 'as_2');
    w.connect();
    await w.settle();
    // Ended long ago, forgotten now: the 30 days count from the forgetting.
    await w.tick(40 * DAY);
    forget(w, 'as_1');
    const before = rowsIn(w, 'as_1');
    expect(before.as_sessions).toBe(1);
    expect(before.as_items).toBeGreaterThan(0);
    expect(before.as_applied).toBeGreaterThan(0);
    await w.tick(29 * DAY);
    expect(rowsIn(w, 'as_1').as_sessions).toBe(1);
    expect(rowsIn(w, 'as_1').as_items).toBe(before.as_items);
    await w.tick(DAY);
    expect(none(rowsIn(w, 'as_1'))).toBe(true);
    expect(w.store.db.select().from(asOutboxUid).all().length).toBeGreaterThan(0);
    // The other session, ended as long and not forgotten, keeps its rows.
    expect(rowsIn(w, 'as_2').as_sessions).toBe(1);
    expect(rowsIn(w, 'as_2').as_items).toBeGreaterThan(0);
  });
});

describe('the welcome says the server does not know a session (D25)', () => {
  it('it is detached the same way: the time noted, the credentials gone', async () => {
    const w = await connected();
    await started(w, 'as_1', { cliCredential: 'cli-of-as_1' });
    w.server.cursor('as_1').known = false;
    w.connect();
    await w.settle();
    expect(syncOf(w.store.db, 'as_1')).toMatchObject({ detached: true, detachedAt: w.clock.now().toISOString() });
    expect(secretOf(w, 'as_1')).toBeUndefined();
  });

  it('a forget after it: still detached, its 30 days counted from the first time', async () => {
    const w = await connected();
    await started(w, 'as_1');
    w.server.cursor('as_1').known = false;
    w.connect();
    await w.settle();
    const at = syncOf(w.store.db, 'as_1')!.detachedAt;
    await w.tick(DAY);
    expect(forget(w, 'as_1').ok).toBe(true);
    expect(syncOf(w.store.db, 'as_1')).toMatchObject({ detached: true, detachedAt: at });
  });

  it('a command after it brings the session back: detached and its time cleared together', async () => {
    const w = await connected();
    await started(w, 'as_1');
    w.server.cursor('as_1').known = false;
    w.connect();
    await w.settle();
    w.server.cursor('as_1').known = true;
    expect(input(w, 'as_1', w.uuid(), 'back').ok).toBe(true);
    expect(syncOf(w.store.db, 'as_1')).toMatchObject({ detached: false, detachedAt: null });
  });
});
