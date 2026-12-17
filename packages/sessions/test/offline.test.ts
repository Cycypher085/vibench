import { describe, expect, it } from '@vibench/test-kit';
import { claude } from '../src/testing.ts';
import { eventsOf, running, sent, starts, stopSession, turn } from './support/flow.ts';
import { DEVICE, kinds, openSession, rig, sendInput, type Rig } from './support/host.ts';

// A device the session cannot reach (kb/plans/coordinator/sessions-recovery.md「设备够不着」, criterion 11):
// starts and inputs are kept; a wait longer than the grace (30 s from the first command that could not
// go) is reported, and its end once the device is back and caught up.

const SECOND = 1000;
const START = Date.parse('2026-12-01T10:00:00.000Z');
const at = (ms: number) => new Date(START + ms).toISOString();

/** A session that handled one turn, its device gone at the clock's start. */
async function offline(): Promise<{ r: Rig; id: string }> {
  const r = await rig();
  const id = await running(r);
  await turn(r, id, 'one');
  r.clock.at = START;
  r.runner.device(DEVICE).disconnect();
  return { r, id };
}

describe('an input to a session on a device that is gone', () => {
  it('kept; the device back within the grace: it goes, nothing reported', async () => {
    const { r, id } = await offline();
    sendInput(r, id, 'two');
    await r.settle();
    await r.tick(10 * SECOND);
    expect(sent(r, id)).toEqual(['one']);
    r.runner.device(DEVICE).connect(r.sessions);
    await r.tick(30 * SECOND);
    expect(sent(r, id)).toEqual(['one', 'two']);
    expect(eventsOf(r, 'waiting')).toEqual([]);
    expect(eventsOf(r, 'resumed')).toEqual([]);
  });

  it('longer than the grace: waiting (not at exactly 30 s); resumed once it is back, before the input goes', async () => {
    const { r, id } = await offline();
    const two = sendInput(r, id, 'two');
    await r.settle();
    await r.tick(30 * SECOND);
    expect(eventsOf(r, 'waiting')).toEqual([]);
    expect(r.sessions.get(id)?.wait).toBeNull();
    await r.tick(1);
    expect(eventsOf(r, 'waiting')).toEqual([
      expect.objectContaining({ wait: 'device_offline', since: at(0), inputs: [two], waitSeq: 1 }),
    ]);
    expect(r.sessions.get(id)?.wait).toEqual({
      kind: 'device_offline',
      since: at(0),
      until: null,
      manual: false,
      manualReason: null,
    });
    await r.tick(60 * SECOND);
    expect(eventsOf(r, 'waiting')).toHaveLength(1);
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    expect(eventsOf(r, 'resumed')).toEqual([expect.objectContaining({ wait: 'device_offline', waitSeq: 1 })]);
    expect(kinds(r.taken).slice(-2)).toEqual(['waiting', 'resumed']);
    expect(sent(r, id)).toEqual(['one', 'two']);
    expect(r.sessions.get(id)?.wait).toBeNull();
  });

  it('back but its old events still coming: resumed only once they are in', async () => {
    const { r, id } = await offline();
    r.runner.device(DEVICE).emit(id, claude.text('meanwhile'));
    sendInput(r, id, 'two');
    await r.settle();
    await r.tick(31 * SECOND);
    r.runner.device(DEVICE).connect(r.sessions, { replay: false });
    await r.tick(SECOND);
    expect(eventsOf(r, 'resumed')).toEqual([]);
    expect(sent(r, id)).toEqual(['one']);
    r.runner.device(DEVICE).replay(id);
    await r.settle();
    expect(eventsOf(r, 'resumed')).toHaveLength(1);
    expect(sent(r, id)).toEqual(['one', 'two']);
  });

  it('a server restart 20 s in does not move its since: reported 15 s later', async () => {
    const { r, id } = await offline();
    sendInput(r, id, 'two');
    await r.settle();
    await r.tick(20 * SECOND);
    r.restart({ connect: false });
    await r.tick(15 * SECOND);
    expect(eventsOf(r, 'waiting')).toEqual([expect.objectContaining({ since: at(0) })]);
  });

  it('a new session: its start is kept, not failed; reported like an input', async () => {
    const r = await rig();
    r.runner.device(DEVICE).disconnect();
    const id = openSession(r);
    await r.settle();
    await r.tick(31 * SECOND);
    expect(starts(r, id)).toEqual([]);
    expect(eventsOf(r, 'start_failed')).toEqual([]);
    expect(eventsOf(r, 'waiting')).toEqual([expect.objectContaining({ wait: 'device_offline', inputs: [] })]);
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    expect(starts(r, id)).toHaveLength(1);
    expect(eventsOf(r, 'resumed')).toHaveLength(1);
  });

  it('stopped after it was reported: no resumed; the ended is its end', async () => {
    const { r, id } = await offline();
    sendInput(r, id, 'two');
    await r.settle();
    await r.tick(31 * SECOND);
    stopSession(r, id);
    await r.settle();
    expect(r.sessions.get(id)?.wait).toBeNull();
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.tick(60 * SECOND);
    expect(eventsOf(r, 'resumed')).toEqual([]);
    expect(eventsOf(r, 'ended')).toMatchObject([{ reason: 'stopped' }]);
  });

  it('a session that has to come back while its device is gone: reported, then it comes back', async () => {
    const { r, id } = await offline();
    r.runner.device(DEVICE).crash();
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    r.runner.device(DEVICE).disconnect();
    const two = sendInput(r, id, 'two');
    await r.settle();
    await r.tick(31 * SECOND);
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', recovering: true });
    expect(eventsOf(r, 'waiting')).toEqual([expect.objectContaining({ wait: 'device_offline', inputs: [two] })]);
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    expect(eventsOf(r, 'resumed')).toHaveLength(1);
    expect(starts(r, id)).toHaveLength(2);
  });
});
