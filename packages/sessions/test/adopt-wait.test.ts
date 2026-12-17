import { describe, expect, it } from '@vibench/test-kit';
import { fail } from '../src/testing.ts';
import { eventsOf, running, sent, turn } from './support/flow.ts';
import { DEVICE, rig, sendInput, type Rig } from './support/host.ts';

// The hand-over of a wait (sessions-on-device.md D15, question 1「等待的交接」; step 5). The server's proxy
// reported a device wait with a negative number while the device was away; the first command after brings it
// along, and the device takes it over: from there the package's own rules end it, with the number it came with.

const SECOND = 1000;
const START = Date.parse('2026-12-01T10:00:00.000Z');
const at = (ms: number) => new Date(START + ms).toISOString();

/** The device runs the proxy's send that brings the wait: adoptWait, then send, in one transaction. */
function sendWith(r: Rig, id: string, text: string, wait: { since: string; waitSeq: number }): string {
  return r.db.transaction((tx) => {
    r.sessions.adoptWait(tx, id, wait);
    return r.sessions.send(tx, id, text);
  });
}

const waits = (r: Rig) => [
  ...eventsOf(r, 'waiting').map((event) => ['waiting', event.wait, event.since, event.waitSeq]),
  ...eventsOf(r, 'resumed').map((event) => ['resumed', event.wait, event.waitSeq]),
];

describe('adoptWait', () => {
  it('the gate open: resumed at once, with the number it came with', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    r.clock.advance(60 * SECOND);
    sendWith(r, id, 'two', { since: at(10 * SECOND), waitSeq: -1 });
    await r.settle();
    expect(waits(r)).toEqual([['resumed', 'device_offline', -1]]);
    expect(sent(r, id)).toEqual(['one', 'two']);
    expect(r.sessions.get(id)?.wait).toBeNull();
  });

  it('Claude paused: reported again as claude_halted with the same since; one resumed once the pause is over', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    r.runner.device(DEVICE).halted = true;
    r.clock.advance(60 * SECOND);
    sendWith(r, id, 'two', { since: at(10 * SECOND), waitSeq: -1 });
    await r.settle();
    await r.tick(SECOND);
    expect(waits(r)).toEqual([['waiting', 'claude_halted', at(10 * SECOND), 1]]);
    expect(r.sessions.get(id)?.wait).toMatchObject({ kind: 'claude_halted', since: at(10 * SECOND) });
    r.runner.device(DEVICE).halted = false;
    await r.tick(SECOND);
    expect(waits(r)).toEqual([
      ['waiting', 'claude_halted', at(10 * SECOND), 1],
      ['resumed', 'claude_halted', 1],
    ]);
    expect(sent(r, id)).toEqual(['one', 'two']);
  });

  it('the device had reported claude_halted itself: taken over all the same, reported again once; the last resumed has that number', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    r.runner.device(DEVICE).halted = true;
    sendInput(r, id, 'two');
    await r.settle();
    await r.tick(31 * SECOND);
    expect(waits(r)).toEqual([['waiting', 'claude_halted', at(0), 1]]);
    // The proxy's wait began earlier than the device's own: the earlier since stays.
    sendWith(r, id, 'three', { since: at(-5 * SECOND), waitSeq: -2 });
    await r.settle();
    await r.tick(SECOND);
    expect(waits(r)).toEqual([
      ['waiting', 'claude_halted', at(0), 1],
      ['waiting', 'claude_halted', at(-5 * SECOND), 2],
    ]);
    r.runner.device(DEVICE).halted = false;
    await r.tick(SECOND);
    expect(waits(r).at(-1)).toEqual(['resumed', 'claude_halted', 2]);
    expect(eventsOf(r, 'resumed')).toHaveLength(1);
    expect(sent(r, id)).toEqual(['one', 'two', 'three']);
  });

  it('a later since than the wait on the row: the row’s stays; the refusal is kept', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.device(DEVICE).halted = true;
    sendInput(r, id, 'one');
    await r.settle();
    const before = r.client.prepare('SELECT offline FROM as_sessions WHERE id = ?').get(id) as { offline: string };
    sendWith(r, id, 'two', { since: at(20 * SECOND), waitSeq: -1 });
    const after = r.client.prepare('SELECT offline FROM as_sessions WHERE id = ?').get(id) as { offline: string };
    expect(JSON.parse(after.offline)).toEqual({
      ...JSON.parse(before.offline),
      since: JSON.parse(before.offline).since,
      reported: 'device_offline',
      seq: -1,
    });
  });

  it('the Dispatcher had refused for a pause that is over: no waiting of that kind while the command that brings the wait is on its way (review S3)', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    r.runner.next('send', fail('claude_halted'));
    sendInput(r, id, 'two');
    await r.settle();
    r.runner.hold('send');
    r.clock.advance(60 * SECOND);
    sendWith(r, id, 'three', { since: at(-5 * SECOND), waitSeq: -1 });
    await r.settle();
    await r.tick(SECOND);
    await r.tick(SECOND);
    expect(waits(r)).toEqual([]);
    r.runner.release('send');
    await r.settle();
    expect(waits(r)).toEqual([['resumed', 'device_offline', -1]]);
    // 'two' twice: refused once, then sent with 'three'.
    expect(sent(r, id)).toEqual(['one', 'two', 'two', 'three']);
  });

  it('a session that is not there: not_found', async () => {
    const r = await rig();
    expect(() => r.db.transaction((tx) => r.sessions.adoptWait(tx, 'as_none', { since: at(0), waitSeq: -1 }))).toThrow(
      expect.objectContaining({ code: 'not_found' }),
    );
  });
});
