import { describe, expect, it } from '@vibench/test-kit';
import { claude, codex } from '../src/testing.ts';
import { eventsOf, running, sent, stopSession, working } from './support/flow.ts';
import { AUTO, DEVICE, openSession, rig, sendInput, type Rig } from './support/host.ts';

// The inputs a run handed to its harness and no turn handled when the run ended (review cb-p4-rv R1): a
// rule the spec does not write yet. They are nobody's from then on, as with an inference that cannot tell
// (attribute: two or more candidates), and ended.lastEnd.handed lists them. They hold no later run at
// work: after a session comes back, its turns settle it, idle release applies, and a later loss while
// quiet is not a loss at work. Claude does not handle the input of the turn it was in after a resume (F7).

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** Lost in a turn; the next connection reports it, and the resume words' start comes back. */
async function lostAndBack(r: Rig, id: string, started = claude.started()): Promise<void> {
  r.runner.device(DEVICE).crash();
  r.runner.device(DEVICE).connect(r.sessions);
  await r.settle();
  r.runner.device(DEVICE).emit(id, started);
  await r.settle();
}

describe('claude, lost in a turn and back with the resume words', () => {
  async function backAndDone(r: Rig): Promise<{ id: string; one: string }> {
    const id = await running(r, { autoInput: AUTO });
    const one = await working(r, id, 'one');
    await lostAndBack(r, id);
    expect(sent(r, id)).toEqual(['one', 'go on']);
    r.runner.device(DEVICE).emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'go on')], reply: 'RESUMED' }));
    await r.settle();
    return { id, one };
  }

  it('the lost turn’s input is listed as handed and is nobody’s; the resume words’ turn settles the session', async () => {
    const r = await rig();
    const { id, one } = await backAndDone(r);
    expect(eventsOf(r, 'ended')).toMatchObject([{ reason: 'lost', lastEnd: { wasWorking: true, handed: [one] } }]);
    expect(r.sessions.input(id, one)).toMatchObject({ delivery: 'delivered', turn: null, unattributed: true });
    await r.tick(10 * SECOND);
    expect(eventsOf(r, 'settled')).toHaveLength(1);
    expect(r.sessions.get(id)).toMatchObject({ working: false, interruptible: false, busySince: null });
    expect(r.db.transaction((tx) => r.sessions.interrupt(tx, id))).toBe('idle');
  });

  it('quiet past the time limit afterwards: released', async () => {
    const r = await rig({ idleTimeoutMs: 60 * MINUTE });
    const { id } = await backAndDone(r);
    await r.tick(10 * SECOND);
    await r.tick(60 * MINUTE);
    expect(r.runner.of('stop', id)).toHaveLength(1);
  });

  it('lost again while quiet, more than 5 minutes later: not at work, it does not come back on its own', async () => {
    const r = await rig();
    const { id } = await backAndDone(r);
    await r.tick(10 * MINUTE);
    r.runner.device(DEVICE).crash();
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    expect(eventsOf(r, 'ended').at(-1)).toMatchObject({ reason: 'lost', lastEnd: { wasWorking: false, handed: [] } });
    expect(r.runner.of('start', id)).toHaveLength(2);
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', recovering: false });
  });

  it('stopped by its user in a turn, then an input brings it back: that input’s turn settles it', async () => {
    const r = await rig();
    const id = await running(r);
    const one = await working(r, id, 'one');
    stopSession(r, id);
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.settle();
    expect(eventsOf(r, 'ended')).toMatchObject([{ reason: 'stopped', lastEnd: { handed: [one] } }]);
    sendInput(r, id, 'two');
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    r.runner.device(DEVICE).emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'two')], reply: 'two done' }));
    await r.settle();
    await r.tick(10 * SECOND);
    expect(eventsOf(r, 'settled')).toHaveLength(1);
    expect(r.sessions.get(id)).toMatchObject({ working: false });
  });

  it('control: a turn that handled its input before the end leaves nothing handed', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    await working(r, id, 'one');
    r.runner
      .device(DEVICE)
      .emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'one')], reply: 'done' }).slice(-2));
    await r.settle();
    r.runner.device(DEVICE).crash();
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    expect(eventsOf(r, 'ended')).toMatchObject([{ lastEnd: { handed: [] } }]);
  });
});

describe('codex, lost in a turn and back with the resume words', () => {
  it('the resume words are the one candidate of the next turn: inferred; the session settles', async () => {
    const r = await rig();
    const id = openSession(r, { agent: 'codex', observeGit: false, autoInput: AUTO });
    await r.settle();
    r.runner.device(DEVICE).emit(id, codex.started());
    await r.settle();
    const one = sendInput(r, id, 'one');
    await r.settle();
    r.runner.device(DEVICE).emit(id, codex.turnStarted());
    await r.settle();
    await lostAndBack(r, id, codex.started());
    expect(sent(r, id)).toEqual(['one', 'go on']);
    const resume = r.runner.inputId(id, 'go on');
    r.runner.device(DEVICE).emitAll(id, codex.turn({ turnId: 'turn-2', reply: 'RESUMED' }));
    await r.settle();
    expect(eventsOf(r, 'turn_ended').at(-1)).toMatchObject({
      inputs: [resume],
      inferred: [resume],
      unattributed: [],
    });
    expect(r.sessions.input(id, one)).toMatchObject({ turn: null, unattributed: true });
    await r.tick(10 * SECOND);
    expect(eventsOf(r, 'settled')).toHaveLength(1);
  });
});
