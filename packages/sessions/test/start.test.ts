import { eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { asSessions, type StartFailedEvent } from '../src/index.ts';
import { claude, fail } from '../src/testing.ts';
import { DEVICE, kinds, openSession, type Rig, rig, sendInput } from './support/host.ts';

// Criterion 6 (kb/plans/coordinator/sessions-package.md「开和启动」): what each result of the start
// command leads to. Only an explicit error fails the start; no answer waits for the process or the
// time limit; a refusal before it went out is as if it was never sent.

describe('the start', () => {
  it('an explicit error: one start_failed, with the two queued inputs failed on it', async () => {
    const r = await rig();
    r.runner.next('start', fail('cwd_not_found', 'no such directory'));
    const id = openSession(r);
    const one = sendInput(r, id, 'one');
    const two = sendInput(r, id, 'two');
    await r.settle();
    await r.tick(10_000);
    expect(kinds(r.taken)).toEqual(['start_failed']);
    expect(r.taken[0]).toMatchObject({
      failed: [one, two],
      error: { code: 'cwd_not_found', message: 'no such directory' },
    });
    expect(r.sessions.input(id, one)?.delivery).toBe('failed');
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', endReason: 'failed', dead: true });
    expect(r.runner.of('send')).toEqual([]);
    expect(() => sendInput(r, id, 'three')).toThrow(/cannot be used/);
  });

  it('no answer, then the process says it started: running, the queued inputs go, no start_failed', async () => {
    const r = await rig();
    r.runner.next('start', fail('command_timeout'));
    const id = openSession(r);
    sendInput(r, id, 'one');
    await r.settle();
    expect(r.sessions.get(id)?.status).toBe('starting');
    await r.tick(60_000);
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    expect(r.runner.order(id)).toEqual(['start', 'send:one']);
    expect(kinds(r.taken)).toEqual(['started']);
  });

  it('no answer and no process until the time limit: the stop goes out and the start failed', async () => {
    const r = await rig();
    r.runner.next('start', fail('dispatcher_disconnected'));
    const id = openSession(r);
    await r.settle();
    await r.tick(119_000);
    expect(kinds(r.taken)).toEqual([]);
    await r.tick(1_000);
    expect(r.runner.order(id)).toEqual(['start', 'stop']);
    expect(kinds(r.taken)).toEqual(['start_failed']);
    expect((r.taken[0] as StartFailedEvent).error.code).toBe('start_timeout');
  });

  it('refused before it went out: sent again once it can be', async () => {
    const r = await rig();
    r.runner.next('start', fail('dispatcher_offline'));
    const id = openSession(r);
    await r.settle();
    expect(r.runner.of('start', id)).toHaveLength(1);
    await r.tick(1_000);
    expect(r.runner.of('start', id)).toHaveLength(2);
    expect(kinds(r.taken)).toEqual([]);
  });

  it('refused because the Dispatcher is going away: sent again on its next connection, not before (phase 4)', async () => {
    const r = await rig();
    r.runner.next('start', fail('shutting_down'));
    const id = openSession(r);
    await r.settle();
    await r.tick(1_000);
    expect(r.runner.of('start', id)).toHaveLength(1);
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    expect(r.runner.of('start', id)).toHaveLength(2);
    expect(kinds(r.taken)).toEqual([]);
  });

  it('opened and restarted before the start went out; the device does not know the session: not lost, the start goes out', async () => {
    const r = await rig();
    r.runner.device(DEVICE).disconnect();
    const id = openSession(r);
    await r.settle();
    r.restart();
    await r.settle();
    expect(r.runner.order(id)).toEqual(['start']);
    expect(r.sessions.get(id)).toMatchObject({ status: 'starting', endReason: null });
    expect(kinds(r.taken)).toEqual([]);
  });

  it('the start went out and the server restarted; the device does not know it: the start goes again', async () => {
    const r = await rig();
    r.runner.hold('start');
    const id = openSession(r);
    await r.settle();
    r.runner.devices.get(DEVICE)!.sessions.delete(id);
    r.restart();
    await r.settle();
    expect(r.runner.of('start', id)).toHaveLength(2);
    expect(r.sessions.get(id)?.status).toBe('starting');
  });

  it('opened while the device is offline: the start waits, nothing fails; it goes out when the device connects', async () => {
    const r = await rig();
    const device = r.runner.device(DEVICE);
    device.disconnect();
    const id = openSession(r);
    await r.tick(600_000);
    expect(r.runner.of('start', id)).toEqual([]);
    expect(kinds(r.taken)).toEqual([]);
    device.connect(r.sessions);
    await r.settle();
    expect(r.runner.of('start', id)).toHaveLength(1);
  });

  it('a required MCP server not connected: start_failed, the process is stopped, no input was ever sent', async () => {
    const r = await rig();
    const id = openSession(r, { launch: { mcpServers: [{ name: 'coordinator', path: '/mcp', required: true }] } });
    sendInput(r, id, 'one');
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.started({ mcpServers: [{ name: 'coordinator', status: 'failed' }] }));
    await r.settle();
    expect(kinds(r.taken)).toEqual(['start_failed']);
    expect((r.taken[0] as StartFailedEvent).error).toMatchObject({ code: 'mcp_not_connected' });
    expect(r.runner.order(id)).toEqual(['start', 'stop']);
  });

  it('the required MCP server connected: started, with the servers on it', async () => {
    const r = await rig();
    const id = openSession(r, { launch: { mcpServers: [{ name: 'coordinator', path: '/mcp', required: true }] } });
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.started({ mcpServers: [{ name: 'coordinator', status: 'connected' }] }));
    await r.settle();
    expect(r.taken).toMatchObject([{ kind: 'started', mcpServers: [{ name: 'coordinator', status: 'connected' }] }]);
  });

  it('no address of this server for the device: the start fails, nothing is sent', async () => {
    const r = await rig({ serverUrl: null });
    const id = openSession(r, { launch: { mcpServers: [{ name: 'coordinator', path: '/mcp' }] } });
    await r.settle();
    expect(r.runner.of('start', id)).toEqual([]);
    expect(r.taken).toMatchObject([{ kind: 'start_failed', error: { code: 'no_server_url' } }]);
  });

  it('stopped before the start went out: no command, ended because its user stopped it', async () => {
    const r = await rig();
    r.runner.device(DEVICE).disconnect();
    const id = openSession(r);
    const input = sendInput(r, id, 'one');
    await r.settle();
    r.db.transaction((tx) => r.sessions.stop(tx, id));
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    expect(r.runner.order(id)).toEqual([]);
    expect(r.taken).toMatchObject([
      { kind: 'ended', reason: 'stopped', lastEnd: { failed: [input], stopRequested: true } },
    ]);
  });
});

