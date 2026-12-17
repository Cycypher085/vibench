import { describe, expect, it } from '@vibench/test-kit';
import { claude, codex, fail } from '../src/testing.ts';
import { eventsOf, running, starts, stopSession, working } from './support/flow.ts';
import { AUTO, DEVICE, openSession, rig, sendInput, type Rig } from './support/host.ts';

// A claimed Claude recovery whose start the pause holds does not hold its device's queue (review cb-p4-rv
// R4; sessions-recovery.md criterion 10, last line: Codex goes on as usual). The Dispatcher refused the
// start with claude_halted before the server knew of the pause; from then the gate holds the start for the
// whole pause, which may last hours. The queue claims a session its gate lets through meanwhile.

const MINUTE = 60_000;

/** A codex session that ran and was stopped: ended, nothing queued. */
async function stoppedCodex(r: Rig): Promise<string> {
  const x = openSession(r, { agent: 'codex', observeGit: false });
  await r.settle();
  r.runner.device(DEVICE).emit(x, codex.started());
  await r.settle();
  stopSession(r, x);
  await r.settle();
  r.runner.device(DEVICE).emit(x, claude.ended('stopped'));
  await r.settle();
  return x;
}

/** Claude's session c, lost at work; its recovery claimed and its start refused with claude_halted; the server learns of the pause. */
async function claimedThenPaused(r: Rig, paused: { on: boolean }): Promise<string> {
  const c = await running(r, { autoInput: AUTO }, 'claude-c');
  await working(r, c, 'c1');
  r.runner.next('start', fail('claude_halted'));
  r.runner.device(DEVICE).crash();
  r.runner.device(DEVICE).connect(r.sessions);
  await r.settle();
  paused.on = true;
  expect(r.sessions.get(c)).toMatchObject({ status: 'starting' });
  expect(starts(r, c)).toHaveLength(2);
  return c;
}

describe('a claimed Claude start held by the pause', () => {
  it('a codex session on the device comes back during the pause', async () => {
    const paused = { on: false };
    const r = await rig({ claudeBlocked: () => paused.on });
    const x = await stoppedCodex(r);
    const c = await claimedThenPaused(r, paused);
    sendInput(r, x, 'x2');
    await r.settle();
    await r.tick(MINUTE);
    expect(starts(r, x)).toHaveLength(2);
    expect(r.sessions.get(x)).toMatchObject({ status: 'starting', wait: null });
    expect(starts(r, c)).toHaveLength(2);
    expect(eventsOf(r, 'waiting')).toMatchObject([{ sessionId: c, wait: 'claude_halted' }]);
  });

  it('another Claude session waits for the pause, as before; lifted, the claimed one starts first', async () => {
    const paused = { on: false };
    const r = await rig({ claudeBlocked: () => paused.on });
    const d = await running(r, {}, 'claude-d');
    stopSession(r, d);
    await r.settle();
    r.runner.device(DEVICE).emit(d, claude.ended('stopped'));
    await r.settle();
    const c = await claimedThenPaused(r, paused);
    sendInput(r, d, 'd2');
    await r.settle();
    await r.tick(MINUTE);
    expect(starts(r, d)).toHaveLength(1);
    expect(r.sessions.get(d)).toMatchObject({ status: 'ended', recovering: true, wait: { kind: 'claude_halted' } });
    paused.on = false;
    await r.tick();
    expect(starts(r, c)).toHaveLength(3);
    expect(starts(r, d)).toHaveLength(1);
    r.runner.device(DEVICE).emit(c, claude.started({ agentSessionId: 'claude-c' }));
    await r.settle();
    expect(starts(r, d)).toHaveLength(2);
  });
});
