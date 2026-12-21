import { Probes } from './permissions/children.ts';
import { StorageMeter } from './commands/storage.ts';
import { authorizeAccess, configureAccess, revokeAccess, syncAccess } from './commands/access.ts';
import { dispatcherIdentity, ensureSshKey } from './identity.ts';
import { deviceCheck } from './commands/checks.ts';
// Ties the connection, the device's sessions and the command handlers together.
import { ClaudeGuard } from './agents/claude/guard.ts';
import {
  CLAUDE_AUTH_UNAVAILABLE,
  claudeKeyRedactor,
  reapClaudeAuthFiles,
  withoutClaudeAuth,
} from './agents/claude/auth.ts';
import { spawnClaude } from './agents/claude/process.ts';
import { claudeEnvironment } from './agents/claude/proxy.ts';
import { agentEnvironment } from './agents/environment.ts';
import { accessSync, constants as fsConstants, mkdirSync, statSync } from 'node:fs';

import { dirname, join } from 'node:path';
import { DeviceSessions } from './device-sessions.ts';
import { DEVICE_STORE_FILE, openDeviceStore } from './session-store.ts';
import {
  COMMAND_NAMES,
  PROTOCOL_VERSION,
  type AgentId,
  type Command,
  type FailureResult,
  type Hello,
  type ProtocolError,
  type Result,
  type SessionsDownMessage,
} from '@vibench/protocol';
import { DriverRegistry } from './agents/registry.ts';
import { VERSION } from './version.ts';
import type { AgentDriver } from './agents/interface.ts';
import { attachmentStat, attachmentWrite } from './commands/attachments.ts';
import { fsCreate, fsRead, fsReadBytes, fsStat } from './commands/fs.ts';
import { repoValidate, repoChanges, repoCommits, repoStatus } from './commands/repo.ts';
import { worktreeCreate, worktreeFastForward, worktreeRemove, worktreeStatus } from './commands/worktree.ts';
import { resolveClaudePath, type Config } from './config.ts';
import { selfUpdate } from './self-update.ts';
import { Connection, DEFAULT_TIMING, type Timing } from './connection.ts';
import { CommandError } from './errors.ts';
import type { Logger } from './log.ts';
import { claimAgentProcess, processRecorder, reapOrphans, reapHerdrOrphans, type RecordProcess } from './orphans.ts';
import { ProcessMonitor, type ProcessMonitorOptions } from './monitor.ts';
import { processEnd } from './commands/process.ts';
import { credentialsRedactor } from './local-runner.ts';
import { mcpHost } from './agents/mcp.ts';
import { McpRelay } from './agents/mcp-relay.ts';
import {
  agentEntries,
  assertReachable,
  DEFAULT_DEADLINES,
  defaultPrivacy,
  withDeadline,
  type AgentDeadlines,
  type PrivacyOptions,
} from './privacy.ts';
import { HerdrBridge } from './herdr/bridge.ts';

export { FatalError, type Timing } from './connection.ts';

export { VERSION };

export interface DispatcherDeps {
  driver: AgentDriver;
  guard?: ClaudeGuard;
  herdr?: HerdrBridge;
  additionalDrivers?: AgentDriver[];
  log: Logger;
  timing?: Timing;
  /** macOS privacy: where the protected locations are and how they are probed (privacy.ts). */
  privacy?: PrivacyOptions;
  deadlines?: AgentDeadlines;
  /** Records the Agent processes this dispatcher starts itself (the claude --version of hello); main.ts gives the drivers the same. */
  record?: RecordProcess;
  /** Tests: the monitor's interval, process table and machine figures. */
  monitor?: Pick<ProcessMonitorOptions, 'timing' | 'processTable' | 'machine'>;
}

/** Throws when state_dir is not a directory this process can write. */
function usableStateDir(dir: string): void {
  mkdirSync(dir, { recursive: true });
  if (!statSync(dir).isDirectory()) throw new Error(`state_dir ${dir} is not a directory`);
  accessSync(dir, fsConstants.W_OK);
}