// Review R10 had every start fail without an address of this server; since the sixth period's A5
// (issue-on-sessions.md 问题 2「启动」) only a session that hands it to its process needs it (MCP servers, cliEnv).
describe('no address of this server for the device', () => {
  it('no MCP servers nor cliEnv: the start goes all the same, and the input after it', async () => {
    const r = await rig({ serverUrl: null });
    const id = openSession(r);
    sendInput(r, id, 'one');
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    expect(r.runner.order(id)).toEqual(['start', 'send:one']);
    expect(kinds(r.taken)).toEqual(['started']);
  });
});

// Review R11: one start, one started — the dedupe key run:<run_seq> keeps a second one from its user; a
// second session.started of the same run with a new seq changes nothing else either (its items are
// stored and shown, as the server's sessions do).
describe('a second session.started of the same run', () => {
  it('a new seq: one started, one baseline query, the start time stays', async () => {
    const r = await rig();
    const id = openSession(r, { observeGit: true });
    await r.settle();
    const device = r.runner.device(DEVICE);
    device.emit(id, claude.started());
    await r.settle();
    const startedAt = r.sessions.get(id)?.startedAt;
    r.clock.advance(1_000);
    device.emit(id, claude.started());
    await r.settle();
    expect(kinds(r.taken)).toEqual(['started']);
    expect(r.runner.of('gitStatus')).toHaveLength(1);
    expect(r.sessions.get(id)).toMatchObject({ status: 'running', startedAt, runSeq: 1 });
  });
});

