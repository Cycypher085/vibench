import { eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { asSessions, type TurnEndedEvent } from '../src/index.ts';
import { claude, fail } from '../src/testing.ts';
import { DEVICE, openSession, rig, sendInput, type Rig } from './support/host.ts';
import { turnsOf } from './support/play.ts';

// Criterion 9 (kb/plans/coordinator/sessions-package.md「提交之后查 git」): a turn's end waits for the
// git of the session's directory, 5 s at most from when it was stored; the queries of a session go one
// at a time; a late result is dropped; resent turn ends and sessions that do not observe are not asked.

async function running(r: Rig, observeGit = true): Promise<string> {
  const id = openSession(r, { observeGit });
  await r.settle();
  r.runner.device(DEVICE).emit(id, claude.started());
  await r.settle();
  return id;
}

async function turn(r: Rig, id: string, text: string): Promise<void> {
  sendInput(r, id, text);
  await r.settle();
  r.runner.device(DEVICE).emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, text)], reply: text }));
  await r.settle();
}

const gits = (r: Rig) => turnsOf(r.taken).map((event: TurnEndedEvent) => event.git);

describe('git after a turn’s end', () => {
  it('HEAD moved between two turns: changed', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    r.runner.git('/tmp/work', { currentBranch: 'main', head: 'beef001', dirty: 2 });
    await turn(r, id, 'two');
    expect(gits(r)).toEqual([
      { branch: 'main', head: 'c0ffee0', dirty: 0, headChanged: false },
      { branch: 'main', head: 'beef001', dirty: 2, headChanged: true },
    ]);
  });

  it('git times out: the event goes at 5 s without git; the next cannot tell; the late result is dropped', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.hold('gitStatus');
    await turn(r, id, 'one');
    await r.tick(4_999);
    expect(gits(r)).toEqual([]);
    await r.tick(1);
    expect(gits(r)).toEqual([null]);
    r.runner.git('/tmp/work', { currentBranch: 'main', head: 'late000', dirty: 0 });
    r.runner.release('gitStatus');
    await r.settle();
    await turn(r, id, 'two');
    expect(gits(r)).toEqual([null, { branch: 'main', head: 'late000', dirty: 0, headChanged: null }]);
  });

  it('a session that does not observe is never asked', async () => {
    const r = await rig();
    const id = await running(r, false);
    await turn(r, id, 'one');
    expect(gits(r)).toEqual([null]);
    expect(r.runner.of('gitStatus')).toEqual([]);
  });

  it('two turn ends while the first query is out: no second query alongside; each event at most 5 s after it was stored', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.hold('gitStatus');
    await turn(r, id, 'one');
    await r.tick(2_000);
    await turn(r, id, 'two');
    expect(r.runner.pending('gitStatus')).toHaveLength(1);
    await r.tick(3_000);
    expect(gits(r)).toEqual([null]);
    await r.tick(2_000);
    expect(gits(r)).toEqual([null, null]);
    expect(r.runner.of('gitStatus')).toHaveLength(2);
  });

  it('not a repository: no git, no baseline', async () => {
    const r = await rig();
    r.runner.git('/tmp/work', { code: 'not_a_git_repo', message: 'not a git repository' });
    const id = await running(r);
    await turn(r, id, 'one');
    expect(gits(r)).toEqual([null]);
    r.runner.git('/tmp/work', { currentBranch: 'main', head: 'c0ffee0', dirty: 0 });
    await turn(r, id, 'two');
    expect(gits(r)[1]).toMatchObject({ headChanged: null });
  });

  it('a turn end the device resends after a reconnect is not asked about', async () => {
    const r = await rig();
    const id = await running(r);
    const device = r.runner.device(DEVICE);
    sendInput(r, id, 'one');
    await r.settle();
    const inputId = r.runner.inputId(id, 'one');
    device.disconnect();
    device.emitAll(id, claude.turn({ inputs: [inputId], reply: 'one' }));
    const asked = r.runner.of('gitStatus').length;
    device.connect(r.sessions);
    await r.settle();
    expect(gits(r)).toEqual([null]);
    expect(r.runner.of('gitStatus')).toHaveLength(asked);
  });

  it('the query fails for an offline device: no git', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.next('gitStatus', fail('dispatcher_offline'));
    await turn(r, id, 'one');
    expect(gits(r)).toEqual([null]);
  });
});

// Review R6: a result counts only while its event waits and before its hold_until; filling an old
// event's facts is one thing, moving the baseline another; a resent start asks nothing.
describe('git results, the baseline and resent events', () => {
  const baseOf = (r: Rig, id: string) =>
    r.db.select({ base: asSessions.gitBase }).from(asSessions).where(eq(asSessions.id, id)).get()?.base;

  it('a result after hold_until and before the tick: dropped, the turn goes without git, the baseline is unknown', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.hold('gitStatus');
    await turn(r, id, 'one');
    r.clock.advance(5_000);
    r.runner.release('gitStatus');
    await r.settle();
    await r.tick();
    await turn(r, id, 'two');
    expect(gits(r)).toMatchObject([null, { head: 'c0ffee0', headChanged: null }]);
  });

  it('a turn resent while the git of the one before is out: that one gets its facts, the baseline stays unknown', async () => {
    const r = await rig();
    const id = await running(r);
    const device = r.runner.device(DEVICE);
    r.runner.hold('gitStatus');
    await turn(r, id, 'one');
    device.disconnect();
    // A turn of claude's own, while the connection was down: resent on the reconnect.
    device.emitAll(id, [claude.text('two'), claude.result({ reply: 'two' })]);
    device.connect(r.sessions);
    await r.settle();
    r.runner.release('gitStatus');
    await r.settle();
    expect(baseOf(r, id)).toBeNull();
    await turn(r, id, 'three');
    expect(gits(r)).toMatchObject([
      { head: 'c0ffee0', headChanged: false },
      null,
      { head: 'c0ffee0', headChanged: null },
    ]);
  });

  it('a turn whose time ran out behind the query before it: not asked at all', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.hold('gitStatus');
    await turn(r, id, 'one');
    await turn(r, id, 'two');
    r.clock.advance(5_000);
    r.runner.release('gitStatus');
    await r.settle();
    await r.tick();
    // The baseline's and the first turn's.
    expect(r.runner.of('gitStatus')).toHaveLength(2);
    expect(gits(r)).toEqual([null, null]);
  });

  it('a turn resent while the start’s baseline query is out: the baseline stays unknown', async () => {
    const r = await rig();
    r.runner.hold('gitStatus');
    const id = await running(r);
    const device = r.runner.device(DEVICE);
    device.disconnect();
    device.emitAll(id, [claude.text('one'), claude.result({ reply: 'one' })]);
    device.connect(r.sessions);
    await r.settle();
    r.runner.release('gitStatus');
    await r.settle();
    expect(baseOf(r, id)).toBeNull();
    await turn(r, id, 'two');
    expect(gits(r)).toMatchObject([null, { head: 'c0ffee0', headChanged: null }]);
  });

  it('session.started resent on a reconnect: no git is asked, no baseline', async () => {
    const r = await rig();
    const id = openSession(r, { observeGit: true });
    await r.settle();
    const device = r.runner.device(DEVICE);
    device.disconnect();
    device.emit(id, claude.started());
    device.connect(r.sessions);
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ status: 'running', replaying: false });
    expect(r.runner.of('gitStatus')).toEqual([]);
    expect(baseOf(r, id)).toBeNull();
    await turn(r, id, 'one');
    expect(gits(r)).toMatchObject([{ head: 'c0ffee0', headChanged: null }]);
  });
});
