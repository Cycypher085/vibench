import { describe, expect, it } from '@vibench/test-kit';
import type { SessionImage } from '@vibench/protocol';
import type { LocalCommandPayload } from '../src/runner.ts';
import { claude, codex, fail } from '../src/testing.ts';
import { eventsOf, running, starts, stopSession, turn } from './support/flow.ts';
import { AUTO, DEVICE, kinds, openSession, rig, sendInput, type Rig } from './support/host.ts';

// The start of an Issue's session (kb/plans/2026-12-07-runtime-layering/issue-on-sessions.md 问题 2「启动」, step A5):
// the permissions, cliEnv and its credential, images and fresh on send, retryStart, an event of
// its own for every failed start and recovery, and which sessions need the server's address.

const URL = 'http://127.0.0.1:4620';
const IMAGES: SessionImage[] = [{ path: '/tmp/attachments/a.png', mime: 'image/png' }];
const CLI = '/Users/me/.vibench/bin/vibench';

function sendWith(r: Rig, id: string, text: string, options: { images?: SessionImage[]; fresh?: boolean }): string {
  return r.db.transaction((tx) => r.sessions.send(tx, id, text, options));
}

const sendsOf = (r: Rig, id: string) =>
  r.runner.of('send', id).map((command) => command.payload as LocalCommandPayload<'session.send'>);

describe('the permissions of session.start (6A; the same names since B10)', () => {
  it.each([
    ['full', { permissions: 'full' }],
    ['read', { permissions: 'read' }],
    ['read_with_cli', { permissions: 'read_with_cli', cli: CLI }],
  ] as const)('%s', async (permissions, expected) => {
    const r = await rig();
    const id = openSession(r, {
      launch: { permissions, ...(permissions === 'read_with_cli' ? { cli: CLI } : {}) },
    });
    await r.settle();
    const [start] = starts(r, id);
    expect(start).toMatchObject(expected);
    if (permissions !== 'read_with_cli') expect(start).not.toHaveProperty('cli');
  });

  it('absent is full', async () => {
    const r = await rig();
    const id = openSession(r);
    await r.settle();
    expect(starts(r, id)[0]?.permissions).toBe('full');
  });
});

describe('cliEnv', () => {
  it('the process gets the address, the session and its command line credential', async () => {
    const r = await rig();
    r.host.cliCredential = (sessionId) => `cli-of-${sessionId}`;
    const id = openSession(r, { launch: { cliEnv: true } });
    await r.settle();
    expect(starts(r, id)[0]?.env).toEqual({
      VIBENCH_URL: URL,
      VIBENCH_SESSION: id,
      VIBENCH_SESSION_AUTH: `cli-of-${id}`,
    });
  });

  it('with MCP servers too: both credentials, each its own variable', async () => {
    const r = await rig();
    r.host.cliCredential = () => 'cli';
    r.host.mcpCredential = () => 'mcp';
    const id = openSession(r, {
      launch: { cliEnv: true, mcpServers: [{ name: 'vibench', path: '/mcp/vibench' }] },
    });
    await r.settle();
    expect(starts(r, id)[0]).toMatchObject({
      env: { VIBENCH_URL: URL, VIBENCH_SESSION: id, VIBENCH_SESSION_AUTH: 'cli', VIBENCH_MCP_TOKEN: 'mcp' },
      mcpServers: [{ name: 'vibench', url: `${URL}/mcp/vibench`, bearerTokenEnv: 'VIBENCH_MCP_TOKEN' }],
    });
  });

  it('without cliEnv none of the three', async () => {
    const r = await rig();
    r.host.cliCredential = () => 'cli';
    const id = openSession(r);
    await r.settle();
    expect(starts(r, id)[0]).not.toHaveProperty('env');
  });

  it('no credential to give: the start fails (cli_credential_missing), nothing started', async () => {
    const r = await rig();
    const id = openSession(r, { launch: { cliEnv: true } });
    await r.settle();
    expect(starts(r, id)).toEqual([]);
    expect(eventsOf(r, 'start_failed')[0]?.error.code).toBe('cli_credential_missing');
  });
});

