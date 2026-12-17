import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { Hello, MonitoredProcess, MonitorStateMessage, SessionsUpMessage } from '@vibench/protocol';
import type { SessionEvent } from '@vibench/sessions';
import type { Device, DeviceMonitor } from '@vibench/http';
import type { SessionsEvent } from '@vibench/sessions';
import { composeReply } from '@vibench/prompts';
import { asCommands } from '@vibench/sessions';
import { claude } from '@vibench/sessions/testing';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it, onTestFinished, vi } from '@vibench/test-kit';
import { declined } from '../src/agents/codex/requests.ts';
import { stopSession } from '../src/cli/stop-session.ts';
import { STOP_WAIT_MS } from '../src/domain/agent-sessions.ts';
import { type Runtime, createRuntime, startRuntime } from '../src/runtime.ts';
import { agentQuota, deviceAgents, deviceSamples, devices } from '../src/db/schema.ts';
import { FAKE_ATTACHMENT_ROOT, type FakeDispatcher } from './support/fake-dispatcher.ts';
import { loadFixture } from './support/fixtures.ts';
import { type TestServer, getItems, startSession, startTestServer, waitFor, removeAfter } from './support/harness.ts';
import { immediateReporter } from './support/immediate-reporter.ts';
import quota from './fixtures/device-quota.json';

// Criterion 12 of kb/plans/coordinator/sessions-package.md: the sessions of @vibench/sessions wired
// into the server beside the old session module. One fake dispatcher carries both; each module gets
// its own events, the hello's sessions of both are acknowledged, the quota and the device page see the
// new sessions, the emergency stop stops them and waits for their end. Since phase 5 step 11 the new
// sessions run on the fake dispatcher's device and the server holds their proxy (sessions-on-device.md).

const deviceId = loadFixture<Hello>('hello').dispatcher.id;
const OWNER = 'test';
const exec = promisify(execFile);

const say = (text: string) => ({
  type: 'assistant',
  parent_tool_use_id: null,
  message: { role: 'assistant', content: [{ type: 'text', text }] },
});

/**
 * A fake dispatcher that answers repo.status as a real one does: the package asks it for git after
 * a session started, and the default answer (an empty payload) breaks the protocol and drops the connection.
 */
function connect(s: TestServer, hello?: Partial<Hello>): Promise<FakeDispatcher> {
  return s.connectDispatcher({
    ...(hello ? { hello } : {}),
    prepare: (dispatcher) => dispatcher.replyWith('repo.status', 'result.repo.status'),
  });
}

/** Opens a session of the package on the fake dispatcher's device and waits for its start command. */
async function openNew(
  s: TestServer,
  dispatcher: FakeDispatcher,
  agent: 'claude' | 'codex' = 'claude',
): Promise<string> {
  const before = dispatcher.commandsNamed('session.start').length;
  const id = s.runtime.db.transaction((tx) =>
    s.runtime.agentSessions.sessions.open(tx, { owner: OWNER, deviceId, cwd: '/Users/me/Code/demo', agent }),
  );
  await waitFor(() => dispatcher.commandsNamed('session.start')[before], 'session.start of the new session');
  return id;
}

async function startedNew(s: TestServer, dispatcher: FakeDispatcher): Promise<string> {
  const id = await openNew(s, dispatcher);
  dispatcher.emit('event.session.started', { sessionId: id });
  await dispatcher.waitForAck(id, 1);
  return id;
}

const texts = (items: { kind?: unknown; text?: unknown }[]) =>
  items.filter((item) => item.kind === 'assistant_text').map((item) => item.text);

/** The rejections nobody handled while the test runs: each would take the shared server process down. */
function watchRejections(): unknown[] {
  const seen: unknown[] = [];
  const listener = (reason: unknown) => seen.push(reason);
  process.on('unhandledRejection', listener);
  onTestFinished(() => {
    process.off('unhandledRejection', listener);
  });
  return seen;
}

/** Lets I/O run until the condition holds; for the tests on fake timers, where waitFor's sleep never ends. */
async function until(condition: () => boolean, what: string): Promise<void> {
  for (let round = 0; !condition(); round++) {
    if (round > 100_000) throw new Error(`never happened: ${what}`);
    await new Promise((done) => setImmediate(done));
  }
}

