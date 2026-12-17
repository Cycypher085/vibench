import { describe, expect, it } from '@vibench/test-kit';
import type { LocalCommandPayload } from '../src/runner.ts';
import { credentialOf } from '../src/credential.ts';
import { claude } from '../src/testing.ts';
import { eventsOf, running, sent, starts, working } from './support/flow.ts';
import { AUTO, DEVICE, openSession, rig, sendInput, type Rig } from './support/host.ts';

// The gates a session that cannot do without the server passes on the device (sessions-on-device.md D18, D19,
// D20; step 5). Held by the server being out of reach: the start and the inputs, nothing else, and nothing
// reported. The Claude API key: asked for right before a start, never for a session that runs. The MCP
// credential: the host's when it has one.

const MCP = { mcpServers: [{ name: 'coordinator', path: '/mcp/coordinator', required: true }] };
const OPTIONAL_MCP = { mcpServers: [{ name: 'coordinator', path: '/mcp/coordinator', required: false }] };

/** A rig whose server can be made unreachable; reachable to begin with unless told. */
async function heldRig(options: { reachable?: boolean; serverUrl?: string | null; autoResume?: boolean } = {}) {
  const r = await rig({ serverUrl: options.serverUrl, autoResume: options.autoResume });
  const server = { reachable: options.reachable ?? true };
  r.host.serverReachable = () => server.reachable;
  return { r, server };
}

const nothingWritten = (r: Rig, id: string) => {
  expect(starts(r, id)).toEqual([]);
  expect(r.taken.filter((event) => event.sessionId === id)).toEqual([]);
  expect(r.sessions.get(id)).toMatchObject({ status: 'starting', wait: null, recoveryFailed: null });
};

