import { eq } from 'drizzle-orm';
import type { SessionsDownMessage } from '@vibench/protocol';
import { afterAll, describe, expect, it } from '@vibench/test-kit';
import { asSessions } from '../src/schema.ts';
import { claude } from '../src/testing.ts';
import { deviceDb } from './support/db.ts';
import { DEVICE, ProxyWorld, removeCopies, rowsOf } from './support/proxy.ts';

// The Claude API key goes only where the server's own record says (sessions-on-device.md D19, D28; step 8, the
// examples of the first blocking criterion, one each): the session is on the device that asks, uses the API, is
// not lost and not dead. Whatever the device pushed about the session does not change who gets which key.

afterAll(removeCopies);

const ALICE = 'alice';

async function world(): Promise<ProxyWorld> {
  const w = await ProxyWorld.create();
  w.connect();
  await w.settle();
  return w;
}

/** An API session of ALICE's, started on the device (which asked for the key on its own, once). */
async function apiSession(w: ProxyWorld): Promise<string> {
  const id = w.open({ provider: 'api', userId: ALICE });
  await w.settle();
  w.started(id);
  w.emit(id, claude.turn({ reply: 'ready' }));
  await w.tick(5_000);
  return id;
}

/** A request for the key; the replies and the keys the server looked up for it. */
function ask(w: ProxyWorld, deviceId: string, sessionId: string) {
  const before = w.keysGiven.length;
  const logged = w.logs.length;
  const outcome = w.frameFrom(deviceId, { kind: 'sessions.claude_api.request', requestId: 'req-1', sessionId });
  return { ...outcome, given: w.keysGiven.slice(before), logs: w.logs.slice(logged) };
}

function refused(
  w: ProxyWorld,
  { replies, given, logs }: { replies: SessionsDownMessage[]; given: unknown[]; logs: ProxyWorld['logs'] },
  deviceId: string,
  sessionId: string,
): void {
  expect(replies).toEqual([
    {
      kind: 'sessions.claude_api',
      requestId: 'req-1',
      error: { code: 'not_allowed', message: 'this session does not get a Claude API key from this device' },
    },
  ]);
  expect(JSON.stringify(replies)).not.toContain('key-of');
    expect(given).toEqual([]);
  expect(logs).toEqual([
    {
      level: 'warn',
      message: 'a Claude API key was asked for a session it is not given for',
      fields: { deviceId, sessionId },
    },
  ]);
}