/** What the package hands its owner from now on, consumed as it comes. */
function take(s: TestServer): SessionsEvent[] {
  const taken: SessionsEvent[] = [];
  s.runtime.agentSessions.sessions.onEvent(OWNER, (event) => {
    s.runtime.db.transaction((tx) => {
      if (s.runtime.agentSessions.sessions.consume(tx, event.id)) taken.push(event);
    });
  });
  return taken;
}

describe('one dispatcher, old and new sessions', () => {
  it('each module gets its own events; after a reconnect the welcome sync lists both', async () => {
    const s = await startTestServer({}, undefined, { agentSessions: { tickMs: 0 } });
    const { dispatcher, sessionId: oldId } = await startSession(s, {}, await connect(s));
    const newId = await openNew(s, dispatcher);
    expect(dispatcher.commandsNamed('session.start').at(-1)!.payload).toMatchObject({ sessionId: newId, firstSeq: 1 });
    expect(dispatcher.commandsNamed('session.start').at(-1)!.payload).not.toHaveProperty('prompt');

    dispatcher.emit('event.session.started', { sessionId: newId });
    dispatcher.emitMessage(oldId, say('old one'));
    dispatcher.emitMessage(newId, say('new one'));
    dispatcher.emitMessage(oldId, say('old two'));
    await dispatcher.waitForAck(newId, 2);
    await dispatcher.waitForAck(oldId, 3);
    expect(texts(await getItems(s, oldId))).toEqual(['old one', 'old two']);
    expect(texts(s.runtime.agentSessions.sessions.items(newId).items)).toEqual(['new one']);

    await dispatcher.close();
    const again = await connect(s);
    expect(again.welcome!.sync.map((entry) => entry.sessionId)).toEqual(expect.arrayContaining([oldId, newId]));
    again.emitMessage(newId, say('new two'), 3);
    again.emitMessage(oldId, say('old three'), 4);
    await again.waitForAck(newId, 3);
    await again.waitForAck(oldId, 4);
    expect(texts(await getItems(s, oldId))).toEqual(['old one', 'old two', 'old three']);
    expect(texts(s.runtime.agentSessions.sessions.items(newId).items)).toEqual(['new one', 'new two']);
    expect(s.runtime.agentSessions.sessions.get(newId)).toMatchObject({ status: 'running', replaying: false });
  });

  // B10: a raw event is no message of the protocol any more (gateway.test.ts): the device's sync is the one way in.

  it('a Claude pause stops the gateway from sending a probe of Claude (guardCommand)', async () => {
    const s = await startTestServer({}, undefined, { agentSessions: { tickMs: 0 } });
    const dispatcher = await connect(s);
    s.runtime.db
      .update(devices)
      .set({ claudeGuard: { state: 'halted', reason: 'test', changedAt: new Date().toISOString() } })
      .where(eq(devices.id, deviceId))
      .run();
    const outcome = await s.runtime.gateway.sendCommand(deviceId, 'agent.inspect', { agent: 'claude' });
    expect(outcome).toMatchObject({ ok: false, error: { code: 'claude_halted' } });
    expect(dispatcher.commandsNamed('agent.inspect')).toEqual([]);
  });

  it('the device’s timer settles a finished turn once it stayed quiet; the proxy hands it over', async () => {
    const s = await startTestServer({}, undefined, { agentSessions: { tickMs: 10 } });
    const dispatcher = await connect(s);
    const { sessions } = s.runtime.agentSessions;
    const taken: SessionsEvent[] = [];
    sessions.onEvent(OWNER, (event) => {
      s.runtime.db.transaction((tx) => {
        if (sessions.consume(tx, event.id)) taken.push(event);
      });
    });
    const id = s.runtime.db.transaction((tx) =>
      sessions.open(tx, { owner: OWNER, deviceId, cwd: '/Users/me/Code/demo', agent: 'claude', observeGit: false }),
    );
    await waitFor(() => dispatcher.commandsNamed('session.start')[0], 'session.start');
    let seq = 0;
    const emit = (native: { name: string; payload: unknown }) =>
      dispatcher.deliver({ kind: 'event', sessionId: id, seq: ++seq, ts: s.clock.now().toISOString(), ...native } as SessionEvent);
    emit(claude.started());
    s.runtime.db.transaction((tx) => sessions.send(tx, id, 'hello'));
    const send = await dispatcher.waitForCommand('session.send');
    for (const native of claude.turn({ inputs: [send.payload.inputId!], reply: 'done' })) emit(native);
    await dispatcher.waitForAck(id, seq);
    await waitFor(() => taken.find((event) => event.kind === 'turn_ended'), 'turn_ended');
    expect(taken.map((event) => event.kind)).not.toContain('settled');

    s.clock.advance(3_500);
    dispatcher.tick(s.clock.now());
    await waitFor(() => taken.find((event) => event.kind === 'settled'), 'settled from the timer');
  });
});

