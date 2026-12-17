import { describe, expect, it } from '@vibench/test-kit';
import type { HelloSession, SessionsHello } from '../src/index.ts';
import { claude, fail } from '../src/testing.ts';
import { DEVICE, kinds, openSession, rig, sendInput, type Rig } from './support/host.ts';

// A device's connection (kb/plans/coordinator/sessions-package.md「连接建立时」): reconcile writes only,
// before the welcome; commands go after deviceReady; what the hello says of each session decides it.

async function running(r: Rig): Promise<string> {
  const id = openSession(r, { observeGit: false });
  await r.settle();
  r.runner.device(DEVICE).emit(id, claude.started());
  await r.settle();
  return id;
}

function hello(sessions: HelloSession[]): SessionsHello {
  return { dispatcher: { id: DEVICE }, sessions };
}

describe('reconcile', () => {
  it('alive: its acknowledged seq, nothing else', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.device(DEVICE).disconnect();
    expect(r.sessions.reconcile(hello([{ sessionId: id, alive: true, lastSeq: 1 }]))).toEqual([
      { sessionId: id, ackedSeq: 1 },
    ]);
    expect(r.sessions.get(id)).toMatchObject({ status: 'running', replaying: false });
  });

  it('a started session the hello does not list: lost', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.device(DEVICE).disconnect();
    expect(r.sessions.reconcile(hello([]))).toEqual([]);
    await r.settle();
    expect(r.taken.at(-1)).toMatchObject({ kind: 'ended', reason: 'lost', error: null });
  });

  it('gone, with events still to resend: waits for them; caught up without an end, lost', async () => {
    const r = await rig();
    const id = await running(r);
    const device = r.runner.device(DEVICE);
    device.disconnect();
    device.emit(id, claude.text('one more'));
    device.sessions.get(id)!.alive = false;
    device.connect(r.sessions, { replay: false });
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ status: 'running', replaying: true });
    device.replay();
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', endReason: 'lost', replaying: false });
  });

  it('started once and never said so, the device does not list it: the start goes again', async () => {
    const r = await rig();
    r.runner.hold('start');
    const id = openSession(r);
    await r.settle();
    const device = r.runner.device(DEVICE);
    device.disconnect();
    device.sessions.delete(id);
    device.connect(r.sessions);
    await r.settle();
    expect(r.runner.of('start', id)).toHaveLength(2);
    expect(kinds(r.taken)).toEqual([]);
  });

  it('ended here and alive there: stopped once the welcome is out', async () => {
    const r = await rig();
    const id = await running(r);
    const device = r.runner.device(DEVICE);
    r.runner.next('stop', { ok: false, error: { code: 'session_not_found', message: 'gone' } });
    r.db.transaction((tx) => r.sessions.stop(tx, id));
    await r.settle();
    expect(r.sessions.get(id)?.status).toBe('ended');
    device.disconnect();
    device.sessions.get(id)!.alive = true;
    r.sessions.reconcile(hello([{ sessionId: id, alive: true, lastSeq: 1 }]));
    await r.settle();
    expect(r.runner.order(id)).toEqual(['start', 'stop']);
    device.connected = true;
    r.sessions.deviceReady(DEVICE);
    await r.settle();
    expect(r.runner.order(id)).toEqual(['start', 'stop', 'stop']);
  });

  it('nothing goes between the hello and the welcome', async () => {
    const r = await rig();
    const id = await running(r);
    const device = r.runner.device(DEVICE);
    device.disconnect();
    r.db.transaction((tx) => r.sessions.send(tx, id, 'one'));
    device.connected = true;
    r.sessions.reconcile(hello([{ sessionId: id, alive: true, lastSeq: 1 }]));
    await r.tick(1_000);
    expect(r.runner.order(id)).toEqual(['start']);
    r.sessions.deviceReady(DEVICE);
    await r.settle();
    expect(r.runner.order(id)).toEqual(['start', 'send:one']);
  });

  it('another device’s hello leaves the session alone', async () => {
    const r = await rig();
    const id = await running(r);
    const other = { ...hello([]), dispatcher: { ...hello([]).dispatcher, id: 'other' } };
    expect(r.sessions.reconcile(other)).toEqual([]);
    r.sessions.deviceReady('other');
    await r.settle();
    expect(r.sessions.get(id)?.status).toBe('running');
  });
});

// Review R2: each hello says anew what the device resends; what the connection before it was resending
// does not hold the session's commands back.
describe('a new hello while a session is being resent', () => {
  it('it no longer lists the session: the resend is over, the start goes again and its events are new ones', async () => {
    const r = await rig();
    const id = openSession(r);
    await r.settle();
    const device = r.runner.device(DEVICE);
    device.disconnect();
    device.emit(id, claude.started());
    device.connect(r.sessions, { replay: false });
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ status: 'starting', replaying: true });
    device.disconnect();
    // The Dispatcher lost it: the next hello does not list it.
    device.sessions.delete(id);
    device.connect(r.sessions);
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ status: 'starting', replaying: false });
    expect(r.runner.of('start', id)).toHaveLength(2);
    device.emit(id, claude.started());
    await r.settle();
    expect(r.sessions.get(id)?.status).toBe('running');
    // A live start: the baseline is taken.
    expect(r.runner.of('gitStatus')).toHaveLength(1);
  });
});

// Review R3: a stop asked for while the start is out ends the session as stopped once it is clear the
// start did not get there, as a stop before the start went out does.
describe('a stop while the start is out, and the start did not get there', () => {
  it('a restart, then the hello does not list the session: ended, stopped; the queued input fails with it', async () => {
    const r = await rig();
    r.runner.hold('start');
    const id = openSession(r);
    const input = sendInput(r, id, 'one');
    await r.settle();
    r.db.transaction((tx) => r.sessions.stop(tx, id));
    r.restart();
    await r.settle();
    await r.tick(180_000);
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', endReason: 'stopped' });
    expect(r.taken).toMatchObject([
      { kind: 'ended', reason: 'stopped', lastEnd: { failed: [input], stopRequested: true } },
    ]);
    expect(r.runner.of('start', id)).toHaveLength(1);
  });

  it('the start is refused before it went out: ended, stopped; the queued input fails with it', async () => {
    const r = await rig();
    r.runner.hold('start');
    r.runner.hold('stop');
    const id = openSession(r);
    const input = sendInput(r, id, 'one');
    await r.settle();
    r.db.transaction((tx) => r.sessions.stop(tx, id));
    await r.settle();
    r.runner.pending('start')[0]!.resolve(fail('dispatcher_offline'));
    await r.settle();
    await r.tick(180_000);
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', endReason: 'stopped' });
    expect(r.taken).toMatchObject([
      { kind: 'ended', reason: 'stopped', lastEnd: { failed: [input], stopRequested: true } },
    ]);
    expect(r.runner.of('start', id)).toHaveLength(1);
  });
});
