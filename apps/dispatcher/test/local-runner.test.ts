// The local runner (kb/plans/2026-12-07-runtime-layering/sessions-on-device.md question 5, D8, step 7).
//
// Parity: each recording of packages/sessions/test/fixtures played two ways to the package, on the device store.
// "gateway": the package's own rig, FakeRunner and FakeDevice (a Dispatcher across the network). "local": the
// LocalRunner calling this process's SessionManager, a ReplayDriver's session emitting the recorded events. What
// the owner takes, the items, the inputs' states and the commands that went out must be the same; the ts of the
// events too, with the EventLog given FakeDevice's clock. The steps are played as packages/sessions/test/support/
// play.ts plays them; after the last one the session is stopped.
import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentId, JsonObject } from '@vibench/protocol';
import {
  createSessions,
  type LocalCommandPayload,
  type SessionRunner,
  type Sessions,
  type SessionsEvent,
  type SessionsHost,
} from '@vibench/sessions';
import { FakeRunner } from '@vibench/sessions/testing';
import { ClaudeGuard } from '../src/agents/claude/guard.ts';
import { DriverRegistry } from '../src/agents/registry.ts';
import { createLogger } from '../src/log.ts';
import { LocalRunner } from '../src/local-runner.ts';
import { DEFAULT_DEADLINES, defaultPrivacy } from '../src/privacy.ts';
import { openDeviceStore } from '../src/session-store.ts';
import { driverEventOf, ReplayDriver } from './support/replay-driver.ts';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-local-runner-')));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const FIXTURES_DIR = join(import.meta.dirname, '..', '..', '..', 'packages', 'sessions', 'test', 'fixtures');
const DEVICE = 'mac';
const OWNER = 'u';

const FIXTURES = [
  'claude-idle',
  'claude-mid-turn',
  'claude-two-at-once',
  'claude-error',
  'claude-interrupt-tool',
  'claude-interrupt-early',
  'claude-background',
  'claude-replies',
  'codex-turns',
  'codex-interrupt',
  'codex-no-phase',
] as const;
type FixtureName = (typeof FIXTURES)[number];

type Step =
  | { send: string; text: string; inputId: string | null }
  | { receipt: string }
  | { interrupt: true }
  | { interruptReceipt: true }
  | { event: { name: string; ts: string; payload: Record<string, unknown> } };

const loadFixture = (name: FixtureName) =>
  JSON.parse(readFileSync(join(FIXTURES_DIR, `${name}.json`), 'utf8')) as { agent: AgentId; steps: Step[] };

let places = 0;
function place(): string {
  const dir = join(root, String(++places));
  mkdirSync(join(dir, 'work'), { recursive: true });
  return dir;
}

/** FakeDevice's clock: from its epoch, a millisecond for each event. */
function deviceClock(): () => Date {
  let at = Date.parse('2026-12-01T00:00:00.000Z');
  return () => new Date((at += 1));
}

interface Hosted {
  sessions: Sessions;
  taken: SessionsEvent[];
  close(): void;
  settle(): Promise<void>;
  tick(ms: number): Promise<void>;
  db: SessionsHost['db'];
}

function host(dir: string, runner: SessionRunner): Hosted {
  const store = openDeviceStore(join(dir, 'sessions.sqlite'), { log: createLogger('error') });
  if (store.state !== 'ready') throw new Error(store.reason);
  let at = Date.parse('2026-12-01T10:00:00.000Z');
  let ids = 0;
  let uuids = 0;
  const sessions = createSessions({
    db: store.db,
    now: () => new Date(at),
    newId: () => `as_${++ids}`,
    newUuid: () => `00000000-0000-4000-8000-${String(++uuids).padStart(12, '0')}`,
    secret: 'test-secret',
    runner,
    serverUrl: () => 'http://127.0.0.1:4620',
    claudeBlocked: () => false,
    random: () => 0.5,
    autoResume: () => true,
    idleTimeoutMs: () => 0,
    offlineGraceMs: 30_000,
    recordQuota: () => {},
    declineRequest: (): JsonObject => ({ behavior: 'deny', message: 'not here' }),
    codexDeclined: () => 'declined',
  });
  const taken: SessionsEvent[] = [];
  sessions.onEvent(OWNER, (event) => {
    store.db.transaction((tx) => {
      if (sessions.consume(tx, event.id)) taken.push(event);
    });
  });
  const settle = async () => {
    for (let i = 0; i < 30; i++) await new Promise<void>((resolve) => setImmediate(resolve));
  };
  return {
    sessions,
    taken,
    db: store.db,
    settle,
    async tick(ms) {
      at += ms;
      sessions.tick();
      await settle();
    },
    close() {
      sessions.close();
      store.close();
    },
  };
}

interface Port {
  receipt(text: string): void;
  interruptReceipt(): void;
  emit(sessionId: string, name: string, payload: Record<string, unknown>): void;
  ended(sessionId: string): Promise<void>;
  order(sessionId: string): string[];
  inputId(sessionId: string, text: string): string;
}