export class Dispatcher {
  private probes = new Probes();
  /** The device's sessions reach their MCP servers through it (KI-147, KI-148); stopped with the sessions. */
  private readonly mcpRelay: McpRelay;
  private readonly connection: Connection;
  private readonly log: Logger;
  private readonly timing: Timing;
  private stopping = false;
  private sshPublicKey?: string;
  private readonly guard: ClaudeGuard;
  private readonly herdr?: HerdrBridge;
  private claudeAuthReapFailed = false;
  private readonly drivers: DriverRegistry;
  private readonly inspections = new Map<AbortController, Promise<unknown>>();
  private readonly privacy: PrivacyOptions;
  private readonly deadlines: AgentDeadlines;
  private readonly record: RecordProcess;
  private readonly storage: StorageMeter;
  private readonly monitor: ProcessMonitor;
  /** The sessions this dispatcher runs itself (as_…, the device store): made in run(), before connecting. */
  private device?: DeviceSessions;

  constructor(
    private readonly config: Config,
    deps: DispatcherDeps,
  ) {
    this.log = deps.log;
    // A state_dir that cannot be used is a failed start (决定 31), as the event store's load made it before B10: the
    // device store, the process records and the auth files all live there.
    usableStateDir(config.stateDir);
    this.storage = new StorageMeter(config);
    this.guard = deps.guard ?? new ClaudeGuard();
    this.herdr = config.herdr ? (deps.herdr ?? new HerdrBridge(config)) : undefined;
    this.timing = deps.timing ?? DEFAULT_TIMING;
    this.privacy = deps.privacy ?? defaultPrivacy(config.home, agentEnvironment());
    this.deadlines = deps.deadlines ?? DEFAULT_DEADLINES;
    this.drivers = new DriverRegistry([deps.driver, ...(deps.additionalDrivers ?? [])]);
    this.record = deps.record ?? processRecorder(config.stateDir, deps.log);
    this.mcpRelay = new McpRelay({ log: deps.log, stateDir: config.stateDir });
    this.monitor = new ProcessMonitor({
      stateDir: config.stateDir,
      vibenchHome: config.vibenchHome,
      running: () => this.runningProcesses(),
      log: deps.log,
      ...deps.monitor,
    });
    this.connection = new Connection(
      {
        url: config.serverUrl,
        token: config.token,
        dispatcherId: config.dispatcherId,
        ownerSocket: config.ownerSocket,
      },
      {
        versionMismatch: config.autoUpdate
          ? async (reason) => {
              if (!import.meta.dirname.startsWith('/$bunfs/'))
                throw new Error('self-update requires the compiled dispatcher');
              // Stop owned agents and flush their transport records before replacing and exiting.
              this.stopping = true;
              this.storage.stop();
              await this.stopHerdr();
              for (const controller of this.inspections.keys()) controller.abort();
              await Promise.allSettled(this.inspections.values());
              await this.shutdownSessions();
              const outcome = await selfUpdate({
                serverUrl: config.serverUrl,
                reason,
                executable: process.execPath,
                stateDir: config.stateDir,
              });
              this.log.info('self-update', { outcome });
            }
          : undefined,
        hello: () => this.hello(),
        ready: (welcome) => {
          this.connection.send({ kind: 'claude.guard', guard: this.guard.snapshot });
          if (this.herdr) this.connection.send(this.herdr.latest);
          const sample = this.monitor.latest;
          if (sample) this.connection.send(sample);
          this.device?.welcome(welcome);
        },
        message: (message) => this.onMessage(message),
        invalid: (frame, problem) => this.onInvalid(frame, problem),
        lost: () => {
          void this.herdr
            ?.closeAll()
            .catch((error) =>
              this.log.warn('could not close herdr controls after disconnect', { error: String(error) }),
            );
          this.device?.disconnect();
          for (const controller of this.inspections.keys()) controller.abort();
        },
      },
      deps.log,
      this.timing,
    );
  }

