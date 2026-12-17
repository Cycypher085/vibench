import { describe, expect, it } from '@vibench/test-kit';
import { claude, codex } from '../src/testing.ts';
import { DEVICE, kinds, openSession, rig, sendInput, type Rig } from './support/host.ts';

// Criterion 5 (kb/plans/coordinator/sessions-package.md「在工作和安静下来」): a session is at work while
// inputs are on their way or taken and unhandled, while in a turn, while background tasks run; it
// settles once none of these has held for 3 s, once per stretch of work.

async function running(r: Rig): Promise<string> {
  const id = openSession(r, { observeGit: false });
  await r.settle();
  r.runner.device(DEVICE).emit(id, claude.started());
  await r.settle();
  return id;
}

const settled = (r: Rig) => r.taken.filter((event) => event.kind === 'settled');

describe('at work and settled', () => {
  it('a delivered input the harness says nothing about for 30 s: at work, no settled', async () => {
    const r = await rig();
    const id = await running(r);
    sendInput(r, id, 'one');
    await r.settle();
    // Taken (its lifecycle and echo), and not a word of claude's yet: no turn as the adapter tells it.
    r.runner.device(DEVICE).emitAll(id, claude.taken(r.runner.inputId(id, 'one')));
    await r.settle();
    await r.tick(30_000);
    expect(r.sessions.get(id)).toMatchObject({ working: true, inTurn: false, interruptible: true });
    expect(settled(r)).toEqual([]);
  });

  it('a turn ends with background tasks: settled only once they are gone and it stayed so; the stretch keeps its start', async () => {
    const r = await rig();
    const id = await running(r);
    const device = r.runner.device(DEVICE);
    sendInput(r, id, 'one');
    await r.settle();
    const since = r.sessions.get(id)!.busySince;
    device.emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'one')], background: 1, reply: 'started a task' }));
    await r.settle();
    expect(r.taken.at(-1)).toMatchObject({ kind: 'turn_ended', backgroundTasks: 1 });
    await r.tick(60_000);
    expect(settled(r)).toEqual([]);
    device.emit(id, claude.background(0));
    await r.settle();
    await r.tick(2_000);
    // claude opens a turn of its own about two seconds after its tasks end (D4).
    device.emitAll(id, [claude.text('the task is done'), claude.result({ reply: 'done' })]);
    await r.settle();
    await r.tick(2_999);
    expect(settled(r)).toEqual([]);
    expect(r.sessions.get(id)?.busySince).toBe(since);
    await r.tick(1);
    expect(settled(r)).toMatchObject([{ busySince: since, cause: 'turn_end' }]);
    expect(r.sessions.get(id)).toMatchObject({ working: false, busySince: null, quietSince: expect.any(String) });
  });

  it('tasks run out and nothing follows: settled because of the background', async () => {
    const r = await rig();
    const id = await running(r);
    const device = r.runner.device(DEVICE);
    sendInput(r, id, 'one');
    await r.settle();
    device.emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'one')], background: 2 }));
    device.emit(id, claude.background(0));
    await r.settle();
    await r.tick(3_000);
    expect(settled(r)).toMatchObject([{ cause: 'background' }]);
  });

  it('just opened, never given an input: no times, no settled', async () => {
    const r = await rig();
    const id = await running(r);
    await r.tick(60_000);
    expect(r.sessions.get(id)).toMatchObject({ working: false, busySince: null, quietSince: null });
    expect(kinds(r.taken)).toEqual(['started']);
  });

  it('one settled per stretch of work; two stretches, two', async () => {
    const r = await rig();
    const id = await running(r);
    const device = r.runner.device(DEVICE);
    for (const text of ['one', 'two']) {
      sendInput(r, id, text);
      await r.settle();
      device.emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, text)], reply: text }));
      await r.settle();
      await r.tick(3_000);
      await r.tick(60_000);
    }
    expect(settled(r).map((event) => (event as { busySeq: number }).busySeq)).toEqual([1, 2]);
  });
});

// Review R1: a change of an input's delivery is a change of what holds the session at work, written in
// the same transaction; whichever comes first, the receipt or the turn's end, one settled follows.
describe('a delivery that changes after the rest of the work', () => {
  async function codexRunning(r: Rig): Promise<string> {
    const id = openSession(r, { agent: 'codex', observeGit: false });
    await r.settle();
    r.runner.device(DEVICE).emit(id, codex.started());
    await r.settle();
    return id;
  }

  it('Codex: the receipt comes after the turn’s end: settled once, 3 s after the receipt', async () => {
    const r = await rig();
    const id = await codexRunning(r);
    r.runner.hold('send');
    sendInput(r, id, 'go');
    await r.settle();
    r.runner.device(DEVICE).emitAll(id, codex.turn({ reply: 'done' }));
    await r.settle();
    await r.tick(10_000);
    // On its way still: at work.
    expect(settled(r)).toEqual([]);
    r.runner.release('send');
    await r.settle();
    await r.tick(2_999);
    expect(settled(r)).toEqual([]);
    await r.tick(1);
    expect(settled(r)).toMatchObject([{ cause: 'turn_end' }]);
    await r.tick(60_000);
    expect(settled(r)).toHaveLength(1);
    expect(r.sessions.get(id)).toMatchObject({ working: false, busySince: null });
  });

  it('Codex: the receipt comes first: settled once, 3 s after the turn’s end', async () => {
    const r = await rig();
    const id = await codexRunning(r);
    sendInput(r, id, 'go');
    await r.settle();
    r.runner.device(DEVICE).emitAll(id, codex.turn({ reply: 'done' }));
    await r.settle();
    await r.tick(2_999);
    expect(settled(r)).toEqual([]);
    await r.tick(1);
    await r.tick(60_000);
    expect(settled(r)).toMatchObject([{ cause: 'turn_end' }]);
  });

  it('a server restart makes the only input on its way unknown: settled once, 3 s after the restart', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.hold('send');
    const input = sendInput(r, id, 'one');
    await r.settle();
    r.restart();
    await r.settle();
    await r.tick(2_999);
    expect(settled(r)).toEqual([]);
    await r.tick(1);
    await r.tick(60_000);
    expect(kinds(r.taken)).toEqual(['started', 'input_unknown', 'settled']);
    expect(r.taken).toMatchObject([{}, { input }, { cause: 'input' }]);
  });
});
