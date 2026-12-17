import { describe, expect, it } from '@vibench/test-kit';
import { claude } from '../src/testing.ts';
import { eventsOf, running, sent, starts, stopSession, turn } from './support/flow.ts';
import { DEVICE, rig, sendInput, type Rig } from './support/host.ts';

// A claim waits while the package is still stopping the session's old process (review cb-p4-rv R2): a
// retryable recovery failure (its MCP server not connected, a start with no answer) stops the process the
// package no longer counts. A start sent before that stop has its outcome finds the Dispatcher still
// holding the session: it answers session_exists, an explicit error, and the session would die. The queue
// goes on once the stop has a result or the old run's end arrives.

const MINUTE = 60_000;

/** A session whose recovery's start reported its required MCP server failed; the stop of it held. */
async function mcpFailedStopHeld(r: Rig): Promise<string> {
  const device = r.runner.device(DEVICE);
  const id = r.db.transaction((tx) =>
    r.sessions.open(tx, {
      owner: 'u',
      deviceId: DEVICE,
      cwd: '/tmp/work',
      agent: 'claude',
      observeGit: false,
      launch: { mcpServers: [{ name: 'coord', path: '/mcp/x', required: true }] },
    }),
  );
  await r.settle();
  device.emit(id, claude.started({ mcpServers: [{ name: 'coord', status: 'connected' }] }));
  await r.settle();
  await turn(r, id, 'one');
  device.disconnect();
  sendInput(r, id, 'two');
  await r.settle();
  device.crash();
  device.connect(r.sessions);
  await r.settle();
  r.runner.hold('stop');
  device.emit(id, claude.started({ mcpServers: [{ name: 'coord', status: 'failed' }] }));
  await r.settle();
  expect(eventsOf(r, 'recovery_failed')).toMatchObject([{ reason: 'mcp_not_connected', retryable: true }]);
  expect(r.runner.pending('stop')).toHaveLength(1);
  return id;
}

describe('an input while the old process is being stopped', () => {
  it('MCP not connected: no start until the stop has its result; then it comes back, not dead', async () => {
    const r = await rig();
    const id = await mcpFailedStopHeld(r);
    // A start now would get session_exists from the real Dispatcher, which still holds the session.
    sendInput(r, id, 'three');
    await r.settle();
    await r.tick(MINUTE);
    expect(starts(r, id)).toHaveLength(2);
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', recovering: true, dead: false });
    r.runner.release('stop');
    await r.settle();
    expect(starts(r, id)).toHaveLength(3);
    r.runner.device(DEVICE).emit(id, claude.started({ mcpServers: [{ name: 'coord', status: 'connected' }] }));
    await r.settle();
    expect(sent(r, id)).toEqual(['one', 'three']);
    expect(eventsOf(r, 'recovery_failed')).toHaveLength(1);
  });

  it('the old run’s end arrives before the stop’s result: the claim goes then', async () => {
    const r = await rig();
    const id = await mcpFailedStopHeld(r);
    sendInput(r, id, 'three');
    await r.settle();
    expect(starts(r, id)).toHaveLength(2);
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.settle();
    expect(starts(r, id)).toHaveLength(3);
  });

  it('a start with no answer for the time limit: the next input waits for the stop of its process', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    stopSession(r, id);
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.settle();
    r.runner.hold('start');
    r.runner.hold('stop');
    sendInput(r, id, 'two');
    await r.settle();
    await r.tick(2 * MINUTE);
    expect(eventsOf(r, 'recovery_failed')).toMatchObject([{ reason: 'start_timeout', retryable: true }]);
    expect(r.runner.pending('stop')).toHaveLength(1);
    sendInput(r, id, 'three');
    await r.settle();
    expect(starts(r, id)).toHaveLength(2);
    r.runner.release('stop');
    await r.settle();
    expect(starts(r, id)).toHaveLength(3);
  });

  it('another session on the device is claimed meanwhile', async () => {
    const r = await rig();
    const other = await running(r, {}, 'claude-other');
    await turn(r, other, 'o1');
    stopSession(r, other);
    await r.settle();
    r.runner.device(DEVICE).emit(other, claude.ended('stopped'));
    await r.settle();
    const id = await mcpFailedStopHeld(r);
    // Queued first, waiting for its stop; the other one behind it.
    sendInput(r, id, 'three');
    await r.tick(1);
    sendInput(r, other, 'o2');
    await r.settle();
    expect(starts(r, id)).toHaveLength(2);
    expect(starts(r, other)).toHaveLength(2);
  });
});
