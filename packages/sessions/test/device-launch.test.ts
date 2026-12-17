import { afterAll, describe, expect, it } from '@vibench/test-kit';
import type { CommandPayload } from '@vibench/protocol';
import type { LocalCommandPayload } from '../src/runner.ts';
import { eq } from 'drizzle-orm';
import { asSecrets } from '../src/device/schema.ts';
import { claude, fail } from '../src/testing.ts';
import { input, openOf, removeCopies, started, world, type World } from './support/device.ts';
import { CONFIG } from './support/replica-server.ts';

// The device's side of the start (issue-on-sessions.md 问题 2「启动」, step A5): the command line credential kept
// with the MCP one, the welcome's settings kept in as_meta for a run that has not connected yet, and the commands
// of an Issue's session run by their keys.

afterAll(removeCopies);

const AUTO = {
  resume: { text: 'go on', textWithLost: 'go on; {count} lost', origin: 'router' },
  continue: { text: 'continue', origin: 'router' },
};
const PLAN = { kind: 'plan' as const, native: false, via: 'reporter' as const, plan: { plan: '1. change' } };

async function connected(): Promise<World> {
  const w = await world();
  w.connect();
  await w.settle();
  return w;
}

const startsOf = (w: World, sessionId: string) =>
  w.device.runner.of('start', sessionId).map((command) => command.payload as LocalCommandPayload<'session.start'>);

/** The session takes an input and is at work when it stops: a lost end brings it back by itself. */
async function atWork(w: World, sessionId: string): Promise<void> {
  const inputId = w.uuid();
  input(w, sessionId, inputId, 'work');
  await w.settle();
  w.emit(sessionId, [...claude.taken(inputId, 'work'), claude.text('on it')]);
  await w.settle();
}

const policyOf = (w: World, sessionId: string) =>
  JSON.parse(
    (w.store.client.prepare('SELECT policy FROM as_sessions WHERE id = ?').get(sessionId) as { policy: string }).policy,
  ) as Record<string, unknown>;

const secretOf = (w: World, sessionId: string) =>
  w.store.db.select().from(asSecrets).where(eq(asSecrets.sessionId, sessionId)).get();

describe('before this run has connected (D25)', () => {
  it('a subscription session without MCP comes back with the address the last welcome gave; one with MCP waits for the server', async () => {
    const w = await connected();
    await started(w, 'as_1', {
      options: { launch: { cliEnv: true }, autoInput: AUTO },
      cliCredential: 'cli-of-as_1',
    });
    await started(w, 'as_2', { options: { autoInput: AUTO } });
    await atWork(w, 'as_1');
    await atWork(w, 'as_2');
    w.restart();
    await w.tick(1_000);
    expect(startsOf(w, 'as_1')).toEqual([
      expect.objectContaining({
        resume: { agent: 'claude', agentSessionId: expect.any(String) },
        env: { VIBENCH_URL: CONFIG.serverUrl, VIBENCH_SESSION: 'as_1', VIBENCH_SESSION_AUTH: 'cli-of-as_1' },
      }),
    ]);
    expect(startsOf(w, 'as_2')).toEqual([]);
    // The device's queue claims one recovery at a time: as_1's start first.
    w.emit('as_1', [claude.started()]);
    await w.settle();
    w.connect();
    await w.tick(1_000);
    expect(startsOf(w, 'as_2')).toHaveLength(1);
  });

  it('the idle limit and auto resume are the last welcome’s too', async () => {
    const w = await world();
    w.server.config = { ...CONFIG, idleTimeoutMs: 600_000, autoResume: false };
    w.connect();
    await w.settle();
    w.restart();
    expect(w.device.sync.host.idleTimeoutMs()).toBe(600_000);
    expect(w.device.sync.host.autoResume()).toBe(false);
    expect(w.device.sync.host.serverUrl?.('mac')).toBe(CONFIG.serverUrl);
  });

  it('a welcome without an address keeps the one before', async () => {
    const w = await connected();
    const { serverUrl: _, ...rest } = CONFIG;
    w.server.config = rest;
    w.device.disconnect();
    w.connect();
    await w.settle();
    expect(w.device.sync.host.serverUrl?.('mac')).toBe(CONFIG.serverUrl);
  });
});

