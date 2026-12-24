// agent.version and agent.update (v47) as the server sees them: one update of an Agent at a time, the deadlines, and
// what a pause, a lost connection and a stop do to one that runs. How the command lines are run is in
// agent-update.test.ts.
import { afterAll, afterEach, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DISPATCHER_WS_PATH, type AgentId, type AgentUpdateReport, type AgentVersionReport } from '@vibench/protocol';
import { AgyDriver } from '../src/agents/agy/driver.ts';
import { ClaudeGuard } from '../src/agents/claude/guard.ts';
import type { AgentDriver } from '../src/agents/interface.ts';
import type { Config } from '../src/config.ts';
import { Dispatcher, type Timing } from '../src/dispatcher.ts';
import { CommandError } from '../src/errors.ts';
import { createLogger } from '../src/log.ts';
import { processRecorder } from '../src/orphans.ts';
import { DEFAULT_DEADLINES, defaultPrivacy, type AgentDeadlines } from '../src/privacy.ts';
import { FakeCli, publisher } from './support/agent-cli.ts';
import { FakeDriver } from './support/fake-driver.ts';
import { FakeServer } from './support/fake-server.ts';

const TIMING: Timing = {
  pingIntervalMs: 30,
  welcomeTimeoutMs: 300,
  livenessTimeoutMs: 5000,
  reconnectBaseMs: 20,
  reconnectMaxMs: 80,
  shutdownAckMs: 0,
  orphanGraceMs: 150,
};
const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-update-cmd-')));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const log = createLogger('error');
let runs = 0;
let cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

/** An Agent whose checks and updates end when the test says so, or when they are aborted. */
class HeldDriver extends FakeDriver implements AgentDriver {
  readonly agent: 'claude';
  readonly updates: PromiseWithResolvers<AgentUpdateReport>[] = [];
  readonly checks: PromiseWithResolvers<AgentVersionReport>[] = [];
  constructor(agent: AgentId) {
    super();
    // FakeDriver is claude's by type; what it answers here is this Agent's.
    this.agent = agent as 'claude';
  }
  override version(signal: AbortSignal) {
    return this.hold(this.checks, signal);
  }
  override update(signal: AbortSignal) {
    return this.hold(this.updates, signal);
  }
  private hold<T>(list: PromiseWithResolvers<T>[], signal: AbortSignal): Promise<T> {
    const held = Promise.withResolvers<T>();
    list.push(held);
    signal.addEventListener('abort', () =>
      held.reject(new CommandError('agent_timeout', 'ended before it finished', 'Downloading 40%')),
    );
    return held.promise;
  }
}

function start(
  options: { drivers?: (dir: string) => AgentDriver[]; deadlines?: Partial<AgentDeadlines>; dir?: string } = {},
) {
  const dir = options.dir ?? join(tmp, String(++runs));
  mkdirSync(dir, { recursive: true });
  const server = FakeServer.start();
  const claude = new HeldDriver('claude');
  const codex = new HeldDriver('codex');
  const guard = new ClaudeGuard(dir);
  const stateDir = join(dir, 'state');
  const config: Config = {
    serverUrl: `ws://127.0.0.1:${server.port}${DISPATCHER_WS_PATH}`,
    token: server.token,
    dispatcherId: 'dsp_test',
    dispatcherName: 'Test Mac',
    home: dir,
    vibenchHome: join(dir, 'vibench-home'),
    claudePath: join(dir, 'no-such-claude'),
    claudeProxy: 'none',
    worktreeRoot: join(dir, 'worktrees'),
    attachmentRoot: join(dir, 'attachments'),
    stateDir,
  };
  const dispatcher = new Dispatcher(config, {
    driver: claude,
    additionalDrivers: [codex, ...(options.drivers?.(dir) ?? [])],
    guard,
    log,
    timing: TIMING,
    privacy: { ...defaultPrivacy(dir, {}), locations: [] },
    deadlines: { ...DEFAULT_DEADLINES, ...options.deadlines },
  });
  const running = dispatcher.run();
  running.catch(() => {});
  cleanups.push(async () => {
    await dispatcher.shutdown();
    await running.catch(() => {});
    server.stop();
    expect(server.violations).toEqual([]);
  });
  const ask = (name: 'version' | 'update', agent: AgentId) =>
    server.command(`agent.${name}`, (command) => (command.payload.agent = agent));
  const connected = (count = 1) => server.waitFor(() => server.hellos.length >= count && server.connected, 'the hello');
  return { dir, stateDir, server, claude, codex, guard, dispatcher, ask, connected };
}

it('answers both with what the driver found', async () => {
  const { server, claude, ask, connected } = start();
  await connected();
  const version = ask('version', 'claude');
  await server.waitFor(() => claude.checks.length, 'the check');
  claude.checks[0]!.resolve({ agent: 'claude', current: '2.1.347', latest: '2.1.354' });
  expect(await version).toMatchObject({ ok: true, payload: { current: '2.1.347', latest: '2.1.354' } });
  const update = ask('update', 'claude');
  await server.waitFor(() => claude.updates.length, 'the update');
  claude.updates[0]!.resolve({ agent: 'claude', before: '2.1.347', after: '2.1.354', output: 'Done' });
  expect(await update).toMatchObject({ ok: true, payload: { before: '2.1.347', after: '2.1.354', output: 'Done' } });
});