describe('a server restart', () => {
  // Since step 11 whether an input reached claude is the device's to say (it was R16's sending → unknown here):
  // what the server had under way is the proxy's commands.
  it('the proxy sorts out what it had under way before a dispatcher connects: a command sent with no answer goes again', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agent-restart-'));
    removeAfter(dir);
    const dbPath = join(dir, 'db.sqlite');
    const first = await startTestServer({ dbPath }, undefined, { agentSessions: { tickMs: 0 } });
    const dispatcher = await connect(first);
    const id = await startedNew(first, dispatcher);
    dispatcher.hold('sessions.send');
    first.runtime.db.transaction((tx) => first.runtime.agentSessions.sessions.send(tx, id, 'hello'));
    await dispatcher.waitForCommand('sessions.send');
    const delivery = (runtime: Runtime) =>
      runtime.db
        .select({ state: asCommands.state })
        .from(asCommands)
        .where(and(eq(asCommands.sessionId, id), eq(asCommands.kind, 'send')))
        .get()?.state;
    expect(delivery(first.runtime)).toBe('sent');
    await first.close();

    // Review R16: started as main.ts starts it. Nobody knows whether the command reached the device: it goes
    // again (the device knows it by its key) by the time the server listens, before any device can connect.
    const second = createRuntime(first.runtime.config, {
      logger: { info() {}, warn() {}, error() {} },
      testReporter: immediateReporter,
      agentSessions: { tickMs: 0 },
    });
    let atListening: string | null | undefined;
    second.server.once('listening', () => {
      atListening = delivery(second);
    });
    await startRuntime(second);
    await second.close();
    expect(atListening).toBe('pending');
  });
});

describe('requests', () => {
  // The package declines every request (K12); the server's adapters give the answer, in the agent's format.
  const question = {
    isBlocking: false,
    questions: [{ id: 'a', header: 'h', question: 'A?', isOther: false, isSecret: false, options: [{ label: 'X' }] }],
  };
  const cases = [
    {
      what: 'a claude question gets Claude Code’s own rejection',
      agent: 'claude' as const,
      name: 'AskUserQuestion',
      input: { questions: [{ question: 'A?', header: 'h', options: [{ label: 'X' }], multiSelect: false }] },
      response: { behavior: 'deny', message: composeReply({ kind: 'permission_denied' }) },
    },
    {
      what: 'a codex question gets an error that says it is not supported',
      agent: 'codex' as const,
      name: 'item/tool/requestUserInput',
      input: question,
      response: {
        $error: { code: -32602, message: declined({ kind: 'unsupported_request', name: 'item/tool/requestUserInput' }) },
      },
    },
    {
      what: 'a codex question in a shape Vibench does not read gets the reason the adapter gave',
      agent: 'codex' as const,
      name: 'item/tool/requestUserInput',
      input: { questions: [{ id: 'q' }] },
      response: { $error: { code: -32602, message: declined({ kind: 'question_format' }) } },
    },
    {
      what: 'a codex approval is cancelled',
      agent: 'codex' as const,
      name: 'item/commandExecution/requestApproval',
      input: { command: 'ls' },
      response: { decision: 'cancel' },
    },
  ];
  it.each(cases)('$what', async ({ agent, name, input, response }) => {
    const s = await startTestServer({}, undefined, { agentSessions: { tickMs: 0 } });
    const dispatcher = await connect(s);
    const id = await openNew(s, dispatcher, agent);
    dispatcher.emit('event.session.started', { sessionId: id });
    dispatcher.deliver({
      kind: 'event',
      name: 'session.request',
      sessionId: id,
      seq: 2,
      ts: s.clock.now().toISOString(),
      payload: { requestId: 'req-1', name, input },
    });
    const answer = await dispatcher.waitForCommand('session.answer');
    expect(answer.payload).toEqual({ sessionId: id, requestId: 'req-1', response });
  });
});