describe('the credentials', () => {
  it('the command line credential is kept beside the MCP one and given at each start', async () => {
    const w = await connected();
    await started(w, 'as_1', { options: { launch: { cliEnv: true } }, cliCredential: 'cli-of-as_1' });
    expect(secretOf(w, 'as_1')).toEqual({ sessionId: 'as_1', credential: 'credential-of-as_1', cli: 'cli-of-as_1' });
    expect(startsOf(w, 'as_1')[0]?.env).toMatchObject({ VIBENCH_SESSION_AUTH: 'cli-of-as_1' });
  });

  it('retryStart: a start that failed keeps them, and the next input starts with them; without it they go', async () => {
    for (const retryStart of [true, false]) {
      const w = await connected();
      w.device.runner.next('start', fail('cwd_not_found'));
      w.server.expect('as_1');
      w.device.command(
        'sessions.open',
        openOf('as_1', { options: { launch: { cliEnv: true, retryStart } }, cliCredential: 'cli-of-as_1' }),
      );
      await w.tick(1_000);
      expect(w.device.sessions.get('as_1')).toMatchObject({ status: 'ended', dead: !retryStart });
      // The sync drops a dead session's credentials at its next tick.
      await w.tick(1_000);
      if (!retryStart) {
        expect(secretOf(w, 'as_1')).toBeUndefined();
        continue;
      }
      expect(secretOf(w, 'as_1')?.cli).toBe('cli-of-as_1');
      // The retry, a fresh input (a plain one would be the start's first words, late, and fail with it).
      expect(w.device.command('sessions.send', { sessionId: 'as_1', inputId: w.uuid(), text: 'again', fresh: true })).toMatchObject({ ok: true });
      await w.tick(1_000);
      expect(startsOf(w, 'as_1')).toHaveLength(2);
      expect(startsOf(w, 'as_1')[1]?.env).toMatchObject({ VIBENCH_SESSION_AUTH: 'cli-of-as_1' });
    }
  });
});