it('runs one update of an Agent at a time; another Agent’s goes on beside it, and the next one after it', async () => {
  const { server, claude, codex, ask, connected } = start();
  await connected();
  const first = ask('update', 'claude');
  await server.waitFor(() => claude.updates.length, 'the update');
  expect(await ask('update', 'claude')).toMatchObject({ ok: false, error: { code: 'agent_update_running' } });
  const other = ask('update', 'codex');
  await server.waitFor(() => codex.updates.length, 'the other update');
  claude.updates[0]!.reject(new CommandError('agent_update_failed', 'claude update failed (exit 1)', 'no space'));
  expect(await first).toMatchObject({ ok: false, error: { code: 'agent_update_failed', detail: 'no space' } });
  const next = ask('update', 'claude');
  await server.waitFor(() => claude.updates.length === 2, 'the next update');
  claude.updates[1]!.resolve({ agent: 'claude', before: '2.1.347', after: '2.1.354', output: '' });
  codex.updates[0]!.resolve({ agent: 'codex', before: '0.178.0', after: '0.179.0', output: '' });
  expect(await next).toMatchObject({ ok: true, payload: { agent: 'claude' } });
  expect(await other).toMatchObject({ ok: true, payload: { agent: 'codex' } });
});

it('ends each at its deadline, an update with what it had printed', async () => {
  const { ask, connected } = start({ deadlines: { versionMs: 100, updateMs: 100 } });
  await connected();
  expect(await ask('version', 'claude')).toMatchObject({ ok: false, error: { code: 'agent_timeout' } });
  expect(await ask('update', 'claude')).toMatchObject({
    ok: false,
    error: { code: 'agent_timeout', message: expect.stringContaining('0.1 s'), detail: 'Downloading 40%' },
  });
});

it('asks nothing of Claude while it is paused; the other Agents go on', async () => {
  const { dir, server, claude, codex, ask, connected } = start();
  await connected();
  writeFileSync(join(dir, '.halt.claude'), 'quota');
  for (const name of ['version', 'update'] as const)
    expect(await ask(name, 'claude')).toMatchObject({ ok: false, error: { code: 'claude_halted' } });
  expect([...claude.checks, ...claude.updates]).toEqual([]);
  const other = ask('update', 'codex');
  await server.waitFor(() => codex.updates.length, 'the update of codex');
  codex.updates[0]!.resolve({ agent: 'codex', before: '0.178.0', after: '0.179.0', output: '' });
  expect(await other).toMatchObject({ ok: true });
});

it('lets an update run on when the connection is lost, and says so to whoever asks again; a check ends', async () => {
  const { server, claude, ask, connected } = start();
  await connected();
  // Neither is ever answered: the wait for it ends long after this test.
  void ask('update', 'claude').catch(() => {});
  void ask('version', 'claude').catch(() => {});
  await server.waitFor(() => claude.updates.length && claude.checks.length, 'both');
  const ended: string[] = [];
  claude.updates[0]!.promise.catch(() => ended.push('update'));
  claude.checks[0]!.promise.catch(() => ended.push('check'));
  server.disconnect();
  await connected(2);
  expect(ended).toEqual(['check']);
  expect(await ask('update', 'claude')).toMatchObject({ ok: false, error: { code: 'agent_update_running' } });
});

it('ends an update when it stops: its process goes, the answer says why, and no other one starts', async () => {
  const cli = (dir: string) => {
    const agent = new FakeCli(dir, 'agy', '1.0.0', `sleep 600 & echo 'Downloading 40%'; touch "$dir/running"; wait`);
    const published = publisher('{"version":"1.2.0"}');
    cleanups.push(published.stop);
    const record = processRecorder(join(dir, 'state'), log);
    return [new AgyDriver(() => agent.path, log, { home: join(dir, 'agy'), record, releases: published.url })];
  };
  const { dir, stateDir, server, dispatcher, ask, connected } = start({ drivers: cli });
  await connected();
  const update = ask('update', 'agy');
  await server.waitFor(() => readdirSync(dir).includes('running'), 'the update to run');
  const pid = readFileSync(join(dir, 'calls'), 'utf8').trimEnd().split('\n').at(-1)!.split('\t')[1]!;
  // By its record the next process of the dispatcher ends it, when this one is killed instead of stopped.
  const recorded = JSON.parse(readFileSync(join(stateDir, 'agent-processes', `${pid}.json`), 'utf8'));
  expect(recorded).toMatchObject({ pid: Number(pid), agent: 'agy' });
  expect(recorded.sessionId).toBeUndefined();
  const stopping = dispatcher.shutdown();
  expect(await ask('update', 'agy')).toMatchObject({ ok: false, error: { code: 'shutting_down' } });
  expect(await update).toMatchObject({ ok: false, error: { code: 'shutting_down', detail: 'Downloading 40%' } });
  await stopping;
  expect(Bun.spawnSync(['/bin/kill', '-0', '--', `-${pid}`], { stderr: 'ignore' }).exitCode).not.toBe(0);
});
