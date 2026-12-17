import { describe, expect, it } from '@vibench/test-kit';
import type { AutoInput } from '../src/index.ts';
import { claude } from '../src/testing.ts';
import { eventsOf, running, sent, turn, working } from './support/flow.ts';
import { DEVICE, rig, sendInput, type Rig } from './support/host.ts';

// The words the package sends of its own (kb/plans/coordinator/sessions-recovery.md「自动送话」, criterion
// 10 of the user's list): the text and origin are what the user gave when it opened the session; the
// resume words with lost background tasks fill in their count.

const WORDS: AutoInput = {
  resume: { text: 'carry on', textWithLost: '{count} tasks were lost ({count}); carry on', origin: 'coordinator' },
  continue: { text: 'limit is over, continue', origin: 'router' },
};

function userMessages(r: Rig, id: string) {
  return r.sessions.items(id).items.filter((item) => item.kind === 'user_message');
}

async function lostAndBack(r: Rig, id: string): Promise<void> {
  r.runner.device(DEVICE).crash();
  r.runner.device(DEVICE).connect(r.sessions);
  await r.settle();
  r.runner.device(DEVICE).emit(id, claude.started());
  await r.settle();
}

describe('the resume words', () => {
  it('no task lost: its text, with its origin', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: WORDS });
    await working(r, id, 'one');
    await lostAndBack(r, id);
    expect(sent(r, id)).toEqual(['one', 'carry on']);
    expect(userMessages(r, id).at(-1)).toMatchObject({ text: 'carry on', origin: 'coordinator' });
  });

  it('tasks lost: the other text, the count put in each place', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: WORDS });
    await turn(r, id, 'one', { background: 3 });
    await lostAndBack(r, id);
    expect(sent(r, id)).toEqual(['one', '3 tasks were lost (3); carry on']);
    expect(userMessages(r, id).at(-1)).toMatchObject({ origin: 'coordinator' });
  });

  it('the user’s own input keeps its own origin, or none', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: WORDS });
    sendInput(r, id, 'mine');
    r.db.transaction((tx) => r.sessions.send(tx, id, 'theirs', { origin: 'router' }));
    await r.settle();
    const [mine, theirs] = userMessages(r, id);
    expect(mine).not.toHaveProperty('origin');
    expect(theirs).toMatchObject({ origin: 'router' });
  });
});

describe('the continue words', () => {
  it('its text, with its origin', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: WORDS });
    sendInput(r, id, 'one');
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.rateLimit(new Date(Date.parse('2026-12-01T10:30:00.000Z'))));
    r.runner.device(DEVICE).emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'one')], end: 'usage_limit' }));
    await r.settle();
    await r.tick(31 * 60_000);
    expect(sent(r, id)).toEqual(['one', 'limit is over, continue']);
    expect(userMessages(r, id).at(-1)).toMatchObject({ text: 'limit is over, continue', origin: 'router' });
  });
});

// Never listed (「包自己写的话在哪都不列」): a stop's cases are in stop-own.test.ts, a failed recovery's in
// claim.test.ts; here an end that fails what is queued.
describe('the package’s own words on an end that fails the queued inputs', () => {
  it('a live process’s continue, held by the device gone, the process failing meanwhile: only the user’s input listed', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: WORDS });
    sendInput(r, id, 'one');
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.rateLimit(new Date(Date.parse('2026-12-01T10:30:00.000Z'))));
    r.runner.device(DEVICE).emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'one')], end: 'usage_limit' }));
    await r.settle();
    r.runner.device(DEVICE).disconnect();
    await r.tick(31 * 60_000);
    expect(r.sessions.get(id)).toMatchObject({ status: 'running', usage: { phase: 'continuing' } });
    const two = sendInput(r, id, 'two');
    await r.settle();
    r.runner.device(DEVICE).fail(id);
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    expect(eventsOf(r, 'ended').at(-1)).toMatchObject({ reason: 'failed', lastEnd: { failed: [two], queued: [] } });
    expect(userMessages(r, id).find((item) => item.text === 'limit is over, continue')).toMatchObject({
      delivery: 'failed',
    });
    expect(eventsOf(r, 'input_failed')).toEqual([]);
    expect(sent(r, id)).toEqual(['one']);
  });
});
