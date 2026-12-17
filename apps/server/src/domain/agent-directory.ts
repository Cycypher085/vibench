import { ROUTER_AGENTS, type CoordinatorsHost } from '@vibench/coordinator';
import type { AgentEntry, ClaudeProvider } from '@vibench/http';
import type { AgentId, AgentInspection, ProtocolError } from '@vibench/protocol';
import type { AdapterRegistry } from '../agents/registry.ts';
import type { DispatcherGateway } from '../gateway/gateway.ts';
import type { Logger } from '../logger.ts';
import type { DeviceService } from './devices.ts';
import type { ProjectService } from './projects.ts';
import { claudeApiReadiness, resolveClaudeApi, type ClaudeApiCredentialsService } from './claude-api-credentials.ts';
interface Cached {
  inspection: AgentInspection;
  checkedAt: string;
}
const OFFLINE: ProtocolError = { code: 'dispatcher_offline', message: 'Dispatcher 不在线' };

export class AgentDirectory {
  private readonly cache = new Map<string, Cached>();
  private readonly pending = new Map<string, Promise<Cached>>();
  private readonly answers = new Map<string, AgentInspection>();
  private readonly gateway: DispatcherGateway;
  private readonly devices: DeviceService;
  private readonly projects: ProjectService;
  private readonly registry: AdapterRegistry;
  private readonly now: () => Date;
  private readonly logger: Logger;
  private readonly credentials?: ClaudeApiCredentialsService;
  constructor(
    gateway: DispatcherGateway,
    devices: DeviceService,
    projects: ProjectService,
    registry: AdapterRegistry,
    now: () => Date,
    logger: Logger,
    credentials?: ClaudeApiCredentialsService,
  ) {
    this.gateway = gateway;
    this.devices = devices;
    this.projects = projects;
    this.registry = registry;
    this.now = now;
    this.logger = logger;
    this.credentials = credentials;
  }
  /** A hello starts a new directory lifetime, including probes already awaiting a reply. */
  invalidate(deviceId: string, agent?: AgentId): void {
    for (const adapter of this.registry.list().filter((adapter) => !agent || adapter.agent === agent)) {
      const key = `${deviceId}:${adapter.agent}`;
      this.cache.delete(key);
      this.pending.delete(key);
    }
    if (!agent || agent === 'claude') {
      this.invalidateApiKeys((key) => key.startsWith(`${deviceId}:claude:api:`));
    }
  }
  invalidateCredential(userId: string): void {
    this.invalidateApiKeys((key) => key.split(':').at(-1) === userId);
  }
  private invalidateApiKeys(match: (key: string) => boolean): void {
    for (const key of [...this.cache.keys(), ...this.pending.keys()]) {
      if (!key.includes(':claude:api:') || !match(key)) continue;
      this.cache.delete(key);
      this.pending.delete(key);
    }
  }
  /**
   * What a start falls back on when the check gets no answer (KI-119): the agent's last full answer
   * since the server started, kept across hellos (the stored one has no models).
   */
  lastAnswer(deviceId: string, agent: AgentId): AgentInspection | undefined {
    return this.answers.get(`${deviceId}:${agent}`);
  }
  /** Missing answers are unknown per Agent, even when another Agent on the device has answered. */
  agentCatalog(
    deviceId: string,
    userId?: string,
    provider?: ClaudeProvider | null,
  ): ReturnType<NonNullable<CoordinatorsHost['agentCatalog']>> {
    const catalog: ReturnType<NonNullable<CoordinatorsHost['agentCatalog']>> = {};
    for (const { agent } of this.registry.list()) {
      const answer =
        agent === 'claude' && provider === 'api'
          ? this.cache.get(`${deviceId}:claude:api:${userId ?? ''}`)?.inspection
          : this.lastAnswer(deviceId, agent);
      if (!answer) continue;
      catalog[agent] =
        answer.installed && answer.authenticated && !answer.error
          ? Object.fromEntries(answer.models.map(({ id, efforts }) => [id, efforts]))
          : false;
    }
    return catalog;
  }
  apiReadiness(deviceId: string, userId?: string | null): ProtocolError | undefined {
    return claudeApiReadiness(this.gateway, deviceId, this.credentials, userId);
  }