function gateway(dir: string): { h: Hosted; port: Port } {
  const runner = new FakeRunner();
  const h = host(dir, runner);
  const device = runner.device(DEVICE);
  device.connect(h.sessions);
  runner.hold('send');
  runner.hold('interrupt');
  return {
    h,
    port: {
      receipt(text) {
        runner
          .pending('send')
          .find((command) => (command.payload as LocalCommandPayload<'session.send'>).text === text)
          ?.resolve();
      },
      interruptReceipt: () => runner.pending('interrupt')[0]?.resolve(),
      emit: (sessionId, name, payload) => void device.emit(sessionId, { name: name as never, payload }),
      async ended(sessionId) {
        device.emit(sessionId, { name: 'session.ended', payload: { reason: 'stopped', exitCode: 0 } });
      },
      order: (sessionId) => runner.order(sessionId),
      inputId: (sessionId, text) => runner.inputId(sessionId, text),
    },
  };
}

function local(dir: string, agent: AgentId): { h: Hosted; port: Port; runner: LocalRunner } {
  const driver = new ReplayDriver(agent);
  let h: Hosted | undefined;
  const failures: unknown[] = [];
  const runnerProxy: SessionRunner = new Proxy({} as SessionRunner, {
    get: (_, key) => Reflect.get(runner, key, runner),
  });
  h = host(dir, runnerProxy);
  const runner = new LocalRunner({
    deviceId: DEVICE,
    db: h.db,
    drivers: new DriverRegistry([driver]),
    guard: new ClaudeGuard(join(dir, 'home')),
    log: createLogger('error'),
    privacy: defaultPrivacy(join(dir, 'home'), {}),
    deadlines: DEFAULT_DEADLINES,
    place: { vibenchHome: join(dir, 'vibench'), serverHost: '127.0.0.1' },
    attachmentRoot: join(dir, 'attachments'),
    claim: () => {},
    stopping: () => false,
    claudeAuthReapFailed: () => false,
    onFailure: (error) => failures.push(error),
    now: deviceClock(),
  });
  runner.attach(h.sessions);
  runner.recoverRuns();
  return {
    h,
    runner,
    port: {
      receipt: (text) => driver.gate.release(`send:${text}`),
      interruptReceipt: () => driver.gate.release('interrupt'),
      emit: (_sessionId, name, payload) => driver.sessions[0]!.emit(driverEventOf(name, payload)),
      async ended() {
        // The package has stopped it: the same stop() resolves once the process has exited (FakeAgentSession);
        // the manager reports session.ended itself.
        expect(driver.sessions[0]!.stopped).toBe(true);
        await driver.sessions[0]!.stop();
        expect(failures).toEqual([]);
      },
      order: () => driver.order,
      inputId(_sessionId, text) {
        const id = driver.inputIds.get(text);
        if (!id) throw new Error(`no input "${text}" reached the agent`);
        return id;
      },
    },
  };
}

async function play(side: 'gateway' | 'local', name: FixtureName, cwd: string) {
  const fixture = loadFixture(name);
  const dir = place();
  const { h, port } = side === 'gateway' ? gateway(dir) : local(dir, fixture.agent);
  const sessionId = h.db.transaction((tx) =>
    h.sessions.open(tx, {
      owner: OWNER,
      deviceId: DEVICE,
      cwd,
      agent: fixture.agent,
      observeGit: false,
    }),
  );
  await h.settle();
  // The package's inputId of each send by the fixture's label, and its text (sent as written).
  const inputs: Record<string, string> = {};
  const texts: Record<string, string> = {};
  const swaps = new Map<string, string>();
  const interrupts: string[] = [];
  const textOf = (label: string) => texts[label]!;
  for (const step of fixture.steps) {
    if ('send' in step) {
      inputs[step.send] = h.db.transaction((tx) => h.sessions.send(tx, sessionId, step.text));
      texts[step.send] = step.text;
      await h.settle();
      if (step.inputId) swaps.set(step.inputId, port.inputId(sessionId, textOf(step.send)));
    } else if ('receipt' in step) port.receipt(textOf(step.receipt));
    else if ('interrupt' in step) interrupts.push(h.db.transaction((tx) => h.sessions.interrupt(tx, sessionId)));
    else if ('interruptReceipt' in step) port.interruptReceipt();
    else {
      let payload = JSON.stringify(step.event.payload);
      for (const [recorded, mine] of swaps) payload = payload.replaceAll(recorded, mine);
      port.emit(sessionId, step.event.name, JSON.parse(payload) as Record<string, unknown>);
    }
    await h.settle();
  }
  await h.tick(5_000);
  await h.tick(5_000);
  h.db.transaction((tx) => h.sessions.stop(tx, sessionId));
  await h.settle();
  await port.ended(sessionId);
  await h.settle();
  await h.tick(1_000);
  const outcome = {
    taken: h.taken,
    items: h.sessions.items(sessionId, { limit: 10_000, detail: true }).items,
    commands: port.order(sessionId),
    state: h.sessions.get(sessionId),
    inputs: Object.fromEntries(Object.entries(inputs).map(([label, id]) => [label, h.sessions.input(sessionId, id)])),
    interrupts,
  };
  h.close();
  return outcome;
}

