import type { SessionEndReason } from '../src/runner.ts';
import { describe, expect, it } from '@vibench/test-kit';
import type { EndedEvent } from '../src/index.ts';
import { claude, fail } from '../src/testing.ts';
import { DEVICE, kinds, openSession, rig, sendInput, type Rig } from './support/host.ts';

// Criterion 10 and the stop of criterion 2 (kb/plans/coordinator/sessions-package.md「结束的原因」
// 「停」「进程没了时的快照」): how a process went is one thing, whether its user asked is another.

async function running(r: Rig): Promise<string> {
  const id = openSession(r, { observeGit: false });
  await r.settle();
  r.runner.device(DEVICE).emit(id, claude.started());
  await r.settle();
  return id;
}

const ended = (r: Rig) => r.taken.filter((event): event is EndedEvent => event.kind === 'ended');

describe('the reason of an end', () => {
  const cases: [SessionEndReason, boolean, string][] = [
    ['halted', false, 'halted'],
    ['halted', true, 'halted'],
    ['failed', false, 'failed'],
    ['failed', true, 'failed'],
    ['stopped', false, 'lost'],
    ['stopped', true, 'stopped'],
    ['lost', false, 'lost'],
    ['lost', true, 'stopped'],
    ['shutdown', false, 'lost'],
    ['shutdown', true, 'stopped'],
    ['exited', false, 'lost'],
    ['exited', true, 'stopped'],
  ];
  it.each(cases)('the protocol’s %s, stop requested %s: %s', async (native, stopRequested, reason) => {
    const r = await rig();
    const id = await running(r);
    r.runner.hold('stop');
    if (stopRequested) r.db.transaction((tx) => r.sessions.stop(tx, id));
    await r.settle();
    r.runner
      .device(DEVICE)
      .emit(id, claude.ended(native, { exitCode: native === 'failed' ? 1 : 0, message: `${native} it went` }));
    await r.settle();
    expect(ended(r)).toMatchObject([
      { reason, error: { nativeReason: native, message: `${native} it went` }, lastEnd: { stopRequested } },
    ]);
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', endReason: reason, dead: false });
  });
});

describe('what was so when the process went', () => {
  it('in a turn, background tasks, an input taken and not handled: at work, the tasks, the input handed', async () => {
    const r = await rig();
    const id = await running(r);
    const device = r.runner.device(DEVICE);
    sendInput(r, id, 'one');
    await r.settle();
    device.emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'one')], background: 2 }));
    const late = sendInput(r, id, 'two');
    await r.settle();
    device.emitAll(id, [...claude.taken(r.runner.inputId(id, 'two')), claude.text('working on it')]);
    const pending = sendInput(r, id, 'three');
    await r.settle();
    device.emit(id, claude.taken(r.runner.inputId(id, 'three'))[0]!);
    device.emit(id, claude.ended('lost'));
    await r.settle();
    expect(ended(r)[0]!.lastEnd).toMatchObject({
      wasWorking: true,
      backgroundTasks: 2,
      failed: [],
      queued: [],
      handed: [late, pending],
      inHistory: [late],
    });
    expect(r.sessions.get(id)?.lastEnd).toEqual(ended(r)[0]!.lastEnd);
  });

  it('only inputs queued, a turn that just completed: not at work; the queued inputs stay for its return (phase 4)', async () => {
    let halted = false;
    const r = await rig({ claudeBlocked: () => halted });
    const id = await running(r);
    const device = r.runner.device(DEVICE);
    sendInput(r, id, 'one');
    await r.settle();
    device.emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'one')], reply: 'ok' }));
    halted = true;
    const queued = sendInput(r, id, 'two');
    await r.settle();
    device.emit(id, claude.ended('halted'));
    await r.settle();
    expect(ended(r)[0]).toMatchObject({
      reason: 'halted',
      lastEnd: { wasWorking: false, failed: [], queued: [queued], handed: [] },
    });
    expect(r.sessions.input(id, queued)?.delivery).toBe('queued');
    expect(r.sessions.get(id)?.recovering).toBe(true);
    expect(r.taken.filter((event) => event.kind === 'input_failed')).toEqual([]);
  });

  it('waiting to settle after the tasks ran out counts as at work', async () => {
    const r = await rig();
    const id = await running(r);
    const device = r.runner.device(DEVICE);
    sendInput(r, id, 'one');
    await r.settle();
    device.emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'one')], background: 1 }));
    device.emit(id, claude.background(0));
    device.emit(id, claude.ended('lost'));
    await r.settle();
    expect(ended(r)[0]!.lastEnd).toMatchObject({ wasWorking: true, backgroundTasks: 0 });
  });

  it('nothing settles after the end', async () => {
    const r = await rig();
    const id = await running(r);
    sendInput(r, id, 'one');
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.ended('exited', { exitCode: 0 }));
    await r.tick(60_000);
    expect(kinds(r.taken)).toEqual(['started', 'ended']);
    expect(r.sessions.get(id)).toMatchObject({ working: false, busySince: null });
  });
});

describe('stop', () => {
  it('two inputs queued, another sent before the end: the two fail on the ended event, the third is kept (phase 4)', async () => {
    let halted = true;
    const r = await rig({ claudeBlocked: () => halted });
    const id = openSession(r, { observeGit: false });
    halted = false;
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.started());
    halted = true;
    const one = sendInput(r, id, 'one');
    const two = sendInput(r, id, 'two');
    r.runner.hold('stop');
    r.db.transaction((tx) => r.sessions.stop(tx, id));
    await r.settle();
    const three = sendInput(r, id, 'three');
    await r.settle();
    expect(r.runner.order(id)).toEqual(['start', 'stop']);
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.settle();
    expect(ended(r)).toMatchObject([
      { reason: 'stopped', lastEnd: { failed: [one, two], queued: [three], stopRequested: true } },
    ]);
    expect(r.sessions.input(id, three)?.delivery).not.toBe('failed');
  });

  it('an ended session: no command, the reason stays', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.device(DEVICE).emit(id, claude.ended('failed', { exitCode: 137 }));
    await r.settle();
    r.db.transaction((tx) => r.sessions.stop(tx, id));
    await r.settle();
    expect(r.runner.order(id)).toEqual(['start']);
    expect(r.sessions.get(id)).toMatchObject({ endReason: 'failed', stopRequested: true });
    expect(kinds(r.taken)).toEqual(['started', 'ended']);
  });

  it('the device does not know the session: ended at once, stopped', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.next('stop', fail('session_not_found'));
    r.db.transaction((tx) => r.sessions.stop(tx, id));
    await r.settle();
    expect(ended(r)).toMatchObject([{ reason: 'stopped' }]);
  });

  it('a stop without an answer goes again after a restart', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.hold('stop');
    r.db.transaction((tx) => r.sessions.stop(tx, id));
    await r.settle();
    r.restart();
    await r.settle();
    expect(r.runner.order(id)).toEqual(['start', 'stop', 'stop']);
  });
});
