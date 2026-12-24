// agent.inspect of Claude: the account claude uses and the models it offers. One `claude --version` and one query
// without a prompt, side by side; no model turn. The answer is there about 0.3 s after the start, the process takes
// another 0.5 to 3 s to leave: it is answered at once, and the process stays this inspector's until it is gone.
import type { AccountInfo, ModelInfo, Query, query } from '@anthropic-ai/claude-agent-sdk';
import type { AgentInspection } from '@vibench/protocol';
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import type { Logger } from '../../log.ts';
import type { RecordProcess } from '../../orphans.ts';
import { agentEnvironment } from '../environment.ts';
import type { InspectOptions } from '../interface.ts';
import { authSettings, prepareClaudeAuth, safeSdkError, withoutClaudeAuth, type ClaudeAuthLaunch } from './auth.ts';
import type { ClaudeGuard } from './guard.ts';
import { spawnClaude } from './process.ts';
import { claudeEnvironment } from './proxy.ts';

const AGENT = 'claude';

export interface InspectorDeps {
  claudePath: () => string | undefined;
  queryFactory: typeof query;
  guard: ClaudeGuard;
  proxy: string;
  record?: RecordProcess;
  stateDir?: string;
  log: Logger;
}

interface Answer {
  inspection: AgentInspection;
  probe: Probe;
}

export class ClaudeInspector {
  /** Those that have answered and whose process group is not gone yet, each with the promise of its end. */
  private readonly leaving = new Map<VersionProbe | Probe, Promise<void>>();
  /** The models of the last inspection, by claude version and login (loginOf). */
  private readonly offered = new Map<string, Set<string>>();

  constructor(private readonly deps: InspectorDeps) {}

  async inspect(signal: AbortSignal, options?: InspectOptions): Promise<AgentInspection> {
    this.deps.guard.assertAllowed();
    const path = this.deps.claudePath();
    if (!path || !statSync(path, { throwIfNoEntry: false })?.isFile())
      return {
        agent: AGENT,
        installed: false,
        authenticated: false,
        models: [],
        error: { code: 'agent_not_found', message: 'claude was not found' },
      };
    signal.throwIfAborted();
    const first = await this.ask(path, signal, options);
    const inspection = this.lostModels(first.inspection, options)
      ? await this.askAgain(first, path, signal, options)
      : first.inspection;
    if (inspection.authenticated)
      this.offered.set(loginOf(inspection, options), new Set(inspection.models.map((model) => model.id)));
    return inspection;
  }

  /** Ends the processes that are still leaving. A group that does not end stays with the guard and in the records. */
  async close(): Promise<void> {
    await Promise.all([...this.leaving.keys()].map((probe) => probe.kill().catch((error) => this.notEnded(error))));
  }

  /** claude answers with the few models built into it when it has no model catalog yet (claude-code-behavior.md A19). */
  private lostModels(inspection: AgentInspection, options?: InspectOptions): boolean {
    const last = this.offered.get(loginOf(inspection, options));
    if (!inspection.authenticated || !last) return false;
    const now = new Set(inspection.models.map((model) => model.id));
    return [...last].some((id) => !now.has(id));
  }

  /** The second answer counts. Only once the first process is gone: it stays until it has fetched the catalog. */
  private async askAgain(first: Answer, path: string, signal: AbortSignal, options?: InspectOptions) {
    this.deps.log.info('claude offers fewer models than before, asking again', {
      models: first.inspection.models.length,
    });
    await Promise.race([this.leaving.get(first.probe), aborted(signal)]);
    if (signal.aborted) await first.probe.kill();
    signal.throwIfAborted();
    return (await this.ask(path, signal, options)).inspection;
  }

  private async ask(path: string, signal: AbortSignal, options?: InspectOptions): Promise<Answer> {
    this.deps.guard.assertAllowed();
    const env = claudeEnvironment(this.deps.proxy, withoutClaudeAuth(agentEnvironment()));
    const auth = prepareClaudeAuth(options?.claudeAuth, this.deps.stateDir);
    const cancelled = Promise.withResolvers<never>();
    const cancel = () => cancelled.reject(new Error('Claude inspection cancelled'));
    signal.addEventListener('abort', cancel, { once: true });
    const version = new VersionProbe(path, env, this.deps);
    const probe = new Probe();
    try {
      probe.open(path, env, auth, this.deps);
      // Raced, so that even a late SDK reply cannot keep an aborted inspection alive.
      const [printed, answer] = await Promise.race([
        cancelled.promise,
        Promise.all([version.printed, probe.accountAndModels(signal)]),
      ]);
      signal.throwIfAborted();
      const inspection = inspectionOf(printed, answer.account, answer.rows, auth);
      this.letGo(version);
      this.letGo(probe);
      return { inspection, probe };
    } catch (error) {
      await this.fail(version, probe, signal, auth);
      throw safeSdkError(error, auth);
    } finally {
      signal.removeEventListener('abort', cancel);
      auth.cleanup();
    }
  }

  /** Nothing waits for the process any more, but it is still known: close() and a halt end it. */
  private letGo(probe: VersionProbe | Probe): void {
    const left = probe
      .leave()
      .catch((error) => this.notEnded(error))
      .finally(() => this.leaving.delete(probe));
    this.leaving.set(probe, left);
  }

  /** An inspection that fails is over only when its processes are. */
  private async fail(version: VersionProbe, probe: Probe, signal: AbortSignal, auth: ClaudeAuthLaunch): Promise<void> {
    try {
      await Promise.all([version.end(), signal.aborted ? probe.abort() : probe.leave()]);
    } catch (error) {
      throw safeSdkError(error, auth);
    }
  }

  private notEnded(error: unknown): void {
    this.deps.log.warn('the claude process of an inspection did not end', { error: String(error) });
  }
}

