import { describe, expect, it } from '@vibench/test-kit';
import type { Rig } from './support/host.ts';
import { claude } from '../src/testing.ts';
import { eventsOf, running, sent, starts, turn, working } from './support/flow.ts';
import { AUTO, DEVICE, openSession, rig, sendInput } from './support/host.ts';

// What happens after the process is gone (kb/plans/coordinator/sessions-recovery.md「进程没了之后」,
// criteria 2–5 and 8), decided in the transaction that writes the end, by its reason and the facts of
// that moment (last_end): never by what is read later.

/** The device loses its connection, an input is queued meanwhile, and the Dispatcher's next run finds the process gone. */
async function lostWithAnInput(r: Rig, id: string, text: string): Promise<string> {
  const device = r.runner.device(DEVICE);
  device.disconnect();
  const input = sendInput(r, id, text);
  await r.settle();
  device.crash();
  device.connect(r.sessions);
  await r.settle();
  return input;
}

describe('lost with inputs queued', () => {
  it('the end lists them; the session comes back with them and sends nothing else (auto input off)', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    const two = await lostWithAnInput(r, id, 'two');
    expect(eventsOf(r, 'ended')).toMatchObject([{ reason: 'lost', lastEnd: { queued: [two], failed: [] } }]);
    expect(starts(r, id)).toHaveLength(2);
    expect(starts(r, id)[1]!.resume).toEqual({ agent: 'claude', agentSessionId: 'claude-session' });
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    expect(sent(r, id)).toEqual(['one', 'two']);
  });

  it('with auto input on the same: the user’s input goes, no resume words', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    await working(r, id, 'one');
    await lostWithAnInput(r, id, 'two');
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    expect(sent(r, id)).toEqual(['one', 'two']);
  });

  it('a session that never took an input starts anew, and its input goes', async () => {
    const r = await rig();
    const id = await running(r);
    await lostWithAnInput(r, id, 'one');
    expect(starts(r, id)).toHaveLength(2);
    expect(starts(r, id)[1]!.resume).toBeUndefined();
    r.runner.device(DEVICE).emit(id, claude.started({ agentSessionId: 'claude-new' }));
    await r.settle();
    expect(sent(r, id)).toEqual(['one']);
    expect(r.sessions.get(id)?.agentSessionId).toBe('claude-new');
  });
});

describe('lost in a turn, nothing queued', () => {
  it('auto input on: the end first, then it comes back and the resume words go', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    await working(r, id, 'one');
    r.runner.device(DEVICE).crash();
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    expect(eventsOf(r, 'ended')).toMatchObject([{ reason: 'lost', lastEnd: { wasWorking: true, queued: [] } }]);
    expect(starts(r, id)).toHaveLength(2);
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    expect(sent(r, id)).toEqual(['one', 'go on']);
  });

  it('auto input off: only the end, at work; no command. An input brings it back', async () => {
    const r = await rig();
    const id = await running(r);
    await working(r, id, 'one');
    r.runner.device(DEVICE).crash();
    r.runner.device(DEVICE).connect(r.sessions);
    await r.tick(60_000);
    expect(eventsOf(r, 'ended')).toMatchObject([{ reason: 'lost', lastEnd: { wasWorking: true } }]);
    expect(starts(r, id)).toHaveLength(1);
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', recovering: false });
    sendInput(r, id, 'two');
    await r.settle();
    expect(starts(r, id)).toHaveLength(2);
  });

  it('not at work when it went: only the end; the next input brings it back', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    await turn(r, id, 'one');
    await r.tick(5_000);
    r.runner.device(DEVICE).crash();
    r.runner.device(DEVICE).connect(r.sessions);
    await r.tick(60_000);
    expect(eventsOf(r, 'ended')).toMatchObject([{ lastEnd: { wasWorking: false } }]);
    expect(starts(r, id)).toHaveLength(1);
  });
});

describe('at work when it went (criterion 4), auto input on', () => {
  async function lostAfter(play: (r: Rig, id: string) => Promise<void>): Promise<string[]> {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    await play(r, id);
    r.runner.device(DEVICE).crash();
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    return sent(r, id);
  }

  it('the turn ended with background tasks running: at work', async () => {
    expect(await lostAfter((r, id) => turn(r, id, 'one', { background: 2 }).then(() => {}))).toEqual([
      'one',
      expect.stringContaining('go on'),
    ]);
  });

  it('the tasks just ran out, not settled yet: at work', async () => {
    const sentTexts = await lostAfter(async (r, id) => {
      await turn(r, id, 'one', { background: 1 });
      r.runner.device(DEVICE).emit(id, claude.background(0));
      await r.settle();
    });
    expect(sentTexts).toEqual(['one', expect.stringContaining('go on')]);
  });

  it('a turn just completed, no tasks, not settled yet: not at work, no resume words', async () => {
    expect(await lostAfter((r, id) => turn(r, id, 'one').then(() => {}))).toEqual(['one']);
  });

  it('interrupted a moment before: not at work', async () => {
    const sentTexts = await lostAfter(async (r, id) => {
      await working(r, id, 'one');
      r.db.transaction((tx) => r.sessions.interrupt(tx, id));
      await r.settle();
      r.runner.device(DEVICE).emit(id, claude.result({ end: 'interrupted' }));
      await r.tick(1_000);
    });
    expect(sentTexts).toEqual(['one']);
  });
});

describe('failed: exited with an error or killed (criterion 8)', () => {
  it('only the end; no recovery; its queued inputs fail with it. An input brings it back', async () => {
    let blocked = false;
    const r = await rig({ claudeBlocked: () => blocked });
    const id = await running(r, { autoInput: AUTO });
    await working(r, id, 'one');
    blocked = true;
    const two = sendInput(r, id, 'two');
    await r.settle();
    r.runner.device(DEVICE).fail(id, 1);
    blocked = false;
    await r.tick(60_000);
    expect(eventsOf(r, 'ended')).toMatchObject([
      { reason: 'failed', error: { exitCode: 1 }, lastEnd: { wasWorking: true, failed: [two], queued: [] } },
    ]);
    expect(r.sessions.input(id, two)?.delivery).toBe('failed');
    expect(starts(r, id)).toHaveLength(1);
    sendInput(r, id, 'three');
    await r.settle();
    expect(starts(r, id)).toHaveLength(2);
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    expect(sent(r, id)).toEqual(['one', 'three']);
  });
});

it('the open of a session that never started: its start failed, it stays dead', async () => {
  const r = await rig();
  r.runner.next('start', { ok: false, error: { code: 'cwd_not_found', message: 'gone' } });
  const id = openSession(r);
  await r.settle();
  expect(r.sessions.get(id)).toMatchObject({ dead: true, recovering: false });
});