describe('quota', () => {
  it('a new session’s rate limit is recorded without a session of the old table, and the device is pushed once', async () => {
    const s = await startTestServer({}, undefined, { agentSessions: { tickMs: 0 } });
    const dispatcher = await connect(s);
    s.runtime.db
      .update(deviceAgents)
      .set({ account: { label: 'first@example.test' } })
      .where(eq(deviceAgents.deviceId, deviceId))
      .run();
    const newId = await startedNew(s, dispatcher);
    let pushes = 0;
    const off = s.runtime.bus.subscribe((event) => {
      if (event.type === 'device.updated') pushes++;
    });
    const event = dispatcher.emitMessage(newId, quota.claude);
    expect(event.seq).toBe(2);
    await dispatcher.waitForAck(newId, 2);
    off();
    expect(pushes).toBe(1);
    const rows = s.runtime.db.select().from(agentQuota).all();
    expect(rows.map((row) => row.window).sort()).toEqual(['five_hour', 'seven_day']);
    expect(rows.every((row) => row.sessionId === null && row.seq === 2)).toBe(true);
    const claude = (await s.api.get<{ device: Device }>(`/api/devices/${deviceId}`)).body.device.agents.find(
      (a) => a.agent === 'claude',
    );
    expect(claude?.quota?.windows[0]).toMatchObject({ window: 'five_hour', usedPercent: 23 });

    dispatcher.emitMessage(newId, quota.claude, 3);
    await dispatcher.waitForAck(newId, 3);
  });

  // Review R21: the quota was recorded, then the handling of the same frame threw and its transaction rolled
  // back. Nothing changed: no push. The next frame starts clean. The device's frame is held back on its way
  // and handed to the server's entry by hand.
  it('a frame whose handling rolls back after the quota was recorded pushes nothing', async () => {
    const s = await startTestServer({}, undefined, { agentSessions: { tickMs: 0 } });
    const dispatcher = await connect(s);
    const newId = await startedNew(s, dispatcher);
    let held: SessionsUpMessage | undefined;
    dispatcher.machine!.device.dropUp = (frame) => {
      if (frame.kind !== 'sessions.replica' || !frame.last || frame.reports.length === 0) return false;
      held = frame;
      return true;
    };
    dispatcher.emitMessage(newId, quota.claude, 2);
    const frame = await waitFor(() => held, 'the frame with the quota');
    let pushes = 0;
    const off = s.runtime.bus.subscribe((event) => {
      if (event.type === 'device.updated') pushes++;
    });
    onTestFinished(off);
    const changed = (s.runtime.agentSessions as unknown as { quotaDevices: Set<string> }).quotaDevices;
    vi.spyOn(changed, 'add').mockImplementationOnce(function (this: Set<string>, value: string) {
      Set.prototype.add.call(this, value);
      throw new Error('the handling failed after the quota');
    });
    expect(() => s.runtime.agentSessions.onFrame(deviceId, frame)).toThrow('the handling failed after the quota');
    expect(s.runtime.db.select().from(agentQuota).all()).toEqual([]);
    expect(pushes).toBe(0);
    // The same rows with no quota: taken, nothing pushed.
    s.runtime.agentSessions.onFrame(deviceId, { ...frame, reports: [] } as SessionsUpMessage);
    expect(s.runtime.agentSessions.sessions.items(newId).items.length).toBeGreaterThan(0);
    expect(pushes).toBe(0);
  });
});

