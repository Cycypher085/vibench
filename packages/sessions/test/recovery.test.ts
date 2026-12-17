import { describe, expect, it } from '@vibench/test-kit';
import { claude } from '../src/testing.ts';
import { eventsOf, running, sent, starts, stopSession, turn } from './support/flow.ts';
import { DEVICE, kinds, rig, sendInput } from './support/host.ts';

// The one way back (kb/plans/coordinator/sessions-recovery.md「恢复的队列」「认领」, step 1): an ended
// session that has input to take is queued on its device; the queue claims one at a time, writes what the
// start is, and the start goes out through the same gates as every start.

describe('a session its user stopped takes an input', () => {
  it('comes back with the harness’s resume of the same session, and the input goes once it started', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    stopSession(r, id);
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', endReason: 'stopped', recovering: false });

    const two = sendInput(r, id, 'two');
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', recovering: true });
    await r.settle();
    expect(starts(r, id)).toHaveLength(2);
    expect(starts(r, id)[1]).toMatchObject({ resume: { agent: 'claude', agentSessionId: 'claude-session' } });
    expect(starts(r, id)[1]!.firstSeq).toBeGreaterThan(starts(r, id)[0]!.firstSeq ?? 1);
    expect(sent(r, id)).toEqual(['one']);
    expect(r.sessions.get(id)).toMatchObject({ status: 'starting', recovering: false });

    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    expect(sent(r, id)).toEqual(['one', 'two']);
    expect(r.sessions.get(id)).toMatchObject({ status: 'running', endReason: null, stopRequested: false, runSeq: 2 });
    expect(r.sessions.input(id, two)?.delivery).toBe('delivered');
    // A stopped session that comes back reports a start, not a recovery.
    expect(kinds(r.taken)).toEqual(['started', 'turn_ended', 'ended', 'started']);
  });

  it('one that never took an input starts anew: there is nothing the harness kept', async () => {
    const r = await rig();
    const id = await running(r);
    stopSession(r, id);
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.settle();
    sendInput(r, id, 'one');
    await r.settle();
    expect(starts(r, id)).toHaveLength(2);
    expect(starts(r, id)[1]!.resume).toBeUndefined();
  });

  it('a dead session still refuses it', async () => {
    const r = await rig();
    r.runner.next('start', { ok: false, error: { code: 'cwd_not_found', message: 'no such directory' } });
    const id = await running(r);
    expect(r.sessions.get(id)?.dead).toBe(true);
    expect(() => sendInput(r, id, 'one')).toThrow(/cannot be used/);
  });
});

describe('the device’s queue', () => {
  async function stoppedTwo() {
    const r = await rig();
    const a = await running(r, {}, 'claude-a');
    await turn(r, a, 'a1');
    const b = await running(r, {}, 'claude-b');
    await turn(r, b, 'b1');
    for (const id of [a, b]) {
      stopSession(r, id);
      await r.settle();
      r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    }
    await r.settle();
    return { r, a, b };
  }

  it('two sessions to come back: one start at a time, the next once the first started', async () => {
    const { r, a, b } = await stoppedTwo();
    sendInput(r, a, 'a2');
    sendInput(r, b, 'b2');
    await r.settle();
    expect([starts(r, a).length, starts(r, b).length]).toEqual([2, 1]);
    await r.tick(1000);
    expect(starts(r, b)).toHaveLength(1);
    r.runner.device(DEVICE).emit(a, claude.started({ agentSessionId: 'claude-a' }));
    await r.settle();
    expect(starts(r, b)).toHaveLength(2);
    expect(r.sessions.get(b)).toMatchObject({ recovering: false, status: 'starting' });
  });

  it('nothing is claimed while the device is offline; it is claimed once the device is back', async () => {
    const { r, a } = await stoppedTwo();
    r.runner.device(DEVICE).disconnect();
    sendInput(r, a, 'a2');
    await r.tick(5000);
    expect(starts(r, a)).toHaveLength(1);
    expect(r.sessions.get(a)).toMatchObject({ status: 'ended', recovering: true });
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    expect(starts(r, a)).toHaveLength(2);
  });

  it('the queue is the database: after a restart it is claimed all the same', async () => {
    const { r, a } = await stoppedTwo();
    r.runner.device(DEVICE).disconnect();
    sendInput(r, a, 'a2');
    await r.settle();
    r.restart();
    await r.settle();
    expect(starts(r, a)).toHaveLength(2);
    r.runner.device(DEVICE).emit(a, claude.started({ agentSessionId: 'claude-a' }));
    await r.settle();
    expect(sent(r, a)).toEqual(['a1', 'a2']);
    expect(eventsOf(r, 'started')).toHaveLength(3);
  });
});
