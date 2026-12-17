import { describe, expect, it } from '@vibench/test-kit';
import { claude } from '../src/testing.ts';
import { running } from './support/flow.ts';
import { AUTO, DEVICE, rig, sendInput, type Rig } from './support/host.ts';

// A usage limit's continue that went is not a wait (review cb-p4-rv R3; sessions-recovery.md「额度」: once an
// input goes, the wait read is not the usage limit; only the count of continues stays until a turn
// completes). Idle release holds back for the wait itself (phase waiting, decision 7), not for continuing:
// the turn after the continue may end with an error or be interrupted, and then nobody may send again.

const MINUTE = 60_000;
const LIMIT = 60 * MINUTE;

/** Hits the usage limit, then its user's input continues it; the turn of that input ends as given. */
async function continued(r: Rig, end: 'error' | 'interrupted' | undefined): Promise<string> {
  const id = await running(r, { autoInput: AUTO });
  sendInput(r, id, 'one');
  await r.settle();
  r.runner.device(DEVICE).emit(id, claude.rateLimit(new Date(Date.parse('2026-12-01T10:30:00.000Z'))));
  r.runner.device(DEVICE).emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'one')], end: 'usage_limit' }));
  await r.settle();
  if (end === undefined) return id;
  sendInput(r, id, 'two');
  await r.settle();
  expect(r.sessions.get(id)?.usage).toMatchObject({ phase: 'continuing' });
  r.runner
    .device(DEVICE)
    .emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'two')], end, errorText: 'overloaded' }));
  await r.settle();
  return id;
}

const stops = (r: Rig, id: string) => r.runner.of('stop', id).length;

describe('idle release after a usage limit’s continue', () => {
  it('the turn after the continue ends with an error: released after the limit; the count of continues stays', async () => {
    const r = await rig({ idleTimeoutMs: LIMIT });
    const id = await continued(r, 'error');
    expect(r.sessions.get(id)).toMatchObject({ wait: null, usage: { phase: 'continuing' } });
    await r.tick(10_000);
    await r.tick(LIMIT);
    expect(stops(r, id)).toBe(1);
    expect(r.sessions.get(id)?.usage).toMatchObject({ phase: 'continuing', rearms: 0 });
  });

  it('the turn after the continue is interrupted: released after the limit', async () => {
    const r = await rig({ idleTimeoutMs: LIMIT });
    const id = await continued(r, 'interrupted');
    await r.tick(10_000);
    await r.tick(LIMIT);
    expect(stops(r, id)).toBe(1);
  });

  it('control: still waiting for the limit, nothing continued: not released (decision 7)', async () => {
    const r = await rig({ idleTimeoutMs: 5 * MINUTE });
    const id = await continued(r, undefined);
    // Past the idle limit, before the continue is due (10:30 and its jitter).
    await r.tick(10_000);
    await r.tick(10 * MINUTE);
    expect(r.sessions.get(id)?.wait).toMatchObject({ kind: 'usage_limit' });
    expect(stops(r, id)).toBe(0);
  });
});