describe('D18: the server out of reach', () => {
  it('a session with MCP servers does not start, records no wait, writes no event; the queued input does not go; reachable, it starts and the input goes', async () => {
    const { r, server } = await heldRig({ reachable: false });
    const id = openSession(r, { launch: MCP });
    const input = sendInput(r, id, 'one');
    await r.settle();
    await r.tick(5 * 60_000);
    nothingWritten(r, id);
    expect(r.client.prepare('SELECT offline FROM as_sessions WHERE id = ?').get(id)).toEqual({ offline: null });
    expect(r.sessions.input(id, input)?.delivery).toBe('queued');
    server.reachable = true;
    await r.tick(1_000);
    expect(starts(r, id)).toHaveLength(1);
    r.runner.device(DEVICE).emit(id, claude.started({ mcpServers: [{ name: 'coordinator', status: 'connected' }] }));
    await r.settle();
    expect(sent(r, id)).toEqual(['one']);
  });

  it('MCP servers that need not connect, a subscription (an ordinary Worker): held the same; never connected (no address) is no failed start', async () => {
    const { r, server } = await heldRig({ reachable: false, serverUrl: null });
    const id = openSession(r, { launch: OPTIONAL_MCP });
    await r.settle();
    await r.tick(60_000);
    nothingWritten(r, id);
    server.reachable = true;
    r.host.serverUrl = () => 'http://127.0.0.1:4620';
    await r.tick(1_000);
    expect(starts(r, id)).toHaveLength(1);
  });

  it('the Claude API, no MCP server: held the same', async () => {
    const { r } = await heldRig({ reachable: false });
    let asked = 0;
    r.host.resolveClaudeApi = () => {
      asked++;
      return { ok: true, claudeAuth: { mode: 'api_key', apiKey: 'k' }, version: 'v' };
    };
    const id = openSession(r, { provider: 'api', claudeCredentialUserId: 'u1' });
    await r.settle();
    await r.tick(60_000);
    nothingWritten(r, id);
    expect(asked).toBe(0);
  });

  it('neither MCP servers nor the Claude API: not held', async () => {
    const { r } = await heldRig({ reachable: false });
    const id = openSession(r);
    await r.settle();
    expect(starts(r, id)).toHaveLength(1);
  });

  it('a running session: its queued input waits; an interrupt, a decline and the stop asked for still go', async () => {
    const { r, server } = await heldRig();
    const id = await running(r, { launch: OPTIONAL_MCP });
    await working(r, id, 'one');
    server.reachable = false;
    const two = sendInput(r, id, 'two');
    r.runner.device(DEVICE).emit(id, claude.request('req-1', 'AskUserQuestion', { questions: [] }));
    await r.settle();
    expect(r.db.transaction((tx) => r.sessions.interrupt(tx, id))).toBe('turn');
    await r.settle();
    expect(sent(r, id)).toEqual(['one']);
    expect(r.sessions.input(id, two)?.delivery).toBe('queued');
    expect(r.runner.of('interrupt', id)).toHaveLength(1);
    expect(r.runner.of('answer', id)).toHaveLength(1);
    await r.tick(5 * 60_000);
    expect(eventsOf(r, 'waiting')).toEqual([]);
    r.db.transaction((tx) => r.sessions.stop(tx, id));
    await r.settle();
    expect(r.runner.of('stop', id)).toHaveLength(1);
  });

  it('a quiet session is still released at its time', async () => {
    const r = await rig({ idleTimeoutMs: 60_000 });
    const server = { reachable: true };
    r.host.serverReachable = () => server.reachable;
    const id = await running(r, { launch: OPTIONAL_MCP });
    server.reachable = false;
    await r.tick(61_000);
    expect(r.runner.of('stop', id)).toHaveLength(1);
  });

  it('in the recovery queue: waits without a write, not given up as auto_resume_off; reachable, it is claimed', async () => {
    const { r, server } = await heldRig({ autoResume: false });
    const id = await running(r, { launch: OPTIONAL_MCP, autoInput: AUTO });
    await working(r, id, 'one');
    server.reachable = false;
    r.runner.device(DEVICE).emit(id, claude.ended('lost'));
    await r.settle();
    await r.tick(5 * 60_000);
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', recovering: true, recoveryFailed: null });
    expect(eventsOf(r, 'recovery_failed')).toEqual([]);
    expect(eventsOf(r, 'waiting')).toEqual([]);
    // Reachable: the queue goes on with what the server says now (auto resume off here).
    server.reachable = true;
    await r.tick(1_000);
    expect(eventsOf(r, 'recovery_failed')).toEqual([expect.objectContaining({ reason: 'auto_resume_off' })]);
  });

  it('a claimed recovery the gate holds does not hold another session of the device in the queue', async () => {
    const { r, server } = await heldRig();
    const held = await running(r, { launch: OPTIONAL_MCP, autoInput: AUTO });
    const free = await running(r, { autoInput: AUTO });
    await working(r, held, 'one');
    await working(r, free, 'two');
    r.runner.hold('start');
    r.runner.device(DEVICE).crash();
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    // One of them is claimed, its start out and held; the server goes away; its start fails without an answer.
    server.reachable = false;
    for (const command of r.runner.pending('start'))
      command.resolve({ ok: false, error: { code: 'dispatcher_offline', message: 'x' } });
    await r.tick(1_000);
    await r.tick(1_000);
    // The free one starts whatever the held one does.
    expect(starts(r, free).length).toBeGreaterThanOrEqual(2);
  });
});

