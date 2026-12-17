import { describe, expect, it } from '@vibench/test-kit';
import { claude } from '../src/testing.ts';
import { eventsOf, running, sent, starts, working } from './support/flow.ts';
import { AUTO, DEVICE, kinds, rig, sendInput, type Rig } from './support/host.ts';

// What the server asks of a session besides its autoInput (issue-on-sessions.md 问题 2「policy」): afterHalt and
// tasks, set by open and changed by configure; configure's quota 'manual' makes the current wait for the usage
// limit one that does not go on by itself (cancelled), and Claude's pause does so for a session whose afterHalt is
// 'wait' (halted). Neither writes an event: the usage column changes, as the old module's makeManual.

const MINUTE = 60_000;
const START = Date.parse('2026-12-01T10:00:00.000Z');

/** The session's input hits the usage limit; its reset is half an hour away, the continue a minute after. */
async function limited(r: Rig, id: string): Promise<void> {
  sendInput(r, id, 'one');
  await r.settle();
  r.runner.device(DEVICE).emit(id, claude.rateLimit(new Date(START + 30 * MINUTE)));
  r.runner.device(DEVICE).emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'one')], end: 'usage_limit' }));
  await r.settle();
  expect(r.sessions.get(id)?.usage).toMatchObject({ phase: 'waiting', manualReason: null });
}

function configure(r: Rig, id: string, patch: Parameters<Rig['sessions']['configure']>[2]): void {
  r.db.transaction((tx) => r.sessions.configure(tx, id, patch));
}

async function halt(r: Rig): Promise<void> {
  r.runner.device(DEVICE).halt();
  await r.settle();
}

async function unhalt(r: Rig): Promise<void> {
  r.runner.device(DEVICE).unhalt();
  await r.tick();
}

describe('afterHalt', () => {
  it('resume (the default): stopped at work by the pause, it comes back once the pause is lifted', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    await working(r, id, 'one');
    await halt(r);
    await unhalt(r);
    expect(starts(r, id)).toHaveLength(2);
  });

  it("wait: stopped at work by the pause, it waits for its user's next input", async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO, policy: { afterHalt: 'wait' } });
    await working(r, id, 'one');
    await halt(r);
    expect(eventsOf(r, 'ended')).toMatchObject([{ reason: 'halted', lastEnd: { wasWorking: true } }]);
    expect(r.sessions.get(id)?.recovering).toBe(false);
    await unhalt(r);
    await r.tick(10 * MINUTE);
    expect(starts(r, id)).toHaveLength(1);
    sendInput(r, id, 'two');
    await r.tick();
    expect(starts(r, id)).toHaveLength(2);
  });

  it('wait, waiting for its usage limit: the pause makes the wait manual (halted); no continue comes, no event', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO, policy: { afterHalt: 'wait' } });
    await limited(r, id);
    const before = kinds(r.taken).length;
    await halt(r);
    await r.tick();
    expect(r.sessions.get(id)?.usage).toMatchObject({ phase: 'waiting', continueAt: null, manualReason: 'halted' });
    expect(r.sessions.get(id)?.wait).toMatchObject({ kind: 'usage_limit', manual: true, manualReason: 'halted' });
    await unhalt(r);
    await r.tick(2 * 60 * MINUTE);
    expect(sent(r, id)).toEqual(['one']);
    expect(kinds(r.taken).slice(before)).not.toContain('resumed');
  });

  it('resume, waiting for its usage limit: the pause only holds the continue; lifted, it goes', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    await limited(r, id);
    await halt(r);
    await r.tick(40 * MINUTE);
    expect(r.sessions.get(id)?.usage).toMatchObject({ manualReason: null });
    await unhalt(r);
    expect(starts(r, id)).toHaveLength(2);
  });
});

describe('configure', () => {
  it('quota manual: the current wait for the usage limit no longer goes on by itself (cancelled), no event', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    await limited(r, id);
    const before = r.taken.length;
    configure(r, id, { quota: 'manual' });
    await r.settle();
    expect(r.sessions.get(id)?.usage).toMatchObject({ phase: 'waiting', continueAt: null, manualReason: 'cancelled' });
    expect(r.taken.slice(before)).toEqual([]);
    await r.tick(2 * 60 * MINUTE);
    expect(sent(r, id)).toEqual(['one']);
    // The user's input still continues it.
    sendInput(r, id, 'two');
    await r.settle();
    expect(sent(r, id)).toEqual(['one', 'two']);
  });

  it('quota end: the wait for the usage limit is over, no continue comes; with no wait nothing changes', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    configure(r, id, { quota: 'end' });
    expect(r.sessions.get(id)?.usage).toBeNull();
    await limited(r, id);
    configure(r, id, { quota: 'end' });
    await r.settle();
    expect(r.sessions.get(id)?.usage).toBeNull();
    expect(r.sessions.get(id)?.wait).toBeNull();
    await r.tick(2 * 60 * MINUTE);
    expect(sent(r, id)).toEqual(['one']);
  });

  it('quota manual with no wait, or again: nothing changes', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    configure(r, id, { quota: 'manual' });
    expect(r.sessions.get(id)?.usage).toBeNull();
    await limited(r, id);
    configure(r, id, { quota: 'manual' });
    configure(r, id, { quota: 'manual' });
    expect(r.sessions.get(id)?.usage).toMatchObject({ manualReason: 'cancelled' });
  });

  it('changes only what it names: autoInput off, afterHalt kept', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO, policy: { afterHalt: 'wait' } });
    configure(r, id, { autoInput: null });
    await working(r, id, 'one');
    r.runner.device(DEVICE).emit(id, claude.ended('lost'));
    await r.tick();
    expect(r.sessions.get(id)?.recovering).toBe(false);
    configure(r, id, { autoInput: AUTO });
    expect(r.client.prepare('select policy from as_sessions where id = ?').get(id)).toEqual({
      policy: JSON.stringify({ afterHalt: 'wait', tasks: null }),
    });
  });

  it('an unknown session: not_found', async () => {
    const r = await rig();
    expect(() => configure(r, 'nope', { afterHalt: 'wait' })).toThrow(expect.objectContaining({ code: 'not_found' }));
  });
});