describe('the address: only a session that needs it fails without one', () => {
  it('neither MCP nor cliEnv: starts without an address', async () => {
    const r = await rig({ serverUrl: null });
    const id = openSession(r);
    await r.settle();
    expect(starts(r, id)).toHaveLength(1);
    expect(kinds(r.taken)).toEqual([]);
  });

  it('cliEnv without an address: no_server_url, nothing started', async () => {
    const r = await rig({ serverUrl: null });
    r.host.cliCredential = () => 'cli';
    const id = openSession(r, { launch: { cliEnv: true } });
    await r.settle();
    expect(starts(r, id)).toEqual([]);
    expect(eventsOf(r, 'start_failed')[0]?.error.code).toBe('no_server_url');
  });

  it('a recovery without an address: a recovery that failed and can be tried again, not dead, and comes back with one', async () => {
    const server = { url: URL as string | undefined };
    const r = await rig({ autoResume: true });
    r.host.serverUrl = () => server.url;
    r.host.cliCredential = () => 'cli';
    const id = await running(r, { launch: { cliEnv: true }, autoInput: AUTO });
    await turn(r, id, 'one');
    server.url = undefined;
    r.runner.device(DEVICE).fail(id);
    await r.settle();
    sendInput(r, id, 'two');
    await r.settle();
    await r.tick(1_000);
    const failed = eventsOf(r, 'recovery_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ retryable: true, error: { code: 'no_server_url' } });
    expect(eventsOf(r, 'start_failed')).toEqual([]);
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', dead: false });
    server.url = URL;
    sendInput(r, id, 'three');
    await r.settle();
    expect(starts(r, id)).toHaveLength(2);
    expect(starts(r, id)[1]?.resume).toEqual({ agent: 'claude', agentSessionId: 'claude-session' });
  });
});

describe('retryStart (I18)', () => {
  it('a start that failed: ended and failed, not dead; the next input starts it again', async () => {
    const r = await rig();
    r.runner.next('start', fail('cwd_not_found', 'no such directory'));
    const id = openSession(r, { launch: { retryStart: true } });
    sendInput(r, id, 'one');
    await r.settle();
    expect(kinds(r.taken)).toEqual(['start_failed']);
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', endReason: 'failed', dead: false });
    sendInput(r, id, 'two');
    await r.settle();
    expect(starts(r, id)).toHaveLength(2);
    expect(starts(r, id)[1]).not.toHaveProperty('resume');
  });

  it('its first words come after the start failed (open and send are two commands): they fail with it, no second start; a fresh input starts it', async () => {
    const r = await rig();
    r.runner.next('start', fail('cwd_not_found', 'no such directory'));
    const id = openSession(r, { launch: { retryStart: true } });
    await r.settle();
    const first = sendInput(r, id, 'one');
    await r.settle();
    expect(starts(r, id)).toHaveLength(1);
    expect(r.sessions.input(id, first)).toMatchObject({ delivery: 'failed' });
    expect(eventsOf(r, 'input_failed').map((event) => event.input)).toEqual([first]);
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', endReason: 'failed', dead: false });
    r.db.transaction((tx) => r.sessions.send(tx, id, 'one', { fresh: true }));
    await r.settle();
    expect(starts(r, id)).toHaveLength(2);
  });

  it('a process that exits before its start answered fails the start; the failed answer after it adds its error', async () => {
    const r = await rig();
    r.runner.hold('start');
    const id = openSession(r, { launch: { retryStart: true } });
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.ended('exited', { exitCode: 0 }));
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', endReason: 'failed' });
    r.runner.pending('start')[0]!.resolve(fail('internal_error', 'account/read rejected'));
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({
      status: 'ended',
      endReason: 'failed',
      error: { nativeReason: 'exited', exitCode: 0, code: 'internal_error', message: 'account/read rejected' },
    });
    expect(eventsOf(r, 'start_failed')).toHaveLength(1);
  });

  it.each(['stopped', 'halted', 'shutdown'] as const)(
    'a process the Dispatcher says %s before its start answered: that end, not a failed start; the failed answer after it changes nothing',
    async (native) => {
      const r = await rig({ autoResume: false });
      r.runner.hold('start');
      const id = openSession(r, { launch: { retryStart: true } });
      await r.settle();
      r.runner.device(DEVICE).emit(id, claude.ended(native, { exitCode: 0 }));
      await r.settle();
      const ended = r.sessions.get(id);
      // A stop the package did not ask for is read as the process gone by itself (endReasonOf).
      expect(ended?.endReason).toBe(native === 'halted' ? 'halted' : 'lost');
      expect(eventsOf(r, 'start_failed')).toEqual([]);
      r.runner.pending('start')[0]!.resolve(fail('internal_error', 'account/read rejected'));
      await r.settle();
      expect(r.sessions.get(id)).toMatchObject({ status: ended?.status, endReason: ended?.endReason });
      expect(eventsOf(r, 'start_failed')).toEqual([]);
    },
  );

  it.each(['stopped', 'halted', 'shutdown'] as const)(
    'without it (a Coordinator session) a process the Dispatcher says %s before its start answered is still a failed start (审阅组 7 B1)',
    async (native) => {
      const r = await rig();
      r.runner.hold('start');
      const id = openSession(r);
      sendInput(r, id, 'batch 1');
      await r.settle();
      expect(starts(r, id)).toHaveLength(1);
      r.runner.device(DEVICE).emit(id, claude.ended(native, { exitCode: 0 }));
      await r.settle();
      expect(starts(r, id)).toHaveLength(1);
      expect(r.sessions.get(id)).toMatchObject({ status: 'ended', endReason: 'failed', dead: true });
      expect(eventsOf(r, 'start_failed')).toHaveLength(1);
    },
  );

  it('its words waiting and stopped before every start answered: brought back once, then the recovery fails, no loop (审阅组 7 B1)', async () => {
    const r = await rig();
    r.runner.hold('start');
    const id = openSession(r, { launch: { retryStart: true } });
    sendInput(r, id, 'batch 1');
    await r.settle();
    for (let round = 0; round < 3; round++) {
      r.runner.device(DEVICE).emit(id, claude.ended('stopped', { exitCode: 0 }));
      await r.settle();
    }
    expect(starts(r, id)).toHaveLength(2);
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', dead: false });
    expect(eventsOf(r, 'start_failed')).toHaveLength(1);
  });

  it('without it the same failure is dead, as before', async () => {
    const r = await rig();
    r.runner.next('start', fail('cwd_not_found', 'no such directory'));
    const id = openSession(r);
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', dead: true });
  });

  it('a recovery that failed and cannot be tried again: not dead with it, dead without it', async () => {
    for (const retryStart of [true, false]) {
      const r = await rig();
      const id = await running(r, { launch: { retryStart } });
      await turn(r, id, 'one');
      r.runner.device(DEVICE).fail(id);
      await r.settle();
      r.runner.next('start', fail('resume_failed', 'no such session'));
      sendInput(r, id, 'two');
      await r.settle();
      expect(eventsOf(r, 'recovery_failed')[0]).toMatchObject({ retryable: false });
      expect(r.sessions.get(id)?.dead).toBe(!retryStart);
    }
  });

  it('two starts in a row that fail: an event each', async () => {
    const r = await rig();
    r.runner.next('start', fail('cwd_not_found'));
    const id = openSession(r, { launch: { retryStart: true } });
    await r.settle();
    r.runner.next('start', fail('cwd_not_found'));
    // The retry: a fresh input (a plain one would be the start's first words, late).
    r.db.transaction((tx) => r.sessions.send(tx, id, 'again', { fresh: true }));
    await r.settle();
    expect(kinds(r.taken)).toEqual(['start_failed', 'start_failed']);
  });

  it('two starts in a row without an address: an event each', async () => {
    const r = await rig({ serverUrl: null });
    r.host.cliCredential = () => 'cli';
    const id = openSession(r, { launch: { retryStart: true, cliEnv: true } });
    await r.settle();
    r.db.transaction((tx) => r.sessions.send(tx, id, 'again', { fresh: true }));
    await r.settle();
    expect(eventsOf(r, 'start_failed').map((event) => event.error.code)).toEqual(['no_server_url', 'no_server_url']);
    expect(r.sessions.get(id)?.dead).toBe(false);
  });

  it('two recoveries after the same end that fail: an event each', async () => {
    const r = await rig();
    r.host.cliCredential = () => 'cli';
    const server = { url: URL as string | undefined };
    r.host.serverUrl = () => server.url;
    const id = await running(r, { launch: { retryStart: true, cliEnv: true } });
    await turn(r, id, 'one');
    r.runner.device(DEVICE).fail(id);
    await r.settle();
    server.url = undefined;
    sendInput(r, id, 'two');
    await r.settle();
    sendInput(r, id, 'three');
    await r.settle();
    const failed = eventsOf(r, 'recovery_failed');
    expect(failed.map((event) => event.error?.code)).toEqual(['no_server_url', 'no_server_url']);
    expect(failed[0]!.endRunSeq).toBe(1);
    expect(r.sessions.get(id)?.dead).toBe(false);
  });
});

