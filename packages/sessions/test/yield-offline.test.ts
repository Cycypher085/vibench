import { describe, expect, it } from '@vibench/test-kit';
import { claude } from '../src/testing.ts';
import { eventsOf, running } from './support/flow.ts';
import { AUTO, DEVICE, rig, sendInput, type Rig } from './support/host.ts';

// A recovery that yields to the usage limit once its device can be reached again (review cb-p4-rv R6):
// the device wait it reported is over then, with its resumed, not when the limit's time comes and the
// continue is claimed. What is read stays the usage limit until the continue goes.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const START = Date.parse('2026-12-01T10:00:00.000Z');
const at = (ms: number) => new Date(START + ms).toISOString();

/** At work (a background task) while waiting for the limit (continue at 10:30); the Dispatcher exits gracefully. */
async function exitedWhileWaiting(r: Rig): Promise<string> {
  const id = await running(r, { autoInput: AUTO });
  sendInput(r, id, 'one');
  await r.settle();
  r.runner.device(DEVICE).emit(id, claude.rateLimit(new Date(START + 30 * MINUTE)));
  r.runner.device(DEVICE).emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'one')], end: 'usage_limit' }));
  await r.settle();
  r.runner.device(DEVICE).emit(id, claude.background(1));
  await r.settle();
  r.runner.device(DEVICE).shutdown();
  await r.settle();
  await r.tick(31 * SECOND);
  expect(eventsOf(r, 'waiting')).toMatchObject([{ wait: 'device_offline' }]);
  return id;
}

describe('a reported device wait, then the recovery yields to the usage limit', () => {
  it('the device back: resumed at once; the wait read is the usage limit; nothing more at the continue', async () => {
    const r = await rig();
    const id = await exitedWhileWaiting(r);
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    expect(eventsOf(r, 'resumed')).toMatchObject([{ wait: 'device_offline', at: at(31 * SECOND) }]);
    expect(r.sessions.get(id)?.wait).toMatchObject({ kind: 'usage_limit' });
    await r.tick(31 * MINUTE);
    // The usage limit's own resumed comes with the continue; the device's is not written again.
    expect(eventsOf(r, 'resumed').map((event) => event.wait)).toEqual(['device_offline', 'usage_limit']);
  });

  it('control: the device still gone: no resumed', async () => {
    const r = await rig();
    await exitedWhileWaiting(r);
    await r.tick(5 * MINUTE);
    expect(eventsOf(r, 'resumed')).toEqual([]);
  });
});
