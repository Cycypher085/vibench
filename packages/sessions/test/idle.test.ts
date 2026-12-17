import { describe, expect, it } from '@vibench/test-kit';
import { claude, fail } from '../src/testing.ts';
import { eventsOf, running, sent, starts, turn } from './support/flow.ts';
import { AUTO, DEVICE, kinds, rig, sendInput, type Rig } from './support/host.ts';

// Idle release (kb/plans/coordinator/sessions-recovery.md「空闲释放」, criterion 1): a session quiet past
// the time limit has its process stopped, the end is released, and the next input brings it back first.

const MINUTE = 60_000;
const LIMIT = 60 * MINUTE;

/** A session whose one turn is over and settled: quiet since the turn's end. */
async function quiet(options: { idleTimeoutMs?: number } = {}): Promise<{ r: Rig; id: string }> {
  const r = await rig({ idleTimeoutMs: options.idleTimeoutMs ?? LIMIT });
  const id = await running(r, { autoInput: AUTO });
  await turn(r, id, 'one');
  return { r, id };
}

function stops(r: Rig, id: string): number {
  return r.runner.order(id).filter((name) => name === 'stop').length;
}

describe('the time limit', () => {
  it('quiet for the limit: its process is stopped; the end is released, nothing comes back on its own', async () => {
    const { r, id } = await quiet();
    await r.tick(LIMIT - 1);
    expect(stops(r, id)).toBe(0);
    await r.tick(1);
    expect(stops(r, id)).toBe(1);
    expect(r.sessions.get(id)?.status).toBe('running');
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.tick(10 * MINUTE);
    expect(eventsOf(r, 'ended')).toMatchObject([{ reason: 'released', lastEnd: { wasWorking: false, queued: [] } }]);
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', endReason: 'released', recovering: false });
    expect(starts(r, id)).toHaveLength(1);
  });

  it('the next input brings it back first (a resume), then goes; started, not recovered', async () => {
    const { r, id } = await quiet();
    await r.tick(LIMIT);
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.settle();
    sendInput(r, id, 'two');
    await r.settle();
    expect(starts(r, id)).toHaveLength(2);
    expect(starts(r, id)[1]!.resume).toEqual({ agent: 'claude', agentSessionId: 'claude-session' });
    expect(sent(r, id)).toEqual(['one']);
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    expect(sent(r, id)).toEqual(['one', 'two']);
    expect(kinds(r.taken)).toEqual(['started', 'turn_ended', 'settled', 'ended', 'started']);
  });

  it('0 is off', async () => {
    const { r, id } = await quiet({ idleTimeoutMs: 0 });
    await r.tick(24 * LIMIT);
    expect(stops(r, id)).toBe(0);
  });

  it('a session that never worked counts from its start', async () => {
    const r = await rig({ idleTimeoutMs: LIMIT });
    const id = await running(r);
    await r.tick(LIMIT - 1);
    expect(stops(r, id)).toBe(0);
    await r.tick(1);
    expect(stops(r, id)).toBe(1);
  });

  it('work since resets it: counted from the later quiet', async () => {
    const { r, id } = await quiet();
    await r.tick(30 * MINUTE);
    await turn(r, id, 'two');
    await r.tick(LIMIT - 1);
    expect(stops(r, id)).toBe(0);
  });
});

describe('what holds it back', () => {
  it('at work: a background task running', async () => {
    const r = await rig({ idleTimeoutMs: LIMIT });
    const id = await running(r);
    await turn(r, id, 'one', { background: 1 });
    await r.tick(2 * LIMIT);
    expect(stops(r, id)).toBe(0);
  });

  it('the device cannot be reached; once it can, it goes', async () => {
    const { r, id } = await quiet();
    r.runner.device(DEVICE).disconnect();
    await r.tick(2 * LIMIT);
    expect(stops(r, id)).toBe(0);
    r.runner.device(DEVICE).connect(r.sessions);
    await r.tick(MINUTE);
    expect(stops(r, id)).toBe(1);
  });

  it('a stop asked by its user is not a release', async () => {
    const { r, id } = await quiet();
    r.db.transaction((tx) => r.sessions.stop(tx, id));
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.tick(2 * LIMIT);
    expect(eventsOf(r, 'ended')).toMatchObject([{ reason: 'stopped' }]);
  });
});

describe('during a release', () => {
  it('an input that comes meanwhile is held; the session comes back with it after the end', async () => {
    const { r, id } = await quiet();
    await r.tick(LIMIT);
    const two = sendInput(r, id, 'two');
    await r.settle();
    expect(sent(r, id)).toEqual(['one']);
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.settle();
    expect(eventsOf(r, 'ended')).toMatchObject([{ reason: 'released', lastEnd: { queued: [two] } }]);
    expect(starts(r, id)).toHaveLength(2);
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    expect(sent(r, id)).toEqual(['one', 'two']);
    expect(eventsOf(r, 'recovered')).toEqual([]);
  });

  it('the stop finds no such session: released at once', async () => {
    const { r, id } = await quiet();
    r.runner.next('stop', fail('session_not_found'));
    await r.tick(LIMIT);
    expect(eventsOf(r, 'ended')).toMatchObject([{ reason: 'released' }]);
  });

  it('the stop gets no answer: the release is withdrawn, the held input goes', async () => {
    const { r, id } = await quiet();
    r.runner.hold('stop');
    await r.tick(LIMIT);
    sendInput(r, id, 'two');
    await r.settle();
    expect(sent(r, id)).toEqual(['one']);
    r.runner.pending('stop')[0]!.resolve(fail('command_timeout'));
    await r.settle();
    expect(sent(r, id)).toEqual(['one', 'two']);
    expect(r.sessions.get(id)?.status).toBe('running');
  });

  it('the stop was refused before it went out: the release is withdrawn', async () => {
    const { r, id } = await quiet();
    r.runner.next('stop', fail('dispatcher_offline'));
    await r.tick(LIMIT);
    sendInput(r, id, 'two');
    await r.settle();
    expect(sent(r, id)).toEqual(['one', 'two']);
  });

  it('the end after a withdrawn release is an unasked stop: lost, not at work, waits for the next input', async () => {
    const { r, id } = await quiet();
    r.runner.next('stop', fail('command_timeout'));
    await r.tick(LIMIT);
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.tick(MINUTE);
    expect(eventsOf(r, 'ended')).toMatchObject([{ reason: 'lost', lastEnd: { wasWorking: false } }]);
    expect(starts(r, id)).toHaveLength(1);
  });

  it('a server restart withdraws it, and does not send the stop again', async () => {
    const { r, id } = await quiet();
    r.runner.hold('stop');
    await r.tick(LIMIT);
    sendInput(r, id, 'two');
    await r.settle();
    r.restart();
    await r.settle();
    expect(stops(r, id)).toBe(1);
    expect(sent(r, id)).toEqual(['one', 'two']);
    expect(r.sessions.get(id)?.status).toBe('running');
  });
});