describe('the commands of an Issue’s session, each once by its key', () => {
  it('sessions.send carries images and fresh', async () => {
    const w = await connected();
    w.server.expect('as_1');
    w.device.command('sessions.open', openOf('as_1', { options: { launch: {} } }));
    const images = [{ path: '/tmp/a.png', mime: 'image/png' as const }];
    const inputId = w.uuid();
    expect(w.device.command('sessions.send', { sessionId: 'as_1', inputId, text: 'look', images })).toEqual({
      ok: true,
      value: {},
    });
    await w.settle();
    w.emit('as_1', [claude.started()]);
    await w.settle();
    expect(w.device.runner.of('send', 'as_1').map((command) => command.payload)).toEqual([
      { sessionId: 'as_1', text: 'look', inputId, images },
    ]);
    expect(
      w.device.command('sessions.send', { sessionId: 'as_1', inputId: w.uuid(), text: 'again', fresh: true }),
    ).toEqual({
      ok: false,
      error: { code: 'session_not_ended', message: expect.any(String) },
    });
    w.emit('as_1', claude.turn({ inputs: [inputId], reply: 'done' }));
    await w.settle();
    const more = { sessionId: 'as_1', inputId: w.uuid(), text: 'more', images };
    expect(w.device.command('sessions.send', more)).toEqual({ ok: true, value: {} });
    expect(w.device.command('sessions.send', more)).toEqual({ ok: true, value: {} });
    await w.settle();
    const sends = w.device.runner.of('send', 'as_1');
    expect(sends).toHaveLength(2);
    expect(sends[1]?.payload).toEqual(more);
  });

  it('sessions.configure: the policy, again by its key changes nothing more', async () => {
    const w = await connected();
    await started(w, 'as_1');
    const configure = { sessionId: 'as_1', commandId: w.uuid(), policy: { afterHalt: 'wait' as const } };
    expect(w.device.command('sessions.configure', configure)).toEqual({ ok: true, value: {} });
    expect(policyOf(w, 'as_1')).toMatchObject({ afterHalt: 'wait' });
    w.device.command('sessions.configure', { ...configure, commandId: w.uuid(), policy: { afterHalt: 'resume' } });
    expect(w.device.command('sessions.configure', configure)).toEqual({ ok: true, value: {} });
    expect(policyOf(w, 'as_1')).toMatchObject({ afterHalt: 'resume' });
  });

  it('sessions.compact and sessions.release: each goes once', async () => {
    const w = await connected();
    await started(w, 'as_1');
    const compact = { sessionId: 'as_1', commandId: w.uuid() };
    expect(w.device.command('sessions.compact', compact)).toEqual({ ok: true, value: {} });
    expect(w.device.command('sessions.compact', compact)).toEqual({ ok: true, value: {} });
    await w.settle();
    expect(w.device.runner.of('compact', 'as_1')).toHaveLength(1);
    w.emit('as_1', claude.turn({ reply: 'compacted' }));
    await w.settle();
    const release = { sessionId: 'as_1', commandId: w.uuid() };
    expect(w.device.command('sessions.release', release)).toEqual({ ok: true, value: {} });
    expect(w.device.command('sessions.release', release)).toEqual({ ok: true, value: {} });
    await w.settle();
    expect(w.device.runner.of('stop', 'as_1')).toHaveLength(1);
  });

  it('sessions.compact refused: the error by its name, not kept', async () => {
    const w = await connected();
    await started(w, 'as_1');
    const inputId = w.uuid();
    input(w, 'as_1', inputId, 'work');
    await w.settle();
    w.emit('as_1', [...claude.taken(inputId, 'work'), claude.text('on it')]);
    await w.settle();
    const compact = { sessionId: 'as_1', commandId: w.uuid() };
    expect(w.device.command('sessions.compact', compact)).toMatchObject({
      ok: false,
      error: { code: 'session_not_idle' },
    });
    await w.settle();
    w.emit('as_1', claude.turn({ inputs: [inputId], reply: 'done' }));
    await w.settle();
    expect(w.device.command('sessions.compact', compact)).toEqual({ ok: true, value: {} });
  });

  it('sessions.add_request, then sessions.answer of it: the plan, and the answer goes as the message', async () => {
    const w = await connected();
    await started(w, 'as_1', { options: { launch: { requests: 'ask' } } });
    const add = { sessionId: 'as_1', requestId: 'plan_1', request: PLAN };
    expect(w.device.command('sessions.add_request', add)).toEqual({ ok: true, value: {} });
    expect(w.device.command('sessions.add_request', add)).toEqual({ ok: true, value: {} });
    const requests = w.device.sessions.items('as_1').items.filter((item) => item.kind === 'request');
    expect(requests).toHaveLength(1);
    const inputId = w.uuid();
    const answer = {
      sessionId: 'as_1',
      requestId: 'plan_1',
      inputId,
      native: null,
      message: { text: 'go ahead', origin: 'plan_approved', interrupt: false },
      submission: { decision: 'approve' },
    };
    expect(w.device.command('sessions.answer', answer)).toEqual({ ok: true, value: {} });
    expect(w.device.command('sessions.answer', answer)).toEqual({ ok: true, value: {} });
    await w.settle();
    expect(w.device.runner.of('send', 'as_1').map((command) => (command.payload as { text: string }).text)).toEqual([
      'go ahead',
    ]);
  });

  it('sessions.cancel_request records inputId once', async () => {
    const w = await connected();
    await started(w, 'as_1', { options: { launch: { requests: 'ask' } } });
    w.emit('as_1', [claude.request('req-q')]);
    await w.settle();
    const payload = {
      sessionId: 'as_1',
      requestId: 'req-q',
      inputId: w.uuid(),
      native: { behavior: 'deny', message: 'no' },
    };
    for (let i = 0; i < 2; i++)
      expect(w.device.command('sessions.cancel_request', payload)).toEqual({ ok: true, value: {} });
    expect(w.store.client.prepare('SELECT key FROM as_applied WHERE key = ?').all(payload.inputId)).toEqual([
      { key: payload.inputId },
    ]);
  });

  it('sessions.answer while another input is not known to have arrived: request_delivery_unresolved, not kept', async () => {
    const w = await connected();
    await started(w, 'as_1', { options: { launch: { requests: 'ask' } } });
    w.emit('as_1', [claude.request('req-q')]);
    await w.settle();
    const answer = (inputId: string) => ({
      sessionId: 'as_1',
      requestId: 'req-q',
      inputId,
      native: null,
      message: { text: 'my answer', origin: 'question_answer', interrupt: false },
      submission: { answers: [] },
    });
    w.device.runner.next('send', fail('command_timeout'));
    expect(w.device.command('sessions.answer', answer(w.uuid()))).toEqual({ ok: true, value: {} });
    await w.settle();
    expect(w.device.command('sessions.answer', answer(w.uuid()))).toMatchObject({
      ok: false,
      error: { code: 'request_delivery_unresolved' },
    });
  });
});

