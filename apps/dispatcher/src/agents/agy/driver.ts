import { existsSync, readFileSync, rmSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { agentDirectory, writeAgent, AGENT_NAME } from './agent-file.ts';
import { randomUUID } from 'node:crypto';
import { Usage, usageBuckets } from './usage.ts';
import type {
  AgentInspection,
  AgentUpdateReport,
  AgentVersionReport,
  JsonObject,
  ResumeHandle,
  SessionImage,
} from '@vibench/protocol';
import { CommandError } from '../../errors.ts';
import type { Logger } from '../../log.ts';
import {
  DriverStartError,
  type AgentDriver,
  type AgentSession,
  type EventListener,
  type OpenOptions,
} from '../interface.ts';
import { agentEnvironment } from '../environment.ts';
import { killGuard } from '../kill-guard.ts';
import { agentVersion, updateAgent, type CommandLine } from '../maintenance.ts';
import { assertMcpCredentials } from '../mcp.ts';
import { agyReleases } from '../releases.ts';
import { startRecorded } from '../run-command.ts';
import type { NativeMessage, ProcessExit, RpcConnection } from '../stdio-rpc.ts';
import { initialize, openSession } from './handshake.ts';
import { inspectAgy, notInstalled } from './inspect.ts';
import { agyEnvironment, hideSkills, startAgy, type AgyProcessOptions } from './process.ts';
import { Turns, type Prompt } from './turns.ts';
import { UpdateFilter } from './updates.ts';

/** How long a cancelled turn gets to end before an input waiting for it is given up, unsent. */
const CANCEL_WAIT_MS = 25_000;
type Wait = (ms: number, signal: AbortSignal) => Promise<void>;
type Custom = { file?: ReturnType<typeof writeAgent>; listed: Promise<void>; wait: Wait };
const EXECUTOR_ERROR = '⚠ agent executor error:';
export type StartAgy = (...args: Parameters<typeof startAgy>) => RpcConnection;

/** Google's Antigravity CLI over ACP (kb/notes/2026-11-19-agy-integration-guide.md). */
export class AgyDriver implements AgentDriver {
  private readonly usage = new Usage();
  readonly agent = 'agy' as const;
  /** Only the agent file lets us override the 180 s limit on session/new tools. */
  mcpCallLimitMs(options: OpenOptions) {
    return options.systemPrompt === undefined ? 180_000 : undefined;
  }
  extraOpenMs(options: OpenOptions) {
    return options.systemPrompt === undefined ? 0 : 46_000;
  }

  constructor(
    private readonly path: () => string | undefined,
    private readonly log: Logger,
    private readonly options: AgyProcessOptions,
    /** Tests only. */
    private readonly start: StartAgy = startAgy,
    private readonly queryUsage: typeof usageBuckets = usageBuckets,
    private readonly wait: Wait = (ms, signal) => delay(ms, undefined, { signal }),
  ) {
    if (options.agentRoot) rmSync(options.agentRoot, { recursive: true, force: true });
  }

  async inspect(signal: AbortSignal): Promise<AgentInspection> {
    const path = this.path();
    return path ? inspectAgy(path, this.options, signal) : notInstalled('agy was not found; set agy_path');
  }

  version(signal: AbortSignal): Promise<AgentVersionReport> {
    return agentVersion(this.commandLine(), signal);
  }

  /** AGY_CLI_DISABLE_AUTO_UPDATE is about its updates by itself: `agy update` goes on with it set. */
  update(signal: AbortSignal): Promise<AgentUpdateReport> {
    return updateAgent(this.commandLine(), signal);
  }

  private commandLine(): CommandLine {
    const { proxy, record, releases } = this.options;
    return {
      agent: this.agent,
      path: this.path(),
      start: startRecorded(this.agent, record),
      env: agyEnvironment(proxy, agentEnvironment()),
      latest: agyReleases(releases),
    };
  }

  /** What agy has no way to honour. */
  assertSupported(options: OpenOptions): void {
    const { permissions, builtinTools } = options;
    const custom =
      options.systemPrompt !== undefined &&
      options.mcpStrict === true &&
      ((builtinTools === 'none' && options.loadSettings === false) ||
        (builtinTools === 'read_bash' && options.loadSettings === true));
    const unsupported = [
      ...(permissions !== 'full' ? [`${permissions} permissions`] : []),
      ...(options.cli !== undefined ? ['cli'] : []),
      ...(custom
        ? []
        : [
            ...(builtinTools !== undefined && builtinTools !== 'all' ? [`builtinTools ${builtinTools}`] : []),
            ...(options.loadSettings === false ? ['loadSettings false'] : []),
            ...(options.mcpStrict ? ['mcpStrict'] : []),
            ...(options.systemPrompt !== undefined ? ['systemPrompt'] : []),
          ]),
    ];
    if (unsupported.length)
      throw new CommandError('capability_unavailable', `agy sessions cannot take ${unsupported.join(', ')}`);
  }

  create(options: OpenOptions, listener: EventListener): Promise<AgentSession> {
    return this.open(options, listener);
  }

  async resume(handle: ResumeHandle, options: OpenOptions, listener: EventListener): Promise<AgentSession> {
    if (handle.agent !== this.agent) throw new CommandError('invalid_command', 'resume agent mismatch');
    return this.open(options, listener, handle.agentSessionId);
  }

  private async open(options: OpenOptions, listener: EventListener, resumeId?: string): Promise<AgentSession> {
    this.assertSupported(options);
    assertMcpCredentials(options.mcpServers, options.env);
    const path = this.path();
    if (!path) throw new CommandError('agent_not_found', 'agy was not found; set agy_path');
    if (options.systemPrompt === undefined) return this.launch(path, options, listener, resumeId);
    const root = this.options.agentRoot;
    if (!root || !options.sessionId || !options.prepareMcp || !options.mcpServers?.length)
      throw new CommandError('mcp_not_connected', 'agy requires a registered MCP relay');
    const { names, listed } = await options.prepareMcp(options.env ?? {}, options.signal);
    const env = { ...options.env };
    for (const server of options.mcpServers) if (server.bearerTokenEnv) delete env[server.bearerTokenEnv];
    try {
      const file = resumeId === undefined ? writeAgent(root, options, names) : undefined;
      return await this.launch(path, { ...options, env, mcpServers: [] }, listener, resumeId, {
        file,
        listed,
        wait: this.wait,
      });
    } catch (error) {
      if (resumeId === undefined) rmSync(agentDirectory(root, options.sessionId), { recursive: true, force: true });
      throw error;
    }
  }

  private async launch(
    path: string,
    options: OpenOptions,
    listener: EventListener,
    resumeId?: string,
    custom?: Custom,
  ): Promise<AgentSession> {
    const env = { ...options.env, ...killGuard(agentEnvironment(options.env), this.log, this.options.stateDir) };
    const session = new AgySession(this.start, path, this.options, this.log, { ...options, env }, listener, custom, () =>
      this.usage.read(() => this.queryUsage(path, this.options, options.env)),
    );
    try {
      await session.open(resumeId);
      return session;
    } catch (error) {
      // A process whose exit cannot be confirmed stays owned by the SessionManager, which can stop it later.
      await session.stop().catch((cleanup) => {
        throw new DriverStartError(
          'spawn_failed',
          `agy initialization failed and cleanup was not confirmed: ${String(error)}`,
          String(cleanup),
          session,
        );
      });
      throw error;
    }
  }
}

/**
 * One `agy acp` process and its session. Inputs, interrupts and compactions go out one after another in the
 * order they came; an input after an interrupt waits until the cancelled turn is over, because agy would
 * cancel it as well.
 */
class AgySession implements AgentSession {
  private readonly pending = new Map<string, string | number>();
  private readonly rpc: RpcConnection;
  private readonly updates: UpdateFilter;
  private readonly turns: Turns;
  private sessionId?: string;
  private started = false;
  private closed = false;
  private stopping?: Promise<void>;
  /** Output that arrives before the session is open waits, so that started is the first event. */
  private buffered: NativeMessage[] = [];
  /** The end of the queue of inputs, interrupts and compactions. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    start: StartAgy,
    path: string,
    processes: AgyProcessOptions,
    private readonly log: Logger,
    private readonly options: OpenOptions,
    private readonly listener: EventListener,
    private readonly custom: Custom | undefined,
    private readonly usage: () => Promise<unknown[] | undefined>,
  ) {
    this.updates = new UpdateFilter(
      (update) =>
        this.report('session/update', {
          sessionId: this.sessionId,
          update:
            update.sessionUpdate === 'tool_call_update' || update.sessionUpdate === 'tool_call'
              ? { ...update, turnId: this.turns.id }
              : update,
        }),
      (line) => this.log.warn('agy retries an upstream error', { agentSessionId: this.sessionId, line }),
    );
    this.turns = new Turns(
      (method, params) => this.report(method, params),
      () => this.endOfText(),
    );
    this.rpc = start(
      path,
      processes,
      {
        args: [
          '--dangerously-skip-permissions',
          ...(!custom || custom.file ? ['--add-dir', hideSkills(processes.home)] : []),
          ...(custom?.file ? ['--add-dir', custom.file.dir, '--agent', AGENT_NAME] : []),
        ],
        cwd: options.cwd,
        env: options.env,
      },
      { message: (message) => this.receive(message), exit: (exit) => this.exited(exit) },
    );
    if (this.rpc.pid) this.listener({ type: 'spawned', pid: this.rpc.pid });
  }

  async open(resumeId?: string): Promise<void> {
    await initialize(this.rpc, this.options.signal, this.options.interactive !== false);
    const { sessionId, model } = await openSession(this.rpc, this.options, resumeId);
    if (this.custom) {
      await warmup(this.rpc, sessionId, this.custom, this.options.signal);
      this.custom.file?.remove();
      this.buffered = [];
      this.options.signal?.throwIfAborted();
    }
    if (this.closed) throw new CommandError('agent_disconnected', 'agy exited while opening');
    this.sessionId = sessionId;
    this.started = true;
    this.listener({
      type: 'started',
      agentSessionId: sessionId,
      cwd: this.options.cwd,
      model: model.model,
      // agy took the model by its whole ID, effort included. A model without efforts says none.
      ...(model.effort && { effort: model.effort }),
    });
    for (const message of this.buffered) this.receive(message);
    this.buffered = [];
  }

  send(text: string, images: SessionImage[] = [], inputId?: string): Promise<void> {
    return this.enqueue(async () => {
      await this.turnAway();
      const prompt = [{ type: 'text', text }, ...images.map(imageBlock)];
      await this.prompt(prompt, { inputId });
    });
  }

  compact(): Promise<void> {
    return this.enqueue(async () => {
      await this.turnAway();
      if (this.turns.active) throw new CommandError('invalid_command', 'agy turn is active');
      await this.prompt([{ type: 'text', text: '/compact' }], { compaction: true });
    });
  }

  interrupt(): Promise<void> {
    return this.enqueue(async () => {
      // Idle, nothing is sent: a cancel would end the commands the user had agy keep running.
      if (this.closed || this.stopping || !this.turns.active) return;
      this.turns.interrupted();
      this.cancelRequests('interrupted');
      this.rpc.notification('session/cancel', { sessionId: this.sessionId });
    });
  }

  async answer(requestId: string, response: JsonObject): Promise<void> {
    const id = this.pending.get(requestId);
    if (id === undefined) throw new CommandError('request_not_found', 'No pending agy question');
    await this.rpc.respond(id, response).catch((error) => {
      throw new CommandError('send_unknown', 'agy answer write was not confirmed: ' + String(error));
    });
    this.pending.delete(requestId);
  }
  private cancelRequests(reason: 'interrupted' | 'session_ended' | 'withdrawn') {
    for (const requestId of this.pending.keys()) {
      this.pending.delete(requestId);
      this.listener({ type: 'request_cancelled', requestId, reason });
    }
  }

  /** A turn of agy lasts until its background commands and subagents are done. */
  async stopTask(): Promise<void> {
    throw new CommandError('capability_unavailable', 'agy sessions have no background tasks to stop');
  }

  /** Concurrent stops share one close; a failed close keeps the process owned and may be retried. */
  stop(): Promise<void> {
    this.turns.abandon();
    return (this.stopping ??= this.rpc.close().catch((error) => {
      this.stopping = undefined;
      throw error;
    }));
  }

  private enqueue(step: () => Promise<void>): Promise<void> {
    const done = this.queue.then(step);
    // A failed one does not hold back those queued after it.
    this.queue = done.catch(() => {});
    return done;
  }

  /** Waits out a cancelled turn or a compaction. */
  private async turnAway(): Promise<void> {
    const over = this.turns.holding;
    if (over) {
      const late = Promise.withResolvers<never>();
      const timer = setTimeout(
        () =>
          late.reject(new CommandError('agent_timeout', 'The agy turn before has not ended; new input was not sent')),
        CANCEL_WAIT_MS,
      );
      await Promise.race([over, late.promise]).finally(() => clearTimeout(timer));
    }
    if (this.closed || this.stopping || !this.rpc.open)
      throw new CommandError('session_not_found', 'agy session is closed; input was not sent');
  }

  /**
   * Resolves once the frame is written. agy has no receipt of its own: the prompt returns only when its turn is
   * over, so its return ends the turn instead of answering the input.
   */
  private async prompt(prompt: JsonObject[], input: { inputId?: string; compaction?: boolean }): Promise<void> {
    if (!this.turns.active) this.updates.lastText = undefined;
    const sent: Prompt = this.turns.begin(input);
    const { written, response } = this.rpc.send(
      'session/prompt',
      { sessionId: this.sessionId, prompt },
      {
        timeoutMs: null,
        answered: (outcome) => {
          if ('error' in outcome) sent.failed({ code: outcome.error.code, message: outcome.error.message });
          else sent.returned(outcome.result);
        },
      },
    );
    // What the Agent answered is taken above; otherwise the process went, and exited says so.
    response.catch(() => {});
    await written.catch((error) => {
      throw new CommandError('send_unknown', `agy input write was not confirmed: ${String(error)}`);
    });
  }

  private receive(message: NativeMessage): void {
    if (this.closed) return;
    if (!this.started) {
      this.buffered.push(message);
      return;
    }
    if (message.id !== undefined) return this.request(message.id, message);
    if (message.method !== 'session/update' || message.params?.sessionId !== this.sessionId) return;
    this.updates.take((message.params?.update ?? {}) as JsonObject);
  }

  /**
   * The session has every permission, so agy asks for none. Should a later agy ask all the same, it is
   * allowed rather than left hanging; anything else it asks for is refused.
   */
  private request(id: string | number, { method, params }: NativeMessage): void {
    if (
      method === 'elicitation/create' &&
      params?.sessionId === this.sessionId &&
      params &&
      this.options.interactive !== false &&
      this.turns.active &&
      !this.turns.holding
    ) {
      this.updates.flush();
      const requestId = 'req_' + randomUUID();
      this.pending.set(requestId, id);
      this.listener({
        type: 'request',
        requestId,
        name: method,
        input: params,
        ...(typeof params.toolCallId === 'string' && { toolUseId: params.toolCallId }),
      });
      return;
    }
    const options = method === 'session/request_permission' && Array.isArray(params?.options) ? params.options : [];
    const allow = ['allow_once', 'allow_always'].flatMap((kind) =>
      options.filter((option) => option?.kind === kind),
    )[0];
    this.log.warn(allow ? 'agy asked for a permission; allowed' : 'agy made a request Vibench does not take', {
      method,
    });
    const answer = allow
      ? { outcome: { outcome: 'selected', optionId: allow.optionId } }
      : { $error: { code: -32601, message: `Method not found: ${method}` } };
    // A failed write ends the process, which is reported by itself.
    void this.rpc.respond(id, answer).catch(() => {});
  }

  /** agy ends a turn it could not go on with as any other; only its last words say so. */
  private endOfText(): string | undefined {
    this.updates.flush();
    const text = this.updates.lastText?.trim();
    return text?.startsWith(EXECUTOR_ERROR) ? text : undefined;
  }

  private report(method: string, params: JsonObject): void {
    if (method === 'vibench/turnEnded') {
      this.cancelRequests('withdrawn');
      void this.usage()
        .then((buckets) => {
          if (buckets?.length && !this.closed && !this.stopping) this.report('vibench/agyUsage', { buckets });
        })
        .catch(() => this.log.warn('agy usage unavailable'));
    }
    this.listener({ type: 'message', message: { method, params } });
  }

  private exited(exit: ProcessExit): void {
    if (this.closed) return;
    // What it had said goes out; the turn gets no end: the sessions package takes it up again after a resume.
    if (this.started) this.updates.flush();
    this.closed = true;
    this.cancelRequests('session_ended');
    this.turns.abandon();
    if (this.rpc.skippedLines) this.log.info('agy wrote lines that are not JSON', { lines: this.rpc.skippedLines });
    this.listener({
      type: 'exited',
      exitCode: exit.code,
      signal: exit.signal,
      ...(exit.error && { error: exit.error }),
    });
  }
}

/** Read when it is sent: an image that is not there fails the input before anything goes out. */
function imageBlock({ path, mime }: SessionImage): JsonObject {
  if (!existsSync(path)) throw new CommandError('path_not_found', `image does not exist: ${path}`);
  return { type: 'image', mimeType: mime, data: readFileSync(path).toString('base64') };
}

/** Never enters Turns. A fast answer still needs a successful tools/list from every server. */
async function warmup(rpc: RpcConnection, sessionId: string, { listed, wait }: Custom, signal?: AbortSignal) {
  const timers = new AbortController();
  const pause = (ms: number) => wait(ms, timers.signal);
  let answered = false;
  const response = rpc
    .request('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'Wait.' }] }, { signal, timeoutMs: null })
    .then(() => {
      answered = true;
    });
  const failed = response.then(() => new Promise<never>(() => {}));
  try {
    const connected = await Promise.race([listed.then(() => true), pause(10000).then(() => false), failed]);
    if (connected) await Promise.race([pause(300), failed]);
    if (!answered) rpc.notification('session/cancel', { sessionId });
    if (!connected) throw new CommandError('mcp_not_connected', 'agy did not fetch MCP tools');
    await Promise.race([
      response,
      pause(CANCEL_WAIT_MS).then(() => {
        throw new CommandError('agent_timeout', 'agy warmup did not finish');
      }),
    ]);
  } finally {
    timers.abort();
  }
}