describe('who gets a Claude API key', () => {
  it('the device the session is on, for the user the server recorded', async () => {
    const w = await world();
    const id = await apiSession(w);
    expect(w.keysGiven).toEqual([{ deviceId: DEVICE, userId: ALICE, sessionId: id }]);
    const { replies } = ask(w, DEVICE, id);
    expect(replies).toEqual([
      {
        kind: 'sessions.claude_api',
        requestId: 'req-1',
        claudeAuth: { mode: 'api_key', apiKey: 'key-of-alice' },
        version: 'v1',
      },
    ]);
    expect(w.logs.filter((line) => line.level === 'warn')).toEqual([]);
  });

  it('another device asking for this session: not_allowed', async () => {
    const w = await world();
    const id = await apiSession(w);
    refused(w, ask(w, 'other-mac', id), 'other-mac', id);
  });

  it('a session that does not exist: not_allowed', async () => {
    const w = await world();
    refused(w, ask(w, DEVICE, 'as_nobody'), DEVICE, 'as_nobody');
  });

  it('a session on the subscription: not_allowed', async () => {
    const w = await world();
    const id = w.open({ provider: 'subscription', userId: ALICE });
    await w.settle();
    refused(w, ask(w, DEVICE, id), DEVICE, id);
  });

  it('a session without a provider recorded: not_allowed', async () => {
    const w = await world();
    // A Codex session: open records no provider (a Claude one gets subscription by default).
    const id = w.open({ agent: 'codex' });
    await w.settle();
    expect(w.syncRow(id)?.provider).toBe(null);
    refused(w, ask(w, DEVICE, id), DEVICE, id);
  });

  it('a session recorded as lost: not_allowed', async () => {
    const w = await world();
    const id = await apiSession(w);
    w.restartDevice(await deviceDb());
    await w.tick(1_000);
    expect(w.syncRow(id)?.lost).toBe(true);
    refused(w, ask(w, DEVICE, id), DEVICE, id);
  });

  it('a dead session: not_allowed', async () => {
    const w = await world();
    w.answerWith = (name) =>
      name === 'sessions.open' ? { ok: false, error: { code: 'invalid_command', message: 'no' } } : undefined;
    const id = w.open({ provider: 'api', userId: ALICE });
    await w.settle();
    expect(w.proxy.get(id)?.dead).toBe(true);
    refused(w, ask(w, DEVICE, id), DEVICE, id);
  });

  // Review rl-p5-s8-rev B1: what the server decided about a session is not the device's to undo.
  it('an open refused, then the device pushes the session alive: not kept, unknown, still not_allowed', async () => {
    const w = await world();
    w.answerWith = (name) =>
      name === 'sessions.open' ? { ok: false, error: { code: 'invalid_command', message: 'no' } } : undefined;
    const id = w.open({ provider: 'api', userId: ALICE });
    await w.settle();
    w.answerWith = undefined;
    const dead = rowsOf(w, id).replica.session!;
    const alive = { ...dead, dead: false, status: 'starting', endReason: null, endedAt: null, error: null };
    const push = w.frameFrom(DEVICE, {
      kind: 'sessions.replica',
      sessionId: id,
      base: 0,
      seq: 1,
      items: [],
      last: true,
      session: alive,
      reports: [],
    });
    expect(push.replies).toEqual([{ kind: 'sessions.replica.ack', sessionId: id, seq: 1, unknown: true }]);
    expect(rowsOf(w, id).replica.session).toEqual(dead);
    refused(w, ask(w, DEVICE, id), DEVICE, id);
    expect(
      w.proxy.onHello(DEVICE, { sessionsStore: { id: 'store', state: 'ready' }, sync: [{ sessionId: id, changeSeq: 1 }] }),
    ).toEqual([{ sessionId: id, known: false, replicaSeq: 0, seenSeq: 0, eventId: 0 }]);
  });

  it('a session the device reported dead, pushed alive again: still not_allowed', async () => {
    const w = await world();
    const id = await apiSession(w);
    w.store.db.update(asSessions).set({ dead: true, status: 'ended' }).where(eq(asSessions.id, id)).run();
    w.device.tick();
    await w.settle();
    refused(w, ask(w, DEVICE, id), DEVICE, id);
    w.store.db.update(asSessions).set({ dead: false, status: 'starting' }).where(eq(asSessions.id, id)).run();
    w.device.tick();
    await w.settle();
    refused(w, ask(w, DEVICE, id), DEVICE, id);
    expect(w.syncRow(id)?.dead).toBe(true);
  });

  it('a session the device lost, pushed by the device again: not kept, still not_allowed', async () => {
    const w = await world();
    const id = await apiSession(w);
    const alive = rowsOf(w, id).replica.session!;
    w.restartDevice(await deviceDb());
    await w.tick(1_000);
    const push = w.frameFrom(DEVICE, {
      kind: 'sessions.replica',
      sessionId: id,
      base: 0,
      seq: 99,
      items: [],
      last: true,
      session: alive,
      reports: [],
    });
    expect(push.replies).toMatchObject([{ unknown: true }]);
    expect(rowsOf(w, id).replica.session).toMatchObject({ dead: true });
    refused(w, ask(w, DEVICE, id), DEVICE, id);
  });

  it('the device changes provider and user in the session row it pushes: who gets which key is the same', async () => {
    const w = await world();
    const api = await apiSession(w);
    const subscription = w.open({ provider: 'subscription', userId: ALICE });
    await w.settle();
    w.store.db
      .update(asSessions)
      .set({ provider: 'subscription', claudeCredentialUserId: 'mallory' })
      .where(eq(asSessions.id, api))
      .run();
    w.store.db
      .update(asSessions)
      .set({ provider: 'api', claudeCredentialUserId: 'mallory' })
      .where(eq(asSessions.id, subscription))
      .run();
    w.device.tick();
    await w.settle();
    // The replica has what the device pushed; the record the decisions are made on does not.
    expect(rowsOf(w, api).replica.session).toMatchObject({
      provider: 'subscription',
      claudeCredentialUserId: 'mallory',
    });
    expect(rowsOf(w, subscription).replica.session).toMatchObject({
      provider: 'api',
      claudeCredentialUserId: 'mallory',
    });
    expect(ask(w, DEVICE, api).replies).toEqual([
      {
        kind: 'sessions.claude_api',
        requestId: 'req-1',
        claudeAuth: { mode: 'api_key', apiKey: 'key-of-alice' },
        version: 'v1',
      },
    ]);
    refused(w, ask(w, DEVICE, subscription), DEVICE, subscription);
    expect(w.keysGiven.map((given) => given.userId)).toEqual([ALICE, ALICE]);
  });

  it('the device changes the device in the session row it pushes: a protocol error, nothing kept, the key the same', async () => {
    const w = await world();
    const id = await apiSession(w);
    const before = rowsOf(w, id).replica.session;
    w.store.db.update(asSessions).set({ deviceId: 'other-mac' }).where(eq(asSessions.id, id)).run();
    w.device.tick();
    await w.settle();
    expect(w.rejected.map((error) => [error.deviceId, error.sessionId])).toEqual([[DEVICE, id]]);
    expect(w.connected).toBe(false);
    expect(rowsOf(w, id).replica.session).toEqual(before);
    expect(w.syncRow(id)).toMatchObject({ deviceId: DEVICE, provider: 'api', credentialUserId: ALICE });
    refused(w, ask(w, 'other-mac', id), 'other-mac', id);
    expect(ask(w, DEVICE, id).replies).toMatchObject([{ claudeAuth: { apiKey: 'key-of-alice' } }]);
  });

  it("a frame about another device's session: a protocol error, nothing kept", async () => {
    const w = await world();
    const theirs = w.open({ deviceId: 'other-mac', provider: 'api', userId: ALICE });
    await w.settle();
    const mine = await apiSession(w);
    const session = { ...rowsOf(w, mine).device.session!, id: theirs, deviceId: DEVICE };
    const replica = w.frameFrom(DEVICE, {
      kind: 'sessions.replica',
      sessionId: theirs,
      base: 0,
      seq: 1,
      items: [],
      last: true,
      session,
      reports: [],
    } as never);
    expect(replica.rejected?.sessionId).toBe(theirs);
    expect(replica.replies).toEqual([]);
    const event = w.frameFrom(DEVICE, {
      kind: 'sessions.event',
      sessionId: theirs,
      id: 1,
      uid: '00000000-0000-4000-8000-000000000999',
      replicaSeq: 0,
      owner: 'u',
      event: 'started',
      payload: { at: '2026-12-01T10:00:00.000Z', runSeq: 1 },
      at: '2026-12-01T10:00:00.000Z',
    });
    expect(event.rejected?.sessionId).toBe(theirs);
    expect(rowsOf(w, theirs).replica.session).toMatchObject({ deviceId: 'other-mac', status: 'starting' });
    expect(w.taken().filter((taken) => taken.sessionId === theirs)).toEqual([]);
    refused(w, ask(w, DEVICE, theirs), DEVICE, theirs);
  });
});