// startedAt across a resume (review rl-p6-rev8 B2). An Issue's session (policy.statusItems) keeps the time it was
// first ready, as the server's old module did (session.startedAt ?? event.ts); only a fresh start clears it (I18). A
// Coordinator's session shows this run's start, as its contract says (kb/plans/coordinator/sessions-package.md). The
// idle release counts from this run's start either way.
describe('startedAt across a resume', () => {
  async function resumed(r: Rig, id: string, gapMs = 60_000) {
    sendInput(r, id, 'one');
    await r.settle();
    const device = r.runner.device(DEVICE);
    device.emit(id, claude.started());
    await r.settle();
    const first = r.sessions.get(id)?.startedAt;
    expect(first).toEqual(expect.any(String));
    for (const event of claude.turn()) device.emit(id, event);
    device.emit(id, claude.ended('stopped'));
    await r.settle();
    r.clock.advance(gapMs);
    sendInput(r, id, 'two');
    await r.settle();
    device.emit(id, claude.started());
    await r.settle();
    return { first, now: r.clock.now().toISOString() };
  }

  it("an Issue's session keeps the first start time", async () => {
    const r = await rig();
    const id = openSession(r, { policy: { afterHalt: 'resume', tasks: null, statusItems: true } });
    const { first } = await resumed(r, id);
    expect(r.sessions.get(id)).toMatchObject({ status: 'running', startedAt: first, runSeq: 2 });
  });

  it("a Coordinator's session shows this run's start", async () => {
    const r = await rig();
    const id = openSession(r);
    const { first, now } = await resumed(r, id);
    expect(now).not.toBe(first);
    expect(r.sessions.get(id)).toMatchObject({ status: 'running', startedAt: now, runSeq: 2 });
  });

  it("an Issue's session back after a long quiet counts its idle time from this run's start", async () => {
    const r = await rig({ idleTimeoutMs: 30 * 60_000 });
    const id = openSession(r, { policy: { afterHalt: 'resume', tasks: null, statusItems: true } });
    const { first } = await resumed(r, id, 2 * 60 * 60_000);
    const device = r.runner.device(DEVICE);
    for (const event of claude.turn()) device.emit(id, event);
    await r.settle();
    await r.tick(5_000);
    await r.settle();
    // As after a start without words of its own (a compaction's): quiet since before this run, its first start long ago.
    const longAgo = new Date(Date.parse(first!) - 60 * 60_000).toISOString();
    r.db.update(asSessions).set({ quietSince: longAgo }).where(eq(asSessions.id, id)).run();
    await r.tick(1_000);
    await r.settle();
    expect(r.runner.of('stop')).toHaveLength(0);
  });
});

// The web keeps the newest copy of a session by its updatedAt (sync.ts newerCopy): changes in the same millisecond
// still make it newer each time, as the server's nextUpdatedAt and the items here.
describe('updatedAt within one millisecond', () => {
  it('every change of the session is newer than the one before', async () => {
    const r = await rig();
    const id = openSession(r);
    sendInput(r, id, 'one');
    await r.settle();
    const device = r.runner.device(DEVICE);
    const times: string[] = [];
    const updatedAt = () => r.db.select().from(asSessions).where(eq(asSessions.id, id)).get()!.updatedAt;
    device.emit(id, claude.started());
    await r.settle();
    times.push(updatedAt());
    for (const event of claude.turn()) device.emit(id, event);
    await r.settle();
    times.push(updatedAt());
    expect(times[1]! > times[0]!).toBe(true);
  });
});

// Review R12: claude went on in a session of its own (/clear, protocol v17): its id and record change, as
// on the server's sessions; nothing else does.
describe('claude goes on in another session of its own', () => {
  it('session.agent_session_changed: the new id; no event for the user', async () => {
    const r = await rig();
    const id = openSession(r, { observeGit: false });
    await r.settle();
    const device = r.runner.device(DEVICE);
    device.emit(id, claude.started({ agentSessionId: 'before' }));
    await r.settle();
    device.emit(id, {
      name: 'session.agent_session_changed',
      payload: { agentSessionId: 'after', transcriptPath: '/tmp/work/after.jsonl' },
    });
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ status: 'running', agentSessionId: 'after' });
    expect(r.db.select({ path: asSessions.transcriptPath }).from(asSessions).where(eq(asSessions.id, id)).get()?.path).toBe(
      '/tmp/work/after.jsonl',
    );
    expect(kinds(r.taken)).toEqual(['started']);
  });
});
