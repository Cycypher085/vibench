import { describe, expect, it } from '@vibench/test-kit';
import { claude, codex, fail } from '../src/testing.ts';
import { eventsOf, running, sent, starts, stopSession, turn, working } from './support/flow.ts';
import { AUTO, DEVICE, kinds, openSession, rig, sendInput, type Rig } from './support/host.ts';

// Claude halted on the device (kb/plans/coordinator/sessions-recovery.md「Claude 的暂停」, criterion 10,
// D233): one more gate, nothing else. The Dispatcher stops the claude sessions (ended, halted, then the
// same table as lost); meanwhile no start or input goes to claude; once it is lifted the next tick goes on.

const SECOND = 1000;
const MINUTE = 60 * SECOND;

async function halt(r: Rig): Promise<void> {
  r.runner.device(DEVICE).halt();
  await r.settle();
}

async function unhalt(r: Rig): Promise<void> {
  r.runner.device(DEVICE).unhalt();
  await r.tick();
}

describe('a running claude session when the pause comes', () => {
  it('at work, auto input on: ended halted; nothing while paused; lifted, it comes back with the resume words', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    await working(r, id, 'one');
    await halt(r);
    await r.tick(10 * MINUTE);
    expect(eventsOf(r, 'ended')).toMatchObject([{ reason: 'halted', lastEnd: { wasWorking: true } }]);
    expect(starts(r, id)).toHaveLength(1);
    expect(r.sessions.get(id)).toMatchObject({ recovering: true, wait: { kind: 'claude_halted' } });
    expect(kinds(r.taken).slice(-2)).toEqual(['ended', 'waiting']);
    await unhalt(r);
    expect(starts(r, id)).toHaveLength(2);
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    expect(sent(r, id)).toEqual(['one', 'go on']);
    expect(kinds(r.taken).slice(-3)).toEqual(['waiting', 'resumed', 'recovered']);
  });

  it('auto input off: only the end; lifted, still nothing', async () => {
    const r = await rig();
    const id = await running(r);
    await working(r, id, 'one');
    await halt(r);
    await r.tick(MINUTE);
    await unhalt(r);
    await r.tick(MINUTE);
    expect(kinds(r.taken)).toEqual(['started', 'ended']);
    expect(starts(r, id)).toHaveLength(1);
  });
});

describe('while it is paused', () => {
  it('a new session and an input to an ended one: no command; each reported after 30 s; lifted, both go', async () => {
    const r = await rig();
    const old = await running(r);
    await turn(r, old, 'one');
    stopSession(r, old);
    await r.settle();
    r.runner.device(DEVICE).emit(old, claude.ended('stopped'));
    await r.settle();
    await halt(r);
    const fresh = openSession(r);
    const two = sendInput(r, old, 'two');
    await r.settle();
    await r.tick(30 * SECOND);
    expect(eventsOf(r, 'waiting')).toEqual([]);
    await r.tick(1);
    expect(starts(r, fresh)).toEqual([]);
    expect(starts(r, old)).toHaveLength(1);
    expect(eventsOf(r, 'waiting').map((event) => [event.sessionId, event.wait, event.inputs])).toEqual(
      expect.arrayContaining([
        [fresh, 'claude_halted', []],
        [old, 'claude_halted', [two]],
      ]),
    );
    await unhalt(r);
    expect(starts(r, fresh)).toHaveLength(1);
    r.runner.device(DEVICE).emit(fresh, claude.started({ agentSessionId: 'claude-fresh' }));
    await r.settle();
    expect(starts(r, old)).toHaveLength(2);
    r.runner.device(DEVICE).emit(old, claude.started());
    await r.settle();
    expect(sent(r, old)).toEqual(['one', 'two']);
    expect(
      eventsOf(r, 'resumed')
        .map((event) => event.sessionId)
        .sort(),
    ).toEqual([fresh, old].sort());
  });

  it('lifted within 30 s: no waiting, no resumed', async () => {
    const r = await rig();
    await halt(r);
    const id = openSession(r);
    await r.settle();
    await r.tick(29 * SECOND);
    await unhalt(r);
    expect(starts(r, id)).toHaveLength(1);
    expect(eventsOf(r, 'waiting')).toEqual([]);
    expect(eventsOf(r, 'resumed')).toEqual([]);
  });

  it('a usage limit’s time comes while paused: nothing; lifted, the continue goes', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    sendInput(r, id, 'one');
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.rateLimit(new Date(Date.parse('2026-12-01T10:30:00.000Z'))));
    r.runner.device(DEVICE).emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'one')], end: 'usage_limit' }));
    await r.settle();
    await halt(r);
    await r.tick(40 * MINUTE);
    expect(eventsOf(r, 'ended')).toMatchObject([{ reason: 'halted' }]);
    expect(starts(r, id)).toHaveLength(1);
    expect(r.sessions.get(id)?.usage).toMatchObject({ phase: 'continuing', manualReason: null });
    await unhalt(r);
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    expect(sent(r, id)).toEqual(['one', 'continue']);
  });

  it('the Dispatcher refuses with claude_halted before the server knows: kept, reported, sent once it gets through', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    r.runner.next('send', fail('claude_halted'));
    r.runner.next('send', fail('claude_halted'));
    const two = sendInput(r, id, 'two');
    await r.settle();
    await r.tick(31 * SECOND);
    expect(eventsOf(r, 'waiting')).toEqual([expect.objectContaining({ wait: 'claude_halted' })]);
    await r.tick(SECOND);
    // Each refused try is a command too: the third gets through.
    expect(sent(r, id)).toEqual(['one', 'two', 'two', 'two']);
    expect(r.sessions.input(id, two)?.delivery).toBe('delivered');
    expect(eventsOf(r, 'resumed')).toEqual([expect.objectContaining({ wait: 'claude_halted', waitSeq: 1 })]);
  });

  it('stop and interrupt still go', async () => {
    let blocked = false;
    const r = await rig({ claudeBlocked: () => blocked });
    const a = await running(r, {}, 'claude-a');
    await working(r, a, 'one');
    const b = await running(r, {}, 'claude-b');
    blocked = true;
    r.db.transaction((tx) => r.sessions.interrupt(tx, a));
    stopSession(r, b);
    await r.settle();
    expect(r.runner.order(a).at(-1)).toBe('interrupt');
    expect(r.runner.order(b).at(-1)).toBe('stop');
  });

  it('a codex session on the same device goes on as usual', async () => {
    const r = await rig();
    await halt(r);
    const id = openSession(r, { agent: 'codex' });
    await r.settle();
    expect(starts(r, id)).toHaveLength(1);
    r.runner.device(DEVICE).emit(id, codex.started());
    sendInput(r, id, 'one');
    await r.settle();
    expect(sent(r, id)).toEqual(['one']);
  });
});