// The fifth table of 「实现时要逐条对的六张表」: per kind of session, whether Claude's pause holds its start, whether it
// waits for the server, whether it asks for the Claude API key, and the address it is given (the last welcome's).
describe('the gates by kind of session', () => {
  const CLI = '/Users/me/.vibench/bin/vibench';
  type Options = Partial<CommandPayload<'sessions.open'>['options']>;
  const ROWS: { name: string; options: Options; paused: boolean; waits: boolean; asks: boolean }[] = [
    { name: 'Issue, Claude, subscription', options: { launch: { cliEnv: true } }, paused: true, waits: false, asks: false },
    {
      name: 'Issue, Claude, API key',
      options: { provider: 'api', claudeCredentialUserId: 'u1', launch: { cliEnv: true } },
      paused: true,
      waits: true,
      asks: true,
    },
    { name: 'Issue, Codex', options: { agent: 'codex', launch: { cliEnv: true } }, paused: false, waits: false, asks: false },
    {
      name: 'Reporter, subscription',
      options: { launch: { permissions: 'read_with_cli', cli: CLI, cliEnv: true } },
      paused: true,
      waits: false,
      asks: false,
    },
    { name: 'Coordinator, MCP', options: {}, paused: true, waits: true, asks: false },
  ];

  it.each(ROWS)('$name', async (row) => {
    let paused = false;
    const w = await world({ claudeBlocked: () => paused });
    w.server.claudeApi = (request) => ({
      kind: 'sessions.claude_api',
      requestId: request.requestId,
      claudeAuth: { mode: 'api_key', apiKey: 'key' },
      version: 'v1',
    });
    w.connect();
    await w.settle();
    const open = (sessionId: string) => {
      w.server.expect(sessionId);
      w.device.command('sessions.open', openOf(sessionId, { options: row.options, cliCredential: 'cli' }));
    };
    // Claude's pause.
    paused = true;
    open('as_1');
    await w.tick(1_000);
    expect(startsOf(w, 'as_1')).toHaveLength(row.paused ? 0 : 1);
    paused = false;
    await w.tick(1_000);
    expect(startsOf(w, 'as_1')).toHaveLength(1);
    // The server out of reach: the address is the last welcome's.
    w.device.disconnect();
    open('as_2');
    await w.tick(1_000);
    expect(startsOf(w, 'as_2')).toHaveLength(row.waits ? 0 : 1);
    w.connect();
    await w.tick(1_000);
    const [start] = startsOf(w, 'as_2');
    expect(start).toBeDefined();
    // The Claude API key, asked right before the start.
    const asked = w.device.sent.filter(
      (frame) => frame.kind === 'sessions.claude_api.request' && frame.sessionId === 'as_2',
    );
    expect(asked).toHaveLength(row.asks ? 1 : 0);
    expect(start!.claudeAuth !== undefined).toBe(row.asks);
    if (row.options.launch?.cliEnv) expect(start!.env?.VIBENCH_URL).toBe(CONFIG.serverUrl);
    else expect(start!.mcpServers?.[0]?.url).toBe(`${CONFIG.serverUrl}/mcp/coordinator`);
  });
});