describe('the local runner against the gateway’s (the 11 recordings)', () => {
  for (const name of FIXTURES)
    it(name, async () => {
      const cwd = join(place(), 'work');
      const gatewaySide = await play('gateway', name, cwd);
      const localSide = await play('local', name, cwd);
      expect(localSide.commands).toEqual(gatewaySide.commands);
      expect(localSide.inputs).toEqual(gatewaySide.inputs);
      expect(localSide.interrupts).toEqual(gatewaySide.interrupts);
      expect(localSide.items).toEqual(gatewaySide.items);
      expect(localSide.taken).toEqual(gatewaySide.taken);
      expect(localSide.state).toEqual(gatewaySide.state);
    });
});

describe('what the local runner refuses', () => {
  const KEY = 'fake-claude-api-key-for-tests';
  const startPayload = (dir: string): LocalCommandPayload<'session.start'> => ({
    sessionId: 'as_1',
    permissions: 'full',
    cwd: dir,
    prompt: 'hi',
    planMode: false,
    agent: 'claude',
    claudeAuth: { mode: 'api_key', apiKey: KEY },
  });

  function bare(reapFailed: boolean, driver = new ReplayDriver('claude')) {
    const dir = place();
    const logs: string[] = [];
    const store = openDeviceStore(join(dir, 'sessions.sqlite'), { log: createLogger('error') });
    if (store.state !== 'ready') throw new Error(store.reason);
    const runner = new LocalRunner({
      deviceId: DEVICE,
      db: store.db,
      drivers: new DriverRegistry([driver]),
      guard: new ClaudeGuard(join(dir, 'home')),
      log: createLogger('debug', (line) => void logs.push(line)),
      privacy: defaultPrivacy(join(dir, 'home'), {}),
      deadlines: DEFAULT_DEADLINES,
      place: { vibenchHome: join(dir, 'vibench'), serverHost: '127.0.0.1' },
      attachmentRoot: join(dir, 'attachments'),
      claim: () => {},
      stopping: () => false,
      claudeAuthReapFailed: () => reapFailed,
      onFailure: () => {},
    });
    return { dir, logs, driver, runner, close: () => store.close() };
  }

  it('a start with an API key while the last run’s Claude credentials could not be removed: capability_unavailable', async () => {
    const r = bare(true);
    const result = await r.runner.start(DEVICE, startPayload(join(r.dir, 'work')));
    expect(result).toMatchObject({ ok: false, error: { code: 'capability_unavailable' } });
    expect(r.driver.sessions).toHaveLength(0);
    expect(JSON.stringify(result) + r.logs.join('\n')).not.toContain(KEY);
    r.close();
  });

  // issue-on-sessions.md「逻辑变动」6A: the session's two credentials in the start's environment are hidden as the key is.
  it('a start that fails quoting its environment: neither credential in the answer or the log', async () => {
    const CLI = 'synthetic-cli-credential-for-tests';
    const MCP = 'synthetic-mcp-credential-for-tests';
    class Quoting extends ReplayDriver {
      override async create(options: Parameters<ReplayDriver['create']>[0]): Promise<never> {
        throw new Error(`the Agent did not start with ${JSON.stringify(options.env)}`);
      }
    }
    const r = bare(false, new Quoting('claude'));
    const result = await r.runner.start(DEVICE, {
      ...startPayload(join(r.dir, 'work')),
      claudeAuth: undefined,
      env: { VIBENCH_URL: 'http://127.0.0.1:4620', VIBENCH_SESSION: 'as_1', VIBENCH_SESSION_AUTH: CLI, VIBENCH_MCP_TOKEN: MCP },
    } as LocalCommandPayload<'session.start'>);
    expect(result).toMatchObject({ ok: false });
    const seen = JSON.stringify(result) + r.logs.join('\n');
    expect(seen).toContain('VIBENCH_SESSION_AUTH');
    expect(seen).not.toContain(CLI);
    expect(seen).not.toContain(MCP);
    r.close();
  });

  it('a start that does not fit the protocol: invalid_command, the key in neither the answer nor the log', async () => {
    const r = bare(false);
    const result = await r.runner.start(DEVICE, { ...startPayload(join(r.dir, 'work')), planMode: 'yes' as never });
    expect(result).toMatchObject({ ok: false, error: { code: 'invalid_command' } });
    expect(r.driver.sessions).toHaveLength(0);
    expect(JSON.stringify(result) + r.logs.join('\n')).not.toContain(KEY);
    r.close();
  });
});
