import { describe, expect, it } from '@vibench/test-kit';
import { claude, fail } from '../src/testing.ts';
import { eventsOf, running, sent, starts, stopSession, turn, working } from './support/flow.ts';
import { AUTO, DEVICE, kinds, rig, sendInput, type Rig } from './support/host.ts';

// A stop on a session whose process is gone (kb/plans/coordinator/sessions-recovery.md「进程没了之后」, the
// stop_requested row; the user's criterion 3): everything automatic on it is cancelled; the inputs it
// had queued fail; an input after the stop brings it back.

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** A session that handled a turn and is lost with an input queued while its device is gone. */
async function lostWithAnInput(r: Rig, id: string): Promise<string> {
  const device = r.runner.device(DEVICE);
  device.disconnect();
  const two = sendInput(r, id, 'two');
  await r.settle();
  device.crash();
  device.connect(r.sessions);
  device.disconnect();
  await r.settle();
  return two;
}

describe('a stop on an ended session', () => {
  it('queued to come back: taken out of the queue; its queued input fails; the device back, nothing starts', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    r.runner.hold('start');
    const two = await lostWithAnInput(r, id);
    r.runner.release('start');
    r.runner.device(DEVICE).connect(r.sessions);
    // The end is in, the device gone again before the claim: queued, waiting for the device.
    r.runner.device(DEVICE).disconnect();
    await r.settle();
    const before = starts(r, id).length;
    stopSession(r, id);
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', recovering: false, stopRequested: true, wait: null });
    expect(r.sessions.input(id, two)?.delivery).toBe('failed');
    expect(eventsOf(r, 'input_failed')).toMatchObject([{ input: two, error: { code: 'session_ended' } }]);
    r.runner.device(DEVICE).connect(r.sessions);
    await r.tick(MINUTE);
    expect(starts(r, id)).toHaveLength(before);
    expect(eventsOf(r, 'ended')).toHaveLength(1);
  });

  it('a reported device wait ends without a resumed', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    await lostWithAnInput(r, id);
    await r.tick(31 * SECOND);
    expect(eventsOf(r, 'waiting')).toHaveLength(1);
    stopSession(r, id);
    await r.settle();
    r.runner.device(DEVICE).connect(r.sessions);
    await r.tick(MINUTE);
    expect(eventsOf(r, 'resumed')).toEqual([]);
    expect(r.sessions.get(id)?.wait).toBeNull();
  });

  it('a usage limit’s plan is cancelled: nothing when its time comes', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    sendInput(r, id, 'one');
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.rateLimit(new Date(Date.parse('2026-12-01T10:30:00.000Z'))));
    r.runner.device(DEVICE).emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'one')], end: 'usage_limit' }));
    await r.settle();
    r.runner.device(DEVICE).crash();
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', wait: { kind: 'usage_limit' } });
    stopSession(r, id);
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ wait: null, usage: null });
    await r.tick(60 * MINUTE);
    expect(starts(r, id)).toHaveLength(1);
    expect(eventsOf(r, 'resumed')).toEqual([]);
  });

  it('an input after the stop brings it back', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    await lostWithAnInput(r, id);
    stopSession(r, id);
    await r.settle();
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    sendInput(r, id, 'three');
    await r.settle();
    expect(starts(r, id)).toHaveLength(2);
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    expect(sent(r, id)).toEqual(['one', 'three']);
    expect(r.sessions.get(id)).toMatchObject({ status: 'running', stopRequested: false });
  });

  it('a recovery claimed, its start not out yet: back to ended; no second ended; its resume words fail quietly; the queue goes on', async () => {
    const r = await rig();
    const a = await running(r, { autoInput: AUTO }, 'claude-a');
    await working(r, a, 'a1');
    const b = await running(r, {}, 'claude-b');
    await turn(r, b, 'b1');
    r.runner.device(DEVICE).disconnect();
    sendInput(r, b, 'b2');
    await r.settle();
    r.runner.next('start', fail('dispatcher_offline'));
    r.runner.device(DEVICE).crash();
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    expect(r.sessions.get(a)).toMatchObject({ status: 'starting' });
    expect(starts(r, b)).toHaveLength(1);
    stopSession(r, a);
    await r.settle();
    expect(r.sessions.get(a)).toMatchObject({ status: 'ended', stopRequested: true, recovering: false });
    expect(eventsOf(r, 'ended').filter((event) => event.sessionId === a)).toHaveLength(1);
    expect(eventsOf(r, 'input_failed')).toEqual([]);
    expect(starts(r, b)).toHaveLength(2);
    await r.tick(MINUTE);
    expect(starts(r, a)).toHaveLength(2);
    expect(kinds(r.taken).filter((kind) => kind === 'recovery_failed')).toEqual([]);
  });

  it('twice: nothing more', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    await lostWithAnInput(r, id);
    stopSession(r, id);
    stopSession(r, id);
    await r.settle();
    expect(eventsOf(r, 'input_failed')).toHaveLength(1);
  });
});