// Review R13: the gateway checks a command against the protocol before it writes it, and throws when it does
// not fit (session.send's text must not be empty). Never written, and it never will be: the input fails for
// good, as on a refusal of the device's; no promise is left rejected.
describe('a command that does not fit the protocol', () => {
  it('an empty input: failed with invalid_command, nothing sent, no rejection left', async () => {
    const rejections = watchRejections();
    const s = await startTestServer({}, undefined, { agentSessions: { tickMs: 0 } });
    const dispatcher = await connect(s);
    const id = await startedNew(s, dispatcher);
    const taken = take(s);
    const input = s.runtime.db.transaction((tx) => s.runtime.agentSessions.sessions.send(tx, id, ''));
    await waitFor(() => s.runtime.agentSessions.sessions.input(id, input)?.delivery === 'failed', 'the input failed');
    await waitFor(() => taken.some((event) => event.kind === 'input_failed'), 'input_failed');
    expect(taken.filter((event) => event.kind === 'input_failed')).toMatchObject([
      { input, error: { code: 'invalid_command' } },
    ]);
    expect(dispatcher.commandsNamed('session.send')).toEqual([]);
    // The next input goes as usual.
    s.runtime.db.transaction((tx) => s.runtime.agentSessions.sessions.send(tx, id, 'hello'));
    expect((await dispatcher.waitForCommand('session.send')).payload).toMatchObject({ text: 'hello' });
    expect(rejections).toEqual([]);
  });

  // The git query is the device's own since step 11; what the server writes is the proxy's sessions.* commands.
  it('a sessions command throws before it is written: an outcome all the same, no rejection left', async () => {
    const rejections = watchRejections();
    const s = await startTestServer({}, undefined, { agentSessions: { tickMs: 0 } });
    const dispatcher = await connect(s);
    const id = await startedNew(s, dispatcher);
    const taken = take(s);
    const send = s.runtime.gateway.sendCommand.bind(s.runtime.gateway);
    const asked: string[] = [];
    vi.spyOn(s.runtime.gateway, 'sendCommand').mockImplementation(((deviceId: string, name: string, payload: never) => {
      if (name !== 'sessions.send' || asked.length > 0) return send(deviceId, name as never, payload);
      asked.push(name);
      throw new Error('checked before it was written');
    }) as typeof s.runtime.gateway.sendCommand);
    const input = s.runtime.db.transaction((tx) => s.runtime.agentSessions.sessions.send(tx, id, 'first'));
    await waitFor(() => taken.some((event) => event.kind === 'input_failed'), 'input_failed');
    expect(taken.filter((event) => event.kind === 'input_failed')).toMatchObject([
      { input, error: { code: 'internal_error' } },
    ]);
    expect(dispatcher.commandsNamed('sessions.send')).toEqual([]);
    expect(s.runtime.agentSessions.sessions.get(id)?.status).toBe('running');
    s.runtime.db.transaction((tx) => s.runtime.agentSessions.sessions.send(tx, id, 'hello'));
    expect((await dispatcher.waitForCommand('session.send')).payload).toMatchObject({ text: 'hello' });
    expect(rejections).toEqual([]);
  });
});