describe('D19: the Claude API key, asked for right before a start', () => {
  async function apiRig() {
    const r = await rig();
    const ready = new Set<string>();
    const asked: string[] = [];
    const resolved: [string, string | null, string][] = [];
    r.host.claudeApiReady = (sessionId) => {
      asked.push(sessionId);
      return ready.has(sessionId);
    };
    r.host.resolveClaudeApi = (deviceId, userId, sessionId) => {
      resolved.push([deviceId, userId, sessionId]);
      return { ok: true, claudeAuth: { mode: 'api_key', apiKey: 'k' }, version: 'v' };
    };
    return { r, ready, asked, resolved };
  }

  it('not ready: no start; ready: it starts with the key resolved for the session', async () => {
    const { r, ready, asked, resolved } = await apiRig();
    const id = openSession(r, { provider: 'api', claudeCredentialUserId: 'u1' });
    await r.settle();
    expect(asked).toContain(id);
    expect(starts(r, id)).toEqual([]);
    expect(resolved).toEqual([]);
    expect(r.sessions.get(id)).toMatchObject({ status: 'starting', wait: null });
    ready.add(id);
    await r.tick(1_000);
    expect(resolved).toEqual([[DEVICE, 'u1', id]]);
    expect(starts(r, id)).toHaveLength(1);
  });

  it('a running API session’s inputs and stop do not ask', async () => {
    const { r, ready, asked } = await apiRig();
    const id = openSession(r, { provider: 'api', claudeCredentialUserId: 'u1' });
    ready.add(id);
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    asked.length = 0;
    sendInput(r, id, 'one');
    await r.settle();
    r.db.transaction((tx) => r.sessions.stop(tx, id));
    await r.settle();
    expect(sent(r, id)).toEqual(['one']);
    expect(r.runner.of('stop', id)).toHaveLength(1);
    expect(asked).toEqual([]);
  });

  it('a subscription session is never asked about', async () => {
    const { r, asked } = await apiRig();
    const id = openSession(r);
    await r.settle();
    expect(starts(r, id)).toHaveLength(1);
    expect(asked).toEqual([]);
  });

  it('what came back is a failure: the start fails as it does now', async () => {
    const { r, ready } = await apiRig();
    r.host.resolveClaudeApi = () => ({ ok: false, error: { code: 'claude_api_key_missing', message: 'no key' } });
    const id = openSession(r, { provider: 'api', claudeCredentialUserId: 'u1' });
    ready.add(id);
    await r.tick(1_000);
    expect(starts(r, id)).toEqual([]);
    expect(eventsOf(r, 'start_failed')).toEqual([
      expect.objectContaining({ sessionId: id, error: expect.objectContaining({ code: 'claude_api_key_missing' }) }),
    ]);
  });
});

describe('D20: the MCP credential', () => {
  const token = (r: Rig, id: string) =>
    (starts(r, id)[0] as LocalCommandPayload<'session.start'> | undefined)?.env?.VIBENCH_MCP_TOKEN;

  it('the host’s, when it has one and no key', async () => {
    const r = await rig();
    delete (r.host as { secret?: string }).secret;
    r.host.mcpCredential = (sessionId) => `given-${sessionId}`;
    const id = openSession(r, { launch: MCP });
    await r.settle();
    expect(token(r, id)).toBe(`given-${id}`);
  });

  it('worked out from the key when the host has none to give', async () => {
    const r = await rig();
    const id = openSession(r, { launch: MCP });
    await r.settle();
    expect(token(r, id)).toBe(credentialOf('test-secret', id));
  });

  /** A host with no key that gives this for every session. */
  const given = (r: Rig, credential: string | undefined) => {
    delete (r.host as { secret?: string }).secret;
    r.host.mcpCredential = () => credential;
  };

  it('none at all: the start fails, it does not go without its MCP servers', async () => {
    const r = await rig();
    given(r, undefined);
    const id = openSession(r, { launch: MCP });
    await r.settle();
    expect(starts(r, id)).toEqual([]);
    expect(eventsOf(r, 'start_failed')).toEqual([
      expect.objectContaining({ sessionId: id, error: expect.objectContaining({ code: 'mcp_credential_missing' }) }),
    ]);
  });

  it('an empty one counts as none (review S1)', async () => {
    const r = await rig();
    given(r, '');
    const id = openSession(r, { launch: MCP });
    await r.settle();
    expect(starts(r, id)).toEqual([]);
    expect(eventsOf(r, 'start_failed')).toEqual([
      expect.objectContaining({ sessionId: id, error: expect.objectContaining({ code: 'mcp_credential_missing' }) }),
    ]);
  });

  it('none for a recovery: a recovery that failed, as any other failed start of one; its own words not listed (review S1)', async () => {
    const r = await rig();
    const id = await running(r, { launch: OPTIONAL_MCP, autoInput: AUTO });
    await working(r, id, 'one');
    given(r, undefined);
    r.runner.device(DEVICE).emit(id, claude.ended('lost'));
    await r.settle();
    expect(starts(r, id)).toHaveLength(1);
    expect(eventsOf(r, 'start_failed')).toEqual([]);
    expect(eventsOf(r, 'recovery_failed')).toEqual([
      expect.objectContaining({
        sessionId: id,
        reason: 'start_failed',
        inputs: [],
        error: expect.objectContaining({ code: 'mcp_credential_missing' }),
      }),
    ]);
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', recovering: false });
  });
});
