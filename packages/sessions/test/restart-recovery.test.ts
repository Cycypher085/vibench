import { describe, expect, it } from '@vibench/test-kit';
import { claude, fail } from '../src/testing.ts';
import { eventsOf, running, sent, starts, working } from './support/flow.ts';
import { AUTO, DEVICE, rig, type Rig } from './support/host.ts';

// The server restarts in the middle of a recovery (kb/plans/coordinator/sessions-recovery.md criterion 7):
// the old instance is closed, a new one is made on the same database, the callbacks of the old one are
// dropped. Whatever the step, the session recovers once, the resume words go once and one recovered is
// handed over: what to send is in the database, not in memory.

/** A session at work with auto input on; its Dispatcher dies (the lost end is in the device's log, not sent yet). */
async function lostAtWork(): Promise<{ r: Rig; id: string }> {
  const r = await rig();
  const id = await running(r, { autoInput: AUTO });
  await working(r, id, 'one');
  r.runner.device(DEVICE).crash();
  return { r, id };
}

function once(r: Rig, id: string): void {
  expect(sent(r, id).filter((text) => text === 'go on')).toHaveLength(1);
  expect(eventsOf(r, 'recovered')).toHaveLength(1);
  expect(eventsOf(r, 'ended')).toHaveLength(1);
  expect(r.sessions.get(id)).toMatchObject({ status: 'running', recovering: false, recoveryFailed: null });
}

describe('a restart in the middle of a recovery', () => {
  it('queued, not claimed yet', async () => {
    const { r, id } = await lostAtWork();
    // The end comes in; the restart happens before the claim's microtask runs.
    r.runner.device(DEVICE).connect(r.sessions);
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', recovering: true });
    r.restart();
    await r.settle();
    expect(starts(r, id)).toHaveLength(2);
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    once(r, id);
  });

  it('claimed, its start not out yet', async () => {
    const { r, id } = await lostAtWork();
    r.runner.next('start', fail('dispatcher_offline'));
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ status: 'starting', recovering: false });
    r.restart();
    await r.settle();
    expect(starts(r, id)).toHaveLength(3);
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    once(r, id);
  });

  it('its start out, the device started it while the server was down', async () => {
    const { r, id } = await lostAtWork();
    r.runner.hold('start');
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    expect(starts(r, id)).toHaveLength(2);
    r.runner.device(DEVICE).disconnect();
    r.runner.release('start');
    r.runner.device(DEVICE).emit(id, claude.started());
    r.restart();
    await r.settle();
    expect(starts(r, id)).toHaveLength(2);
    once(r, id);
  });

  it('its start out, the device never got it', async () => {
    const { r, id } = await lostAtWork();
    r.runner.hold('start');
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    r.restart();
    await r.settle();
    expect(starts(r, id)).toHaveLength(3);
    r.runner.pending('start').at(-1)!.resolve();
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    once(r, id);
  });

  it('started, the words not sent yet', async () => {
    const { r, id } = await lostAtWork();
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    // started comes in; the restart happens before the send's microtask runs.
    r.runner.device(DEVICE).emit(id, claude.started());
    r.restart();
    await r.settle();
    expect(starts(r, id)).toHaveLength(2);
    once(r, id);
  });
});
