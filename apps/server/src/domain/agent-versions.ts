// The installed and the latest version of each Agent on a device, and the updates the user starts there (model page,
// kb/docs/server-api.md「Agent 的版本与更新」). The device asks and updates (agent.version, agent.update, protocol v47).
// All of it is in memory: after a restart the versions are asked again and no update is known.
import type { AgentUpdateState, AgentVersion, AgentVersionsResponse } from '@vibench/http';
import type { AgentId, ProtocolError } from '@vibench/protocol';
import type { AdapterRegistry } from '../agents/registry.ts';
import { AppError } from '../errors.ts';
import type { DispatcherGateway } from '../gateway/gateway.ts';
import type { Logger } from '../logger.ts';
import type { AgentDirectory } from './agent-directory.ts';
import type { DeviceService } from './devices.ts';
import type { MonitorDirectory } from './monitor.ts';

const MINUTE = 60_000;
/** Opening the page asks at most this often: each time is a few processes and a request to the publisher. */
const KEEP_MS = 10 * MINUTE;
/** An answer without the latest version, or none at all, is asked for again sooner. */
const RETRY_MS = MINUTE;
/** The device ends an update after 9.5 minutes (DEFAULT_DEADLINES.updateMs), so that its answer comes before this. */
const UPDATE_TIMEOUT_MS = 10 * MINUTE;

/** Failures whose detail is what the update command printed. */
const WITH_OUTPUT = new Set(['agent_update_failed', 'agent_timeout', 'shutting_down']);
/** The answer was lost, not the update: it may have finished on the device. */
const OUTCOME_UNKNOWN = new Set(['dispatcher_disconnected', 'command_timeout']);

interface Checked {
  current: string | null;
  latest: string | null;
  checkedAt: string | null;
  error?: ProtocolError;
  /** When the device was last asked, also without an answer. */
  askedAt: number;
}

interface Update {
  state: Exclude<AgentUpdateState, { state: 'idle' }>;
  before: string | null;
}

interface Deps {
  gateway: DispatcherGateway;
  devices: DeviceService;
  directory: AgentDirectory;
  monitor: MonitorDirectory;
  registry: AdapterRegistry;
  now: () => Date;
  logger: Logger;
}

export class AgentVersions {
  private readonly checked = new Map<string, Checked>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly updates = new Map<string, Update>();
  private readonly deps: Deps;

  constructor(deps: Deps) {
    this.deps = deps;
  }

  /** A hello: the command lines may have changed while the device was away. An update that failed is still said. */
  invalidate(deviceId: string): void {
    for (const { agent } of this.deps.registry.list()) this.forgetVersion(keyOf(deviceId, agent));
  }

  remove(deviceId: string): void {
    this.invalidate(deviceId);
    for (const { agent } of this.deps.registry.list()) this.updates.delete(keyOf(deviceId, agent));
  }

  async list(deviceId: string): Promise<AgentVersionsResponse> {
    this.deps.devices.pick(deviceId);
    const agents = this.deps.registry.list().map(({ agent }) => agent);
    return { versions: await Promise.all(agents.map((agent) => this.read(deviceId, agent))) };
  }

  /** Returns as soon as the device was told; how it goes is in list(). userId: whose Claude API models are checked after. */
  start(deviceId: string, agent: AgentId, userId: string): AgentVersion {
    this.deps.devices.pick(deviceId);
    const key = keyOf(deviceId, agent);
    const unavailable = this.unavailable(deviceId, agent);
    if (unavailable)
      throw new AppError(
        unavailable.code === 'claude_halted' ? 409 : 503,
        unavailable.code,
        unavailable.message,
        unavailable.detail,
      );
    if (this.isRunning(key)) throw new AppError(409, 'agent_update_running', '正在更新，结束后才能再更新一次');
    const before = this.checked.get(key)?.current ?? null;
    this.updates.set(key, { state: { state: 'running', startedAt: this.deps.now().toISOString() }, before });
    // Nobody waits for it: whatever goes wrong here has to end as a state, or the page says "updating" for ever.
    void this.run(deviceId, agent, userId).catch((error: unknown) => {
      this.deps.logger.error('agent update threw', { deviceId, agent, error: String(error) });
      this.fail(key, { code: 'internal_error', message: '更新过程中 Server 出错，请重新检查版本' });
    });
    return this.view(deviceId, agent);
  }