describe('the device page', () => {
  let nextPid = 60_000;
  const group = (sessionId: string): MonitoredProcess => ({
    pid: ++nextPid,
    startedAt: '2026-12-01T09:00:00.000Z',
    agent: 'claude',
    held: true,
    leaderAlive: true,
    members: 2,
    rssBytes: 200_000_000,
    cpuPercent: 1,
    command: 'claude',
    sessionId,
  });
  const state = (processes: MonitoredProcess[]): MonitorStateMessage => ({
    kind: 'monitor.state',
    at: new Date().toISOString(),
    dispatcher: { pid: 4242, startedAt: '2026-12-01T08:00:00.000Z', rssBytes: 90_000_000 },
    machine: {
      cpuCount: 10,
      load1: 1,
      load5: 1,
      load15: 1,
      memTotalBytes: 32e9,
      memUsedBytes: 16e9,
      memPressure: 'normal',
      diskTotalBytes: 1e12,
      diskFreeBytes: 5e11,
    },
    processes,
  });
  async function sample(
    s: TestServer,
    dispatcher: FakeDispatcher,
    processes: MonitoredProcess[],
  ): Promise<DeviceMonitor> {
    const before = s.runtime.monitor.received(deviceId);
    dispatcher.send(state(processes));
    await waitFor(() => s.runtime.monitor.received(deviceId) > before || undefined, 'monitor.state');
    return (await s.api.get<{ monitor: DeviceMonitor }>(`/api/devices/${deviceId}/monitor`)).body.monitor;
  }
  const device = async (s: TestServer) => (await s.api.get<{ device: Device }>(`/api/devices/${deviceId}`)).body.device;

  it('a live new session’s process is neither listed nor left over, and cannot be ended from here; it counts as running', async () => {
    const s = await startTestServer({}, undefined, { agentSessions: { tickMs: 0 } });
    const { dispatcher, sessionId: oldId } = await startSession(s, {}, await connect(s));
    const newId = await startedNew(s, dispatcher);
    const ours = group(newId);
    const monitor = await sample(s, dispatcher, [group(oldId), ours]);
    expect(monitor.processes.map((row) => row.session?.id)).toEqual([oldId]);
    expect(monitor.unattributed).toEqual([]);
    // The charts' sample counts the same way.
    const charted = s.runtime.db.select().from(deviceSamples).where(eq(deviceSamples.deviceId, deviceId)).get();
    expect(charted).toMatchObject({ unattributed: 0, agentRssBytes: 200_000_000 });
    expect((await device(s)).runningSessions).toBe(2);
    expect((await device(s)).processes).toMatchObject({ count: 1, unattributed: 0 });
    const ended = await s.api.post(`/api/devices/${deviceId}/processes/${ours.pid}/end`, { startedAt: ours.startedAt });
    expect(ended.status).toBe(409);
    expect(dispatcher.commandsNamed('session.stop')).toEqual([]);

    dispatcher.emit('event.session.ended.stopped', { sessionId: newId });
    await dispatcher.waitForAck(newId, 2);
    const after = await sample(s, dispatcher, [ours]);
    expect(after.unattributed).toMatchObject([{ pid: ours.pid, reason: 'session_not_alive' }]);
    expect((await device(s)).runningSessions).toBe(1);
  });
});