  /**
   * Runs until shutdown(). Rejects with a FatalError when the dispatcher cannot go on. Before it
   * connects, it ends the claude processes the previous process of this dispatcher left running:
   * the hello that follows says they are gone, and the server may resume their sessions at once.
   */
  async run(): Promise<void> {
    if (this.config.sshDir) this.sshPublicKey = await ensureSshKey(this.config.sshDir);
    this.guard.onChange = (guard) => {
      this.connection.send({ kind: 'claude.guard', guard });
      this.log.info('Claude protection changed', guard);
    };
    // The device's runner records the stop intent synchronously, before it ends a process.
    this.guard.onHalt = async () => {
      await this.device?.haltClaude();
    };
    this.guard.start();
    if (this.herdr) {
      this.herdr.onFrame = (frame) => this.connection.send(frame);
      this.herdr.onClosed = (message) => this.connection.send(message);
      this.herdr.onChange = (state) => this.connection.send(state);
    }
    // Every sample goes out, also when nothing changed: the server draws its charts from them.
    this.monitor.onChange = (state) => this.connection.send(state);
    try {
      await reapHerdrOrphans(this.config.stateDir, this.log, this.timing.orphanGraceMs);
      await reapOrphans(this.config.stateDir, this.log, this.timing.orphanGraceMs);
      try {
        reapClaudeAuthFiles(this.config.stateDir);
      } catch {
        this.claudeAuthReapFailed = true;
        this.log.warn('could not recover Claude API credentials; API mode is unavailable until a successful restart');
      }
      // shutdown() may have come meanwhile; there is nothing to connect for then.
      if (this.stopping) return;
      // After the reaping (a process it recovers is no orphan, the credential file it writes is not reaped),
      // before connecting (sessions-on-device.md「逻辑变动」apps/dispatcher).
      this.device = this.startDeviceSessions();
      this.herdr?.start();
      this.monitor.start();
      await this.connection.run();
    } finally {
      this.guard.close();
      await this.probes.stop();
      await this.monitor.stop();
      await this.stopHerdr();
      // After its processes ended (shutdown): no more ticks, the store closed.
      this.device?.close();
      // Also when run ends with a fatal error, which does not go through shutdown: no port left listening.
      await this.mcpRelay.stop();
    }
  }

  /**
   * Ends every Agent process (session.ended with reason shutdown), waits a bounded time for the
   * server to take what the device store holds for it, then closes the connection.
   */
  async shutdown(): Promise<void> {
    this.stopping = true;
    await this.probes.stop();
    this.storage.stop();
    await this.stopHerdr();
    for (const controller of this.inspections.keys()) controller.abort();
    await Promise.allSettled(this.inspections.values());
    try {
      await this.shutdownSessions();
    } finally {
      const settled = (await this.device?.whenSettled(this.timing.shutdownAckMs)) ?? true;
      if (!settled)
        this.log.warn(
          'exiting before the server took everything of the device’s sessions; it is pushed on the next start',
          {
            waitedMs: this.timing.shutdownAckMs,
          },
        );
      this.connection.close();
    }
  }

  /** Ends the processes of the device's sessions. */
  private async shutdownSessions(): Promise<void> {
    try {
      await this.device?.shutdownAll();
    } finally {
      // Every session has ended: what is still held is dropped, nothing reaches the server after this.
      await this.mcpRelay.stop();
    }
  }

  /** The processes of the device's sessions: process group id → session id. */
  private runningProcesses(): Map<number, string> {
    return this.device?.runningProcesses() ?? new Map();
  }

  /**
   * The device store and the sessions on it. A store that cannot be used leaves them out (D22): the hello says
   * so, the sessions.* commands answer store_unavailable; the rest of the dispatcher goes on.
   */
  private startDeviceSessions(): DeviceSessions {
    const { config, log } = this;
    const store = openDeviceStore(join(config.stateDir, DEVICE_STORE_FILE), { log });
    return new DeviceSessions({
      store,
      deviceId: config.dispatcherId,
      send: (frame) => this.connection.send(frame),
      log,
      runner: {
        drivers: this.drivers,
        guard: this.guard,
        log,
        privacy: this.privacy,
        deadlines: this.deadlines,
        place: { vibenchHome: config.vibenchHome, serverHost: mcpHost(config.serverUrl), mcpRelay: this.mcpRelay },
        attachmentRoot: config.attachmentRoot,
        claim: (pid, agent, sessionId) => this.claimProcess(pid, agent, sessionId),
        stopping: () => this.stopping,
        claudeAuthReapFailed: () => this.claudeAuthReapFailed,
      },
      // The next hello says the store cannot be used: the server stops sending the sessions.* commands.
      onUnavailable: () => this.connection.reconnect('the device store failed'),
    });
  }