describe('fresh (I18)', () => {
  /** A session that ran two turns with an Agent session, its context observed. */
  async function ranTwice(r: Rig): Promise<string> {
    const id = await running(r, { launch: { retryStart: true }, autoInput: AUTO }, 'old-agent-session');
    await turn(r, id, 'one');
    await turn(r, id, 'two');
    r.client
      .prepare('UPDATE as_sessions SET context_usage = ? WHERE id = ?')
      .run(JSON.stringify({ used: 1000, window: 200_000, at: '2026-12-01T10:00:00.000Z' }), id);
    return id;
  }

  it('after the end, with images: a new start without the old Agent session, started, the context cleared, the images go', async () => {
    const r = await rig();
    const id = await ranTwice(r);
    stopSession(r, id);
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.settle();
    const before = r.taken.length;
    const input = sendWith(r, id, 'from the top', { fresh: true, images: IMAGES });
    expect(r.sessions.get(id)).toMatchObject({ agentSessionId: null, contextUsage: null });
    await r.settle();
    expect(starts(r, id)).toHaveLength(2);
    expect(starts(r, id)[1]).not.toHaveProperty('resume');
    r.runner.device(DEVICE).emit(id, claude.started({ agentSessionId: 'new-agent-session' }));
    await r.settle();
    expect(kinds(r.taken.slice(before))).toEqual(['started']);
    expect(sendsOf(r, id).at(-1)).toMatchObject({ text: 'from the top', inputId: input, images: IMAGES });
    expect(r.sessions.get(id)?.agentSessionId).toBe('new-agent-session');
  });

  it.each(['lost', 'halted', 'released'] as const)(
    'the last run %s: the start says started, not recovered',
    async (how) => {
      const r = await rig({ autoResume: false, idleTimeoutMs: how === 'released' ? 60_000 : 0 });
      const id = await ranTwice(r);
      const device = r.runner.device(DEVICE);
      if (how === 'lost') {
        device.crash();
        device.connect(r.sessions);
      } else if (how === 'halted') {
        device.halt();
        await r.settle();
        device.unhalt();
      } else {
        await r.tick(61_000);
        device.emit(id, claude.ended('stopped'));
      }
      await r.settle();
      await r.tick(1_000);
      expect(r.sessions.get(id)).toMatchObject({ status: 'ended', endReason: how });
      const before = r.taken.length;
      sendWith(r, id, 'from the top', { fresh: true });
      await r.settle();
      expect(starts(r, id).at(-1)).not.toHaveProperty('resume');
      device.emit(id, claude.started({ agentSessionId: 'new-agent-session' }));
      await r.settle();
      expect(kinds(r.taken.slice(before))).toEqual(['started']);
    },
  );

  it('an ended session waiting for its usage limit: the wait is over, and the next limit starts its count again', async () => {
    const r = await rig({ autoResume: false });
    const id = await running(r, { launch: { retryStart: true }, autoInput: AUTO });
    const device = r.runner.device(DEVICE);
    const hit = async (text: string) => {
      sendInput(r, id, text);
      await r.settle();
      device.emit(id, claude.rateLimit(new Date(Date.parse('2026-12-01T10:30:00.000Z'))));
      device.emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, text)], end: 'usage_limit' }));
      await r.settle();
    };
    await hit('one');
    await r.tick(31 * 60_000 + 1_000);
    device.emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'continue')], end: 'usage_limit' }));
    await r.settle();
    expect(r.sessions.get(id)?.usage).toMatchObject({ phase: 'waiting', rearms: 1 });
    device.crash();
    device.connect(r.sessions);
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', usage: { phase: 'waiting' } });
    sendWith(r, id, 'from the top', { fresh: true });
    expect(r.sessions.get(id)?.usage).toBeNull();
    await r.settle();
    device.emit(id, claude.started({ agentSessionId: 'new-agent-session' }));
    await r.settle();
    device.emit(id, claude.rateLimit(new Date(Date.parse('2026-12-01T12:00:00.000Z'))));
    device.emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'from the top')], end: 'usage_limit' }));
    await r.settle();
    expect(r.sessions.get(id)?.usage).toMatchObject({ phase: 'waiting', rearms: 0 });
  });

  it('a session that runs refuses it (session_not_ended), and keeps nothing', async () => {
    const r = await rig();
    const id = await running(r);
    expect(() => sendWith(r, id, 'again', { fresh: true })).toThrow(
      expect.objectContaining({ code: 'session_not_ended' }),
    );
    expect(r.sessions.items(id).items.filter((item) => item.kind === 'user_message')).toEqual([]);
  });
});