describe('the emergency stop (session:stop)', () => {
  async function setup(stopWaitMs?: number) {
    const dir = mkdtempSync(join(tmpdir(), 'agent-stop-'));
    removeAfter(dir);
    const db = join(dir, 'db.sqlite');
    const s = await startTestServer({ dbPath: db, relayStateDir: join(dir, 'relay') }, undefined, {
      agentSessions: { tickMs: 0, ...(stopWaitMs ? { stopWaitMs } : {}) },
    });
    const dispatcher = await connect(s);
    const newId = await startedNew(s, dispatcher);
    const run = (id = newId) => exec(process.execPath, [resolve('src/cli/session-stop.ts'), id, '--db', db]);
    return { s, dispatcher, newId, run };
  }

  it('stops a new session and returns only once it ended', async () => {
    const { s, dispatcher, newId, run } = await setup();
    const taken = take(s);
    dispatcher.on('session.stop', () => ({ kind: 'result', name: 'session.stop', ok: true, payload: {} }));
    const stopping = run();
    // The result first, the end after it: the stop waits for the end.
    await dispatcher.waitForCommand('session.stop');
    dispatcher.emit('event.session.ended.stopped', { sessionId: newId });
    expect((await stopping).stdout).toContain(newId);
    expect(s.runtime.agentSessions.sessions.get(newId)).toMatchObject({ status: 'ended', endReason: 'stopped' });
    // The CLI waits for the replica. The device sends the ended event in a separate frame.
    await expect.poll(() => taken.map((event) => event.kind)).toContain('ended');
  });

  // Review R15: with the real times the server gives up first, and the client hears it say so; not the
  // management service gone away (management_unavailable). Fake timers: the deadline is the server's 120 s.
  it('no end with the real times: the client hears session_not_stopped, and nothing before the deadline', async () => {
    const { s, dispatcher, newId } = await setup();
    dispatcher.on('session.stop', () => ({ kind: 'result', name: 'session.stop', ok: true, payload: {} }));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      let settled = false;
      const stopping = stopSession(newId, s.runtime.config.dbPath).finally(() => {
        settled = true;
      });
      stopping.catch(() => {});
      await until(() => dispatcher.commandsNamed('session.stop').length === 1, 'the stop command');
      vi.advanceTimersByTime(STOP_WAIT_MS - 1);
      for (let round = 0; round < 50; round++) await new Promise((done) => setImmediate(done));
      expect(settled).toBe(false);
      vi.advanceTimersByTime(1);
      await expect(stopping).rejects.toThrow('session_not_stopped');
    } finally {
      vi.useRealTimers();
    }
  });

  // Review R22: a stop whose transaction throws leaves no wait behind to reject later.
  it('the stop’s transaction throws: its error, and no wait left to reject when its time is up', async () => {
    const { s, newId } = await setup();
    const rejections = watchRejections();
    vi.spyOn(s.runtime.agentSessions.sessions, 'stop').mockImplementationOnce(() => {
      throw new Error('the stop transaction failed');
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await expect(s.runtime.agentSessions.stop(newId)).rejects.toThrow('the stop transaction failed');
      vi.advanceTimersByTime(STOP_WAIT_MS);
    } finally {
      vi.useRealTimers();
    }
    await new Promise((done) => setImmediate(done));
    await new Promise((done) => setImmediate(done));
    expect(rejections).toEqual([]);
  });

  it('gives up when no end comes; refuses an ended session and an offline device', async () => {
    const { s, dispatcher, newId, run } = await setup(300);
    dispatcher.on('session.stop', () => ({ kind: 'result', name: 'session.stop', ok: true, payload: {} }));
    await expect(run()).rejects.toMatchObject({ stderr: expect.stringContaining('session_not_stopped') });

    // The end comes after the stop gave up waiting: still the stop that was asked for (R12).
    dispatcher.emit('event.session.ended.stopped', { sessionId: newId });
    await dispatcher.waitForAck(newId, 2);
    expect(s.runtime.agentSessions.sessions.get(newId)).toMatchObject({ status: 'ended', endReason: 'stopped' });
    // Review R14 (spec「逻辑变动」): this entrance refuses an ended session; nothing is sent.
    const stops = dispatcher.commandsNamed('session.stop').length;
    await expect(run()).rejects.toMatchObject({ stderr: expect.stringContaining('session_ended') });
    expect(dispatcher.commandsNamed('session.stop')).toHaveLength(stops);

    // One that ended by itself is refused too, and left as it is: not marked as asked to stop.
    const lost = await startedNew(s, dispatcher);
    dispatcher.emit('event.session.ended.lost', { sessionId: lost });
    await dispatcher.waitForAck(lost, 2);
    await expect(run(lost)).rejects.toMatchObject({ stderr: expect.stringContaining('session_ended') });
    expect(s.runtime.agentSessions.sessions.get(lost)).toMatchObject({ status: 'ended', stopRequested: false });

    await expect(run('as_01M8RKMKWPMCWJ6MPZHRJREPAN')).rejects.toMatchObject({ stderr: expect.stringContaining('not_found') });
    const other = await startedNew(s, dispatcher);
    await dispatcher.close();
    await expect(run(other)).rejects.toMatchObject({ stderr: expect.stringContaining('dispatcher_offline') });
  });
});