  /** agent: that agent's entry alone, so that a start does not wait for the other agent's check. */
  async list(
    deviceId: string,
    refresh = false,
    projectId?: string,
    agent?: AgentId,
    /** everyProvider: Claude's API entry too when it is the one asked about. */
    choice?: { provider?: ClaudeProvider | null; userId?: string; everyProvider?: boolean },
  ) {
    const device = this.devices.pick(deviceId);
    if (projectId) this.projects.assertRunnableOn(projectId, deviceId);
    const adapters = this.registry.list().filter((adapter) => !agent || adapter.agent === agent);
    const checks = adapters.flatMap((adapter) => {
      const providers: (ClaudeProvider | null)[] =
        adapter.agent !== 'claude'
          ? [null]
          : choice?.provider
            ? [choice.provider]
            : choice?.userId && (!agent || choice.everyProvider)
              ? ['subscription', 'api']
              : ['subscription'];
      return providers.map((provider) => ({ adapter, provider }));
    });
    const entries = await Promise.all(
      checks.map(async ({ adapter, provider }): Promise<AgentEntry> => {
        const api = provider === 'api';
        const key = api ? `${deviceId}:claude:api:${choice?.userId ?? ''}` : `${deviceId}:${adapter.agent}`;
        let cached = this.cache.get(key);
        const persisted = api ? undefined : this.devices.storedAgent(deviceId, adapter.agent);
        let error: ProtocolError | undefined;
        if (adapter.agent === 'claude' && device.claudeGuard && device.claudeGuard.state !== 'clear') {
          return {
            agent: adapter.agent,
            provider,
            canRunCoordinator: ROUTER_AGENTS.includes(adapter.agent),
            capabilities: adapter.capabilities,
            inspection: cached?.inspection ?? persisted?.inspection ?? null,
            checkedAt: cached?.checkedAt ?? persisted?.checkedAt ?? null,
            stale: true,
            error: {
              code: 'claude_halted',
              message: 'Claude 已暂停，等待保护解除后手动恢复',
              detail: device.claudeGuard.reason,
            },
          };
        }
        const unavailable = api ? this.apiReadiness(deviceId, choice?.userId) : undefined;
        if (unavailable) {
          return {
            agent: adapter.agent,
            provider,
            canRunCoordinator: ROUTER_AGENTS.includes(adapter.agent),
            capabilities: adapter.capabilities,
            inspection: null,
            checkedAt: null,
            stale: true,
            error: unavailable,
          };
        }
        if (
          this.gateway.isOnline(deviceId) &&
          (refresh || !cached || this.now().getTime() - Date.parse(cached.checkedAt) > 60000)
        ) {
          // HTTP boundary: preserve the last directory on transient failure, and expose the cause.
          try {
            cached = await this.query(deviceId, adapter.agent, key, api ? choice?.userId : undefined);
          } catch (failure) {
            error = failure as ProtocolError;
          }
        }
        // Stale says the directory may be old; the error says why, the device being offline included.
        if (!this.gateway.isOnline(deviceId)) error = OFFLINE;
        return {
          agent: adapter.agent,
          provider,
          canRunCoordinator: ROUTER_AGENTS.includes(adapter.agent),
          capabilities: adapter.capabilities,
          inspection: cached?.inspection ?? persisted?.inspection ?? null,
          checkedAt: cached?.checkedAt ?? persisted?.checkedAt ?? null,
          stale:
            !this.gateway.isOnline(deviceId) ||
            !cached ||
            Boolean(error) ||
            this.now().getTime() - Date.parse(cached.checkedAt) > 60000,
          ...(error ? { error } : {}),
        };
      }),
    );
    return { agents: entries };
  }
  private query(deviceId: string, agent: AgentId, key: string, apiUserId?: string): Promise<Cached> {
    const existing = this.pending.get(key);
    if (existing) return existing;
    const promise = this.sendInspection(deviceId, agent, apiUserId)
      .then((result) => {
        if (this.pending.get(key) !== promise)
          throw { code: 'agent_directory_changed', message: '设备已重新连接，请重试' };
        if (!result.ok) {
          this.logger.warn('agent check failed', { deviceId, agent, ...result.error });
          throw result.error;
        }
        const cached = { inspection: result.payload, checkedAt: this.now().toISOString() };
        this.cache.set(key, cached);
        if (apiUserId === undefined) {
          this.answers.set(key, result.payload);
          this.devices.recordAgent(deviceId, result.payload, cached.checkedAt);
        }
        return cached;
      })
      .finally(() => {
        if (this.pending.get(key) === promise) this.pending.delete(key);
      });
    this.pending.set(key, promise);
    return promise;
  }

  private sendInspection(deviceId: string, agent: AgentId, apiUserId: string | undefined) {
    const auth =
      apiUserId !== undefined ? resolveClaudeApi(this.gateway, deviceId, this.credentials, apiUserId) : undefined;
    if (auth && !auth.ok) return Promise.resolve(auth);
    return this.gateway.sendCommand(deviceId, 'agent.inspect', { agent, ...(auth && { claudeAuth: auth.claudeAuth }) });
  }
}