describe('images', () => {
  it('the first input of a session without an Agent session takes them, sent with it', async () => {
    const r = await rig();
    const id = openSession(r);
    const input = sendWith(r, id, 'look', { images: IMAGES });
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    expect(sendsOf(r, id)).toEqual([{ sessionId: id, text: 'look', inputId: input, images: IMAGES }]);
  });

  it('the first input that comes after the start was reported (open and send are two commands) still takes them', async () => {
    const r = await rig();
    const id = await running(r);
    const input = sendWith(r, id, 'look', { images: IMAGES });
    await r.settle();
    expect(sendsOf(r, id)).toEqual([{ sessionId: id, text: 'look', inputId: input, images: IMAGES }]);
  });

  it('Claude receives images on a later turn of the same session without fresh', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'first');
    const inputId = sendWith(r, id, 'look', { images: IMAGES });
    await r.settle();
    expect(sendsOf(r, id).at(-1)).toEqual({ sessionId: id, text: 'look', inputId, images: IMAGES });
    expect(starts(r, id)).toHaveLength(1);
  });

  it('Codex accepts later images without restarting', async () => {
    const r = await rig();
    const id = openSession(r, { agent: 'codex', observeGit: false });
    await r.settle();
    r.runner.device(DEVICE).emit(id, codex.started());
    await r.settle();
    sendInput(r, id, 'first');
    await r.settle();
    const inputId = sendWith(r, id, 'look', { images: IMAGES });
    await r.settle();
    expect(sendsOf(r, id).at(-1)).toEqual({ sessionId: id, text: 'look', inputId, images: IMAGES });
    expect(starts(r, id)).toHaveLength(1);
  });
});