  /**
   * The top-level boundary for stopping the herdr bridge: a herdr command that failed must not keep the
   * sessions from ending (KI-127). Shutdown signals the whole process group, so a command in flight is
   * killed with it; that is expected and logged as info.
   */
  private async stopHerdr(): Promise<void> {
    await this.herdr?.stop().catch((error: unknown) => {
      if (this.stopping) this.log.info('herdr controls did not close cleanly while stopping', { error: String(error) });
      else this.log.warn('could not close herdr controls', { error: String(error) });
    });
  }

  /** The boundary for the record of a session's process, like processRecorder for a new one. */
  private claimProcess(pid: number, agent: AgentId, sessionId: string): void {
    try {
      claimAgentProcess(this.config.stateDir, pid, agent, sessionId);
    } catch (error) {
      this.log.warn('could not record the session of an agent process', { pid, sessionId, error: String(error) });
    }
  }

  private async hello(): Promise<Hello> {
    const claude = await probeClaude(
      resolveClaudePath(this.config.claudePath, process.env.PATH),
      this.guard,
      this.config.claudeProxy,
      this.record,
    ).catch((error: unknown) => {
      this.log.warn('could not run claude --version', { error: String(error) });
      return undefined;
    });
    if (!claude) this.log.warn('claude not found; set claude_path in the config');
    return {
      kind: 'hello',
      protocolVersion: PROTOCOL_VERSION,
      claudeGuard: this.guard.snapshot,
      ...(this.herdr && { herdr: this.herdr.status }),
      dispatcher: { ...dispatcherIdentity(this.config, this.sshPublicKey), version: VERSION },
      ...(claude && { claude }),
      ...(this.device?.hello() ?? { sessionsStore: { state: 'unavailable', reason: 'not_started' }, sync: [] }),
    };
  }

  private onMessage(message: Command | SessionsDownMessage) {
    if (message.kind === 'command') return void this.answer(message);
    this.device?.receive(message);
  }

  private async answer(command: Command) {
    const auth = command.name === 'agent.inspect' ? command.payload.claudeAuth : undefined;
    const redact = credentialsRedactor(command.payload);
    this.log.debug('command', { id: redact(command.id), name: command.name, ...(auth && { authMode: auth.mode }) });
    const result: Result = await this.execute(command).then(
      (payload) => ({ kind: 'result', id: command.id, name: command.name, ok: true, payload }) as Result,
      (error: unknown) => {
        // The stack is for whoever reads this log, not raw error text for the user: it stays here.
        if (!(error instanceof CommandError))
          this.log.error('command threw', {
            id: redact(command.id),
            name: command.name,
            stack: redact(error instanceof Error ? (error.stack ?? error.message) : String(error)),
          });
        const problem = toProtocolError(error);
        return failure(command.id, command.name, {
          code: problem.code,
          message: redact(problem.message),
          ...(problem.detail !== undefined && { detail: redact(problem.detail) }),
        });
      },
    );
    if (!result.ok)
      this.log.warn('command failed', { id: redact(command.id), name: command.name, error: result.error });
    if (!this.connection.send(result))
      this.log.warn('result dropped, the connection is gone', { id: redact(command.id) });
  }

