import { describe, expect, it } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import { asSessions } from '../src/index.ts';
import { claude } from '../src/testing.ts';
import { eventsOf, running, sent, starts, turn } from './support/flow.ts';
import { AUTO, DEVICE, OWNER, rig, sendInput, type Rig } from './support/host.ts';

// The two waits kept apart (kb/plans/coordinator/sessions-recovery.md「等待分两样存」, criteria 12 and 13):
// a read gives the most pressing one, a change of it is reported once, and what is read during a wait
// is what its events say, also when the events are delivered later.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const START = Date.parse('2026-12-01T10:00:00.000Z');
const at = (ms: number) => new Date(START + ms).toISOString();

async function hit(r: Rig, id: string, text: string): Promise<void> {
  sendInput(r, id, text);
  await r.settle();
  r.runner.device(DEVICE).emit(id, claude.rateLimit(new Date(START + 30 * MINUTE)));
  r.runner.device(DEVICE).emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, text)], end: 'usage_limit' }));
  await r.settle();
}

/** Events stay in the outbox: the handler takes nothing. */
function holdEvents(r: Rig): void {
  r.sessions.onEvent(OWNER, () => {});
}

/** The user takes events again, those held first. */
async function takeEvents(r: Rig): Promise<void> {
  r.sessions.onEvent(OWNER, (event) => {
    r.db.transaction((tx) => {
      if (r.sessions.consume(tx, event.id)) r.taken.push(event);
    });
  });
  await r.settle();
}

describe('both at once (criterion 12)', () => {
  it('waiting for the limit, the process gone; an input while the device is gone: one device wait reported; the input goes once it is back; one continue counted', async () => {
    const r = await rig();
    const id = await running(r);
    await hit(r, id, 'one');
    r.runner.device(DEVICE).crash();
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    r.runner.device(DEVICE).disconnect();
    expect(r.sessions.get(id)?.wait).toMatchObject({ kind: 'usage_limit' });
    const two = sendInput(r, id, 'two');
    await r.settle();
    await r.tick(31 * SECOND);
    expect(eventsOf(r, 'waiting')).toEqual([expect.objectContaining({ wait: 'device_offline', inputs: [two] })]);
    expect(r.sessions.get(id)?.wait).toMatchObject({ kind: 'device_offline' });
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    expect(starts(r, id)).toHaveLength(2);
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    expect(sent(r, id)).toEqual(['one', 'two']);
    expect(eventsOf(r, 'waiting')).toHaveLength(1);
    expect(eventsOf(r, 'resumed')).toHaveLength(1);
    expect(r.sessions.get(id)?.usage).toMatchObject({ phase: 'continuing', rearms: 0 });
  });

  it('a reported device wait; the device back while Claude is paused: waiting once more, the same since; one resumed with the latest waitSeq', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    r.runner.device(DEVICE).disconnect();
    sendInput(r, id, 'two');
    await r.settle();
    await r.tick(31 * SECOND);
    r.runner.device(DEVICE).halted = true;
    r.runner.device(DEVICE).connect(r.sessions);
    await r.tick(SECOND);
    expect(eventsOf(r, 'waiting').map((event) => [event.wait, event.since, event.waitSeq])).toEqual([
      ['device_offline', at(0), 1],
      ['claude_halted', at(0), 2],
    ]);
    expect(r.sessions.get(id)?.wait).toMatchObject({ kind: 'claude_halted', since: at(0) });
    r.runner.device(DEVICE).unhalt();
    await r.tick();
    expect(eventsOf(r, 'resumed')).toEqual([expect.objectContaining({ wait: 'claude_halted', waitSeq: 2 })]);
    expect(sent(r, id)).toEqual(['one', 'two']);
  });

  it('a read gives the usage limit before a reported device wait', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    await hit(r, id, 'one');
    r.db
      .update(asSessions)
      .set({ offline: { since: at(0), reported: 'device_offline', refused: null } })
      .where(eq(asSessions.id, id))
      .run();
    expect(r.sessions.get(id)?.wait).toMatchObject({ kind: 'usage_limit', until: at(31 * MINUTE) });
  });
});

describe('what is read and what the events say (criterion 13)', () => {
  it('a usage limit: since and until are the turn_ended’s', async () => {
    const r = await rig();
    const id = await running(r);
    await hit(r, id, 'one');
    const [ended] = eventsOf(r, 'turn_ended');
    expect(r.sessions.get(id)?.wait).toMatchObject({ since: ended!.at, until: ended!.limit!.continueAt });
  });

  it('a device wait, its events held and delivered later: as they were written', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    holdEvents(r);
    r.runner.device(DEVICE).disconnect();
    const two = sendInput(r, id, 'two');
    await r.settle();
    await r.tick(31 * SECOND);
    const read = r.sessions.get(id)!.wait!;
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    sendInput(r, id, 'three');
    await r.tick(MINUTE);
    expect(eventsOf(r, 'waiting')).toEqual([]);
    await takeEvents(r);
    expect(eventsOf(r, 'waiting')).toEqual([
      expect.objectContaining({ wait: read.kind, since: read.since, inputs: [two], at: at(31 * SECOND) }),
    ]);
    expect(eventsOf(r, 'resumed')).toEqual([expect.objectContaining({ wait: 'device_offline', at: at(31 * SECOND) })]);
  });
});
