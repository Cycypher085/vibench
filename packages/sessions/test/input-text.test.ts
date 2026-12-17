import { afterAll, describe, expect, it } from '@vibench/test-kit';
import { claude } from '../src/testing.ts';
import type { SessionsEvent } from '../src/types.ts';
import { deviceDb } from './support/db.ts';
import { running, turn } from './support/flow.ts';
import { openSession, rig, sendInput } from './support/host.ts';
import { ProxyWorld, removeCopies, rowsOf } from './support/proxy.ts';

// The words an input was handed over with, by its id (kb/plans/coordinator/clocks-and-recovery.md S1): what a
// Coordinator carries to a new session when the old one died. The package reads its own items; the proxy reads
// the replica's items first, then the send commands the device has not made items of (one never made, or listed
// by recovery_failed when the device lost its record of the session). And the proxy's replaying: true while the
// device is connected and has not said sessions.synced on this connection.

afterAll(removeCopies);

/** Words that would not survive a trim or a rewrite. */
const ONE = '  one: read `a.ts`\n\tthen stop \n';
const TWO = '\ntwo — 二\r\n';

const of = <K extends SessionsEvent['kind']>(events: SessionsEvent[], kind: K) =>
  events.filter((event): event is Extract<SessionsEvent, { kind: K }> => event.kind === kind);

describe('the package: inputText reads its own items', () => {
  it('an input handed over and handled: the words it went with, as they were', async () => {
    const r = await rig();
    const id = await running(r);
    const one = await turn(r, id, ONE);
    expect(r.sessions.input(id, one)).toMatchObject({ delivery: 'delivered', turn: 1 });
    expect(r.sessions.inputText(id, one)).toBe(ONE);
  });

  it('an input still queued (the session has not started)', async () => {
    const r = await rig();
    const id = openSession(r, { observeGit: false });
    const two = sendInput(r, id, TWO);
    await r.settle();
    expect(r.sessions.input(id, two)?.delivery).toBe('queued');
    expect(r.db.transaction((tx) => r.sessions.inputText(id, two, tx))).toBe(TWO);
  });

  it("none for an id the session does not have, nor for another session's input", async () => {
    const r = await rig();
    const a = await running(r);
    const b = await running(r, {}, 'claude-b');
    const one = await turn(r, a, ONE);
    expect(r.sessions.inputText(a, 'no-such-input')).toBeUndefined();
    expect(r.sessions.inputText(b, one)).toBeUndefined();
    expect(r.sessions.inputText('no-such-session', one)).toBeUndefined();
  });
});

async function world(): Promise<ProxyWorld> {
  const w = await ProxyWorld.create();
  w.connect();
  await w.settle();
  return w;
}

/** An open session that has started and finished a first turn. */
async function started(w: ProxyWorld): Promise<string> {
  const id = w.open();
  await w.settle();
  w.started(id);
  w.emit(id, claude.turn({ reply: 'ready' }));
  await w.tick(5_000);
  return id;
}

describe('the proxy: inputText reads the replica, then the commands', () => {
  it("an input handed over and handled: from the replica's item", async () => {
    const w = await world();
    const id = await started(w);
    const one = w.send(id, ONE);
    await w.settle();
    w.emit(id, claude.turn({ inputs: [one], reply: 'done' }));
    await w.tick(5_000);
    expect(w.proxy.input(id, one)).toMatchObject({ delivery: 'delivered', turn: 2 });
    expect(w.proxy.inputText(id, one)).toBe(ONE);
  });

  it("an input queued on the device: from the replica's item", async () => {
    const w = await world();
    w.device.runner.hold('start');
    const id = w.open();
    const two = w.send(id, TWO);
    await w.settle();
    expect(rowsOf(w, id).replica.items.map((item) => item.delivery)).toEqual(['queued']);
    expect(w.proxy.inputText(id, two)).toBe(TWO);
  });

  it('an input that is only a command on the server: from the command', async () => {
    const w = await world();
    const id = await started(w);
    w.disconnect();
    const one = w.send(id, ONE);
    expect(w.proxy.input(id, one)).toMatchObject({ item: null, delivery: 'queued' });
    expect(rowsOf(w, id).replica.items.some((item) => item.inputUuid === one)).toBe(false);
    expect(w.server.db.transaction((tx) => w.proxy.inputText(id, one, tx))).toBe(ONE);
  });

  it("the device lost its record: every input recovery_failed lists, the replica's and the commands'", async () => {
    const w = await world();
    w.device.runner.hold('start');
    const id = w.open();
    const queued = w.send(id, ONE);
    await w.settle();
    w.disconnect();
    const onItsWay = w.send(id, TWO);
    w.restartDevice(await deviceDb());
    await w.tick(1_000);
    const [failed] = of(w.taken(), 'recovery_failed');
    expect(failed).toMatchObject({ sessionId: id, retryable: false, error: { code: 'device_store_lost' } });
    expect(failed!.inputs).toEqual([queued, onItsWay]);
    expect(w.commandRows(id).find((command) => command.key === onItsWay)).toMatchObject({ state: 'failed' });
    expect(failed!.inputs.map((input) => w.proxy.inputText(id, input))).toEqual([ONE, TWO]);
  });

  it("none for an id the session does not have, nor for another session's input", async () => {
    const w = await world();
    const a = await started(w);
    const b = await started(w);
    w.disconnect();
    const one = w.send(a, ONE);
    expect(w.proxy.inputText(a, 'no-such-input')).toBeUndefined();
    expect(w.proxy.inputText(b, one)).toBeUndefined();
    expect(w.proxy.inputText('no-such-session', one)).toBeUndefined();
  });
});

describe('the proxy: replaying', () => {
  it('true once connected until the device says sessions.synced; false after it, and false while away', async () => {
    const w = await world();
    const id = await started(w);
    expect(w.proxy.get(id)?.replaying).toBe(false);

    w.disconnect();
    w.emit(id, claude.turn({ reply: 'while away' }));
    await w.tick(5_000);
    expect(w.proxy.get(id)?.replaying).toBe(false);

    // Connected, the sessions not gone over yet: the replica may still be the one from before the device went away.
    w.dropUp = (frame) => frame.kind === 'sessions.synced';
    w.connect();
    await w.settle();
    expect(w.connected).toBe(true);
    expect(w.synced).toHaveLength(1);
    expect(w.proxy.get(id)?.replaying).toBe(true);

    w.dropUp = undefined;
    w.disconnect();
    expect(w.proxy.get(id)?.replaying).toBe(false);
    w.connect();
    await w.settle();
    expect(w.synced).toHaveLength(2);
    expect(w.proxy.get(id)?.replaying).toBe(false);
    expect(w.proxy.get(id)?.turnCount).toBe(2);
  });
});