type Launch = Pick<InspectorDeps, 'guard' | 'proxy' | 'record' | 'queryFactory'>;
type Environment = Record<string, string | undefined>;

/** `claude --version`, started by the constructor. */
class VersionProbe {
  readonly printed: Promise<string | undefined>;
  private readonly child: ReturnType<typeof spawnClaude>;

  constructor(path: string, env: Environment, { guard, record }: Launch) {
    const child = spawnClaude(path, ['--version'], { env }, guard, record);
    this.child = child;
    child.stderr.resume();
    let text = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (text += chunk));
    this.printed = new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', () => resolve(text.trim().split(/\s+/)[0]));
    });
    // Whoever does not get to read it has another error to report.
    this.printed.catch(() => {});
  }

  async end(): Promise<void> {
    this.child.kill('SIGKILL');
    await this.printed.catch(() => {});
  }

  /** It has printed, so it has left; this waits for what it left in its group. */
  leave(): Promise<void> {
    return this.kill();
  }

  kill(): Promise<void> {
    return this.child.stopGroup();
  }
}

/** A query without a prompt and the claude process behind it. */
class Probe {
  private readonly controller = new AbortController();
  private readonly input = Promise.withResolvers<void>();
  private query?: Query;
  private child?: ReturnType<typeof spawnClaude>;
  private exited: Promise<void> = Promise.resolve();

  open(path: string, env: Environment, auth: ClaudeAuthLaunch, { guard, proxy, record, queryFactory }: Launch): void {
    this.query = queryFactory({
      prompt: this.noInput(),
      options: {
        env,
        settings: authSettings(auth, proxy),
        pathToClaudeCodeExecutable: path,
        abortController: this.controller,
        settingSources: ['user'],
        // It asks nothing of the user's MCP servers; without this every inspection starts them all.
        strictMcpConfig: true,
        persistSession: false,
        spawnClaudeCodeProcess: ({ command, args, cwd, env, signal }) => {
          const child = spawnClaude(
            command,
            args,
            { cwd, env: claudeEnvironment(proxy, withoutClaudeAuth(env)), signal },
            guard,
            record,
          );
          this.child = child;
          child.stderr.resume();
          this.exited = new Promise((resolve) => {
            child.once('exit', () => resolve());
            child.on('error', () => child.pid === undefined && resolve());
          });
          return child;
        },
      },
    });
  }

  async accountAndModels(signal: AbortSignal): Promise<{ account: AccountInfo; rows: ModelInfo[] }> {
    const query = this.query!;
    await query.initializationResult();
    signal.throwIfAborted();
    const account = await query.accountInfo();
    signal.throwIfAborted();
    return { account, rows: await query.supportedModels() };
  }

  /** Lets claude exit by itself: the SDK ends its input and kills it when it takes too long. Done once the group is gone. */
  async leave(): Promise<void> {
    this.input.resolve();
    try {
      this.query?.close();
    } catch (error) {
      await this.kill();
      throw error;
    }
    if (!this.query) await this.kill();
    await this.exited;
    // Its exit ends what it left in its group as well (process.ts).
    await this.kill();
  }

  async abort(): Promise<void> {
    this.controller.abort();
    await Promise.all([this.leave(), this.kill()]);
  }

  async kill(): Promise<void> {
    await this.child?.stopGroup();
  }

  private async *noInput(): AsyncGenerator<never> {
    await this.input.promise;
  }
}

function inspectionOf(
  version: string | undefined,
  account: AccountInfo,
  rows: ModelInfo[],
  auth: ClaudeAuthLaunch,
): AgentInspection {
  const authenticated = matchesAccountSource(account, auth.apiKey);
  const label = account.email || account.organization;
  const models = rows.map((row) => {
    const id = auth.redactText(row.resolvedModel ?? row.value);
    const model = {
      id,
      displayName: auth.redactText(row.displayName),
      isDefault: false,
      efforts: auth.redact(row.supportedEffortLevels ?? []),
    };
    return [id, model] as const;
  });
  return {
    agent: AGENT,
    installed: true,
    version: version && auth.redactText(version),
    authenticated,
    account: auth.apiKey
      ? { label: 'API Key' }
      : authenticated && label
        ? { label, ...(account.subscriptionType && { plan: account.subscriptionType }) }
        : null,
    models: [...new Map(models).values()],
    ...(!authenticated && {
      error: {
        code: 'agent_not_authenticated',
        message: auth.apiKey
          ? 'Claude did not report the configured API key helper as its authentication source'
          : 'Run claude login on the device',
      },
    }),
  };
}

/** accountInfo describes credential selection. It never proves that a Messages request succeeded. */
function matchesAccountSource(account: AccountInfo, apiKey: boolean): boolean {
  const { apiProvider, apiKeySource, tokenSource, email, subscriptionType } = account;
  if (apiProvider && apiProvider !== 'firstParty') return false;
  const noToken = !tokenSource || tokenSource === 'none';
  if (apiKey) return apiKeySource === 'apiKeyHelper' && (noToken || tokenSource === 'apiKeyHelper');
  if (apiKeySource && apiKeySource !== 'none') return false;
  return tokenSource === 'claude.ai' || tokenSource === 'oauth' || Boolean(noToken && email && subscriptionType);
}

/** Which lists may be compared: the same claude, asked as the same login. A key is only kept as its digest. */
function loginOf({ version, account }: AgentInspection, options?: InspectOptions): string {
  const auth = options?.claudeAuth;
  const login =
    auth?.mode === 'api_key'
      ? createHash('sha256').update(auth.apiKey).digest('hex')
      : [account?.label, account?.plan].join('\n');
  return [version, auth?.mode ?? 'subscription', login].join('\n');
}

function aborted(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }));
}
