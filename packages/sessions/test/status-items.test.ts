import { describe, expect, it } from '@vibench/test-kit';
import { claude, type NativeEvent } from '../src/testing.ts';
import { running, turn } from './support/flow.ts';
import { DEVICE, rig, sendInput, type Rig } from './support/host.ts';

// policy.statusItems (review rl-p6-rev2 B1): the timeline's lines the package writes itself about the session's state
// (the interrupt's mark, the pause of a released or gone process, the end nobody reported, the compactions) and the
// backgroundPending it takes off a settled turn_end are an Issue's session's only. Without it (the Coordinator's
// sessions) the timeline has the Agent's lines alone, as before the sixth period: the Coordinator's Worker timeline
// shows any session_interrupted as 「进程中断了」.

const MINUTE = 60_000;

const lines = (r: Rig, id: string) => r.sessions.items(id, { limit: 500 }).items as Record<string, unknown>[];
const kindsOf = (r: Rig, id: string) => lines(r, id).map((item) => item.kind);

const autoCompaction: NativeEvent[] = [
  {
    name: 'session.message',
    payload: { message: { type: 'system', subtype: 'status', status: 'compacting' } },
  },
  {
    name: 'session.message',
    payload: {
      message: {
        type: 'system',
        subtype: 'compact_boundary',
        compact_metadata: { trigger: 'auto', pre_tokens: 9000, post_tokens: 900 },
      },
    },
  },
];

describe.each([
  ['without statusItems (the Coordinator’s)', false],
  ['with statusItems (an Issue’s)', true],
] as const)('%s', (_, statusItems) => {
  const open = (r: Rig) => running(r, statusItems ? { policy: { statusItems: true } } : {});

  it('an idle release: the Agent’s end, or the pause by idle', async () => {
    const r = await rig({ idleTimeoutMs: 60 * MINUTE });
    const id = await open(r);
    await turn(r, id, 'work');
    await r.tick(60 * MINUTE);
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.settle();
    expect(lines(r, id).at(-1)).toMatchObject(
      statusItems
        ? { kind: 'session_interrupted', reason: 'paused', pausedBy: 'idle', idleMinutes: 60 }
        : { kind: 'session_ended' },
    );
  });

  it('an interrupt: its mark or none', async () => {
    const r = await rig();
    const id = await open(r);
    sendInput(r, id, 'work');
    await r.settle();
    r.runner.device(DEVICE).emitAll(id, [...claude.taken(r.runner.inputId(id, 'work'), 'work'), claude.text('on it')]);
    await r.settle();
    r.db.transaction((tx) => r.sessions.interrupt(tx, id));
    await r.settle();
    expect(kindsOf(r, id).includes('interrupt')).toBe(statusItems);
  });

  it('an end nobody reported (the device no longer has the process): the package’s line or none', async () => {
    const r = await rig();
    const id = await open(r);
    await turn(r, id, 'work');
    const device = r.runner.device(DEVICE);
    device.disconnect();
    device.sessions.delete(id);
    const before = lines(r, id).length;
    device.connect(r.sessions);
    await r.settle();
    expect(r.sessions.get(id)?.status).toBe('ended');
    expect(
      lines(r, id)
        .slice(before)
        .map((item) => item.kind),
    ).toEqual(statusItems ? ['session_interrupted'] : []);
  });

  it('a compaction the Agent made itself: its line or none', async () => {
    const r = await rig();
    const id = await open(r);
    await turn(r, id, 'work');
    sendInput(r, id, 'more');
    await r.settle();
    r.runner.device(DEVICE).emitAll(id, [...claude.taken(r.runner.inputId(id, 'more'), 'more'), ...autoCompaction]);
    await r.settle();
    expect(kindsOf(r, id).includes('compaction')).toBe(statusItems);
  });

  it('a turn that completed while its tasks ran, settled: backgroundPending taken off, or kept', async () => {
    const r = await rig();
    const id = await open(r);
    await turn(r, id, 'work', { background: 1 });
    r.runner.device(DEVICE).emit(id, claude.background(0));
    await r.settle();
    await r.tick(10_000);
    const end = lines(r, id)
      .filter((item) => item.kind === 'turn_end')
      .at(-1);
    expect(end?.backgroundPending === true).toBe(!statusItems);
  });

  it('a turn claude begins by itself: turn_began for the server (an Issue that waits is running again), or nothing', async () => {
    const r = await rig();
    const id = await open(r);
    await turn(r, id, 'work');
    const began = () => r.taken.filter((event) => event.kind === 'turn_began');
    expect(began()).toEqual(statusItems ? [expect.objectContaining({ sessionId: id, turn: 1 })] : []);
    // No words of the user's for this one: only turn_began says it.
    r.runner.device(DEVICE).emit(id, claude.text('后台任务回来了'));
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.text('还在说'));
    await r.settle();
    expect(began().slice(1)).toEqual(statusItems ? [expect.objectContaining({ sessionId: id, turn: 2 })] : []);
  });
});