  private async run(deviceId: string, agent: AgentId, userId: string): Promise<void> {
    const { gateway, directory, logger } = this.deps;
    const key = keyOf(deviceId, agent);
    const result = await gateway.sendCommand(deviceId, 'agent.update', { agent }, UPDATE_TIMEOUT_MS);
    this.forgetVersion(key);
    if (!result.ok) {
      logger.warn('agent update failed', { deviceId, agent, ...result.error });
      this.fail(key, result.error);
      return;
    }
    const { before, after } = result.payload;
    logger.info('agent updated', { deviceId, agent, before, after });
    // Still running for the page until the models are there: the aliases follow from the same check.
    await directory.recheck(deviceId, agent, userId);
    this.updates.delete(key);
  }

  private fail(key: string, error: ProtocolError): void {
    const printed = WITH_OUTPUT.has(error.code);
    const update = this.updates.get(key);
    // Gone: the device was removed meanwhile.
    if (!update) return;
    this.updates.set(key, {
      before: update.before,
      state: {
        state: 'failed',
        at: this.deps.now().toISOString(),
        output: printed ? (error.detail ?? '') : '',
        error: printed ? { code: error.code, message: error.message } : error,
      },
    });
  }

  private async read(deviceId: string, agent: AgentId): Promise<AgentVersion> {
    const key = keyOf(deviceId, agent);
    // Again when a hello voided the answer on its way: this one is about the device as it is now.
    while (!this.unavailable(deviceId, agent) && !this.isRunning(key) && this.isOld(deviceId, agent))
      await this.ask(deviceId, agent);
    return this.view(deviceId, agent);
  }

  private view(deviceId: string, agent: AgentId): AgentVersion {
    const key = keyOf(deviceId, agent);
    const checked = this.checked.get(key);
    const error = this.unavailable(deviceId, agent) ?? checked?.error;
    return {
      agent,
      current: checked?.current ?? null,
      latest: checked?.latest ?? null,
      checkedAt: checked?.checkedAt ?? null,
      ...(error && { error }),
      sessions: this.deps.monitor.runningSessions(deviceId, agent),
      update: this.updates.get(key)?.state ?? { state: 'idle' },
    };
  }

  /** Why the device is not asked at all. */
  private unavailable(deviceId: string, agent: AgentId): ProtocolError | undefined {
    if (!this.deps.gateway.isOnline(deviceId)) return { code: 'dispatcher_offline', message: 'Dispatcher 不在线' };
    const guard = this.deps.devices.pick(deviceId).claudeGuard;
    if (agent === 'claude' && guard && guard.state !== 'clear')
      return { code: 'claude_halted', message: 'Claude 已暂停，等待保护解除后手动恢复', detail: guard.reason };
    return undefined;
  }

  private isRunning(key: string): boolean {
    return this.updates.get(key)?.state.state === 'running';
  }

  private isOld(deviceId: string, agent: AgentId): boolean {
    const checked = this.checked.get(keyOf(deviceId, agent));
    if (!checked) return true;
    if (this.deps.now().getTime() - checked.askedAt > (checked.error ? RETRY_MS : KEEP_MS)) return true;
    // Updated in a terminal: a check of the models since then saw another version.
    const seen = this.deps.devices.storedAgent(deviceId, agent);
    if (!seen || Date.parse(seen.checkedAt) <= checked.askedAt) return false;
    const { installed, version } = seen.inspection;
    return installed ? version !== undefined && version !== checked.current : checked.current !== null;
  }

  private ask(deviceId: string, agent: AgentId): Promise<void> {
    const key = keyOf(deviceId, agent);
    const existing = this.pending.get(key);
    if (existing) return existing;
    const promise = this.deps.gateway.sendCommand(deviceId, 'agent.version', { agent }).then((result) => {
      if (this.pending.get(key) !== promise) return;
      this.pending.delete(key);
      const now = this.deps.now();
      if (!result.ok) {
        this.deps.logger.warn('agent version check failed', { deviceId, agent, ...result.error });
        const last = this.checked.get(key);
        this.checked.set(key, {
          current: last?.current ?? null,
          latest: last?.latest ?? null,
          checkedAt: last?.checkedAt ?? null,
          error: result.error,
          askedAt: now.getTime(),
        });
        return;
      }
      const { current, latest, error } = result.payload;
      this.checked.set(key, { current, latest, checkedAt: now.toISOString(), error, askedAt: now.getTime() });
      this.settleUnknown(key, current);
    });
    this.pending.set(key, promise);
    return promise;
  }

  /** An update whose answer was lost: another version than before says that it went through. */
  private settleUnknown(key: string, current: string | null): void {
    const update = this.updates.get(key);
    if (update?.state.state !== 'failed' || !OUTCOME_UNKNOWN.has(update.state.error.code)) return;
    if (current !== null && update.before !== null && current !== update.before) this.updates.delete(key);
  }

  private forgetVersion(key: string): void {
    this.checked.delete(key);
    this.pending.delete(key);
  }
}

const keyOf = (deviceId: string, agent: AgentId) => `${deviceId}:${agent}`;