describe('the files of the package', () => {
  const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
  const bytesOf = (size: number) => Uint8Array.from({ length: size }, (_, at) => (at * 7 + 3) & 0xff);

  it('deliverFiles: attachment.stat and attachment.write with the scope as it is, the bytes as base64', async () => {
    const s = await startTestServer({}, undefined, { agentSessions: { tickMs: 0 } });
    const dispatcher = await connect(s);
    const bytes = bytesOf(5000);
    const file = { id: 'cfl_1', name: 'a.bin', mime: 'application/octet-stream', size: bytes.length, sha256: sha256(bytes), read: () => bytes };

    const result = await s.runtime.agentSessions.sessions.deliverFiles(deviceId, 'crd_1', [file]);

    expect(result).toEqual({
      ok: true,
      value: [{ itemId: 'cfl_1', name: 'a.bin', mime: file.mime, size: 5000, path: `${FAKE_ATTACHMENT_ROOT}/crd_1/cfl_1/a.bin`, native: false }],
    });
    expect(dispatcher.commandsNamed('attachment.stat').map((command) => command.payload)).toEqual([
      { scope: 'crd_1', itemId: 'cfl_1', name: 'a.bin', sha256: file.sha256, size: 5000 },
    ]);
    const writes = dispatcher.commandsNamed('attachment.write');
    expect(writes).toHaveLength(1);
    expect(writes[0]?.payload).toEqual({
      scope: 'crd_1', itemId: 'cfl_1', name: 'a.bin', sha256: file.sha256, size: 5000, offset: 0,
      base64: Buffer.from(bytes).toString('base64'),
    });
    expect(new Uint8Array(dispatcher.attachments.get(`${FAKE_ATTACHMENT_ROOT}/crd_1/cfl_1/a.bin`)!.bytes)).toEqual(bytes);
    // Present now: the second delivery only asks.
    await s.runtime.agentSessions.sessions.deliverFiles(deviceId, 'crd_1', [file]);
    expect(dispatcher.commandsNamed('attachment.write')).toHaveLength(1);
  });

  it('deliverFiles: a refusal of the device comes back as its code, the file named', async () => {
    const s = await startTestServer({}, undefined, { agentSessions: { tickMs: 0 } });
    const dispatcher = await connect(s);
    dispatcher.timeOut('attachment.stat');
    const bytes = bytesOf(10);
    const file = { id: 'cfl_1', name: 'a.bin', mime: 'text/plain', size: 10, sha256: sha256(bytes), read: () => bytes };

    const result = await s.runtime.agentSessions.sessions.deliverFiles(deviceId, 'crd_1', [file]);

    expect(result).toMatchObject({ ok: false, error: { code: 'command_timeout', retryable: true, file: 'a.bin' } });
  });

  it('statFile: fs.stat without a hash, the timeout given to the gateway', async () => {
    const s = await startTestServer({}, undefined, { agentSessions: { tickMs: 0 } });
    const dispatcher = await connect(s);
    dispatcher.files.set('/work/a.txt', { bytes: new TextEncoder().encode('hello'), modifiedAt: '2026-12-08T09:00:00.000Z' });
    const send = vi.spyOn(s.runtime.gateway, 'sendCommand');

    const result = await s.runtime.agentSessions.sessions.statFile(deviceId, '/work/a.txt', { timeoutMs: 1234 });

    expect(result).toEqual({ ok: true, value: { size: 5, modifiedAt: '2026-12-08T09:00:00.000Z' } });
    expect(dispatcher.commandsNamed('fs.stat').map((command) => command.payload)).toEqual([{ path: '/work/a.txt' }]);
    expect(send).toHaveBeenCalledWith(deviceId, 'fs.stat', { path: '/work/a.txt' }, 1234);
    const missing = await s.runtime.agentSessions.sessions.statFile(deviceId, '/work/none');
    expect(missing).toMatchObject({ ok: false, error: { code: 'path_not_found', retryable: false } });
  });

  it('readFile: fs.stat, fs.readBytes with the bytes back from base64, fs.stat with the hash', async () => {
    const s = await startTestServer({}, undefined, { agentSessions: { tickMs: 0 } });
    const dispatcher = await connect(s);
    const bytes = bytesOf(4 * 1024 * 1024 + 11);
    dispatcher.files.set('/work/big.bin', { bytes, modifiedAt: '2026-12-08T09:00:00.000Z' });
    const send = vi.spyOn(s.runtime.gateway, 'sendCommand');

    const result = await s.runtime.agentSessions.sessions.readFile(deviceId, '/work/big.bin', { maxBytes: 8 * 1024 * 1024, deadlineMs: 30_000 });

    expect(result.ok && new Uint8Array(result.value.bytes)).toEqual(bytes);
    expect(result).toMatchObject({ ok: true, value: { size: bytes.length, sha256: sha256(bytes), modifiedAt: '2026-12-08T09:00:00.000Z' } });
    expect(dispatcher.commandsNamed('fs.stat').map((command) => command.payload)).toEqual([
      { path: '/work/big.bin' },
      { path: '/work/big.bin', hash: true },
    ]);
    expect(dispatcher.commandsNamed('fs.readBytes').map((command) => command.payload)).toEqual([
      { path: '/work/big.bin', offset: 0, length: 4 * 1024 * 1024 },
      { path: '/work/big.bin', offset: 4 * 1024 * 1024, length: 11 },
    ]);
    // Each command got what was left of the 30 s.
    const timeouts = send.mock.calls.filter(([, name]) => name === 'fs.stat' || name === 'fs.readBytes').map((call) => call[3]);
    expect(timeouts).toHaveLength(4);
    for (const timeout of timeouts) expect(timeout).toBeGreaterThan(0), expect(timeout).toBeLessThanOrEqual(30_000);
  });
});