  private async execute(command: Command): Promise<object> {
    if (this.stopping && (command.name === 'agent.inspect' || command.name === 'herdr.terminal.open'))
      throw new CommandError('shutting_down', 'dispatcher is shutting down');
    if (command.name === 'agent.inspect' && command.payload.agent === 'claude') {
      this.guard.assertAllowed();
      if (this.claudeAuthReapFailed && command.payload.claudeAuth?.mode === 'api_key')
        throw new CommandError('capability_unavailable', CLAUDE_AUTH_UNAVAILABLE);
    }
    if (command.name.startsWith('herdr.terminal.') && !this.herdr)
      throw new CommandError('herdr_disabled', 'herdr is disabled');
    // git, statSync and a new file behind a waiting privacy prompt would hang; say so in seconds instead.
    const touched = touchedPaths(command);
    if (touched.length) await assertReachable(touched, this.privacy);
    switch (command.name) {
      case 'herdr.terminal.open':
        await this.herdr!.open(command.payload);
        return {};
      case 'herdr.terminal.write':
        await this.herdr!.write(command.payload.streamId, command.payload.inputs);
        return {};
      case 'herdr.terminal.close':
        await this.herdr!.close(command.payload.streamId);
        return {};
      case 'access.authorize':
        return authorizeAccess(command.payload, this.config);
      case 'access.configure':
        return configureAccess(command.payload, this.config);
      case 'access.revoke':
        return revokeAccess(command.payload, this.config);
      case 'access.sync':
        return syncAccess(command.payload, this.config);
      case 'permission.check':
        return this.probes.check();
      case 'permission.request':
        return this.probes.request(command.payload);
      case 'device.check':
        return deviceCheck(command.payload, this.config);
      case 'agent.inspect': {
        const { agent, claudeAuth } = command.payload;
        const controller = new AbortController();
        const driver = this.drivers.get(agent);
        // Shutdown aborts the same controller; only the deadline makes it privacy_* / agent_timeout.
        const inspection = withDeadline((signal) => driver.inspect(signal, claudeAuth && { claudeAuth }), {
          abort: controller,
          ms: this.deadlines.inspectMs,
          probeLeadMs: this.deadlines.probeLeadMs,
          entries: () => agentEntries(agent, this.privacy),
          privacy: this.privacy,
          what: `${agent} inspection`,
        });
        this.inspections.set(controller, inspection);
        try {
          return await inspection;
        } finally {
          this.inspections.delete(controller);
        }
      }
      case 'repo.commits':
        return repoCommits(command.payload);
      case 'repo.changes':
        return repoChanges(command.payload);
      case 'repo.status':
        return repoStatus(command.payload);
      case 'repo.validate':
        return repoValidate(command.payload);
      case 'fs.read':
        return fsRead(command.payload);
      case 'fs.create':
        return fsCreate(command.payload);
      case 'fs.stat':
        return fsStat(command.payload);
      case 'fs.readBytes':
        return fsReadBytes(command.payload);
      case 'attachment.stat':
        return attachmentStat(command.payload, this.config.attachmentRoot);
      case 'attachment.write':
        return attachmentWrite(command.payload, this.config.attachmentRoot);
      case 'worktree.create':
        return worktreeCreate(command.payload, this.config.worktreeRoot);
      case 'worktree.status':
        return worktreeStatus(command.payload);
      case 'worktree.remove':
        return worktreeRemove(command.payload);
      case 'worktree.fast_forward':
        return worktreeFastForward(command.payload);
      // Not behind the Claude guard: they only write the intent into the store, the package's gates hold the rest.
      case 'sessions.open':
      case 'sessions.send':
      case 'sessions.interrupt':
      case 'sessions.stop':
      case 'sessions.answer':
      case 'sessions.cancel_request':
      case 'sessions.compact':
      case 'sessions.release':
      case 'sessions.configure':
      case 'sessions.add_request':
      case 'sessions.forget':
        if (!this.device) throw new CommandError('store_unavailable', 'the sessions of this device have not started');
        return this.device.execute(command.name, command.payload as never);
      case 'sessions.inspect':
        if (!this.device) throw new CommandError('store_unavailable', 'device unavailable');
        return this.device.inspect(command.payload);
      case 'storage.measure':
        return this.storage.measure();
      case 'process.end':
        return processEnd(command.payload, {
          stateDir: this.config.stateDir,
          running: () => this.runningProcesses(),
          graceMs: this.timing.orphanGraceMs,
          log: this.log,
          stopEnded: (sessionId) => this.device?.stopEndedHeld(sessionId) ?? Promise.resolve(false),
        });
    }
  }

  // A command that breaks the protocol still gets an answer when it has an id to answer to.
  private onInvalid(frame: unknown, problem: string) {
    const { kind, id, name, payload, claudeAuth, requestId } = (frame ?? {}) as Record<string, unknown>;
    // A command carries it in its payload; sessions.claude_api at the top of the frame.
    const apiKey =
      (payload as { claudeAuth?: { apiKey?: unknown } } | undefined)?.claudeAuth?.apiKey ??
      (claudeAuth as { apiKey?: unknown } | undefined)?.apiKey;
    // Whatever it came to be, only its kind and request id are logged: it may carry a key in any field.
    if (kind === 'sessions.claude_api') {
      const redact = typeof apiKey === 'string' && apiKey ? claudeKeyRedactor(apiKey) : (text: string) => text;
      this.log.warn('ignored a sessions.claude_api frame that breaks the protocol', {
        kind,
        ...(typeof requestId === 'string' && { requestId: redact(requestId) }),
      });
      return;
    }
    if (typeof apiKey === 'string' && apiKey) {
      // The key and the session's credentials it may come with (review rl-p6-rev3 S2).
      const redact = credentialsRedactor(payload);
      this.log.warn('rejected a frame carrying Claude authentication');
      if (kind === 'command' && typeof id === 'string' && id && redact(id) === id)
        this.connection.send(
          failure(id, typeof name === 'string' ? redact(name) : 'unknown', {
            code: 'invalid_command',
            message: 'invalid command carrying Claude authentication',
          }),
        );
      return;
    }
    // The session's credentials (sessions.open) the same way, in whatever field.
    const redact = credentialsRedactor(payload);
    if (kind !== 'command' || typeof id !== 'string' || !id) {
      this.log.warn('ignored a frame that breaks the protocol', { problem: redact(problem) });
      return;
    }
    const commandName = typeof name === 'string' && name ? redact(name) : 'unknown';
    const message = (COMMAND_NAMES as readonly string[]).includes(commandName)
      ? `invalid ${commandName} command: ${redact(problem)}`
      : `unknown command: ${commandName}`;
    this.log.warn('rejected a command', { id: redact(id), name: commandName, problem: redact(problem) });
    // An id that carries one is not answered: the answer would quote it.
    if (redact(id) !== id) return;
    this.connection.send(failure(id, commandName, { code: 'invalid_command', message }));
  }
}

function failure(id: string, name: string, error: ProtocolError): FailureResult {
  return { kind: 'result', id, name, ok: false, error };
}

/** The repositories and worktrees a command runs git in, the directory it makes a file in. */
function touchedPaths(command: Command): string[] {
  switch (command.name) {
    case 'repo.validate':
    case 'repo.commits':
    case 'repo.changes':
    case 'repo.status':
      return [command.payload.path];
    case 'fs.create':
      return [dirname(command.payload.path)];
    case 'worktree.create':
      return [command.payload.repoPath, ...(command.payload.path ? [command.payload.path] : [])];
    case 'worktree.status':
    case 'worktree.remove':
    case 'worktree.fast_forward':
      return [command.payload.repoPath, command.payload.path];
    default:
      return [];
  }
}

/** detail is raw error text for the user (git's stderr, an OS error); an unclassified error has none. */
function toProtocolError(error: unknown): ProtocolError {
  if (error instanceof CommandError) {
    return { code: error.code, message: error.message, ...(error.detail !== undefined && { detail: error.detail }) };
  }
  return { code: 'internal_error', message: error instanceof Error ? error.message : String(error) };
}

async function probeClaude(
  path: string | undefined,
  guard: ClaudeGuard,
  proxy: string,
  record: RecordProcess,
): Promise<Hello['claude']> {
  guard.assertAllowed();
  if (!path || !statSync(path, { throwIfNoEntry: false })?.isFile()) return undefined;
  const proc = spawnClaude(
    path,
    ['--version'],
    { env: claudeEnvironment(proxy, withoutClaudeAuth(agentEnvironment())) },
    guard,
    record,
  );
  proc.stderr!.resume();
  let output = '';
  const finished = new Promise<number | null>((resolve) => proc.once('close', resolve));
  for await (const chunk of proc.stdout!) output += chunk.toString();
  const exitCode = await finished;
  const version = exitCode === 0 ? output.trim().split(/\s+/)[0] : undefined;
  return { path, ...(version && { version }) };
}
