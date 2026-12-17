import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Command, HerdrTerminalInput, HerdrTerminalFrameMessage, HerdrTerminalClosedMessage, HerdrStateMessage, HerdrStatus } from '@vibench/protocol';
import { CommandError } from '../errors.ts';
import { HerdrTerminal, TERMINAL_TIMING, type HerdrTerminalOptions } from './terminal.ts';
import { normalize } from './normalize.ts';
import { HerdrError, request, subscribe, type HerdrSubscription, type Subscription } from './socket.ts';

const LIFECYCLE = [
  'pane.created', 'pane.closed', 'pane.exited', 'pane.agent_detected', 'pane.updated',
  'workspace.renamed', 'workspace.moved', 'workspace.reordered', 'workspace.closed', 'workspace.created',
  'tab.created', 'tab.closed', 'tab.renamed', 'tab.moved',
];
const DEFAULT_TIMING = { debounceMs: 250, pollMs: 30000, reconnectBaseMs: 1000, reconnectMaxMs: 30000, requestMs: 5000 };
type Timing = typeof DEFAULT_TIMING;
export interface HerdrBridgeOptions {
  home?: string;
  stateDir?: string;
  terminalTiming?: Partial<typeof TERMINAL_TIMING>;
  herdrPath?: string;
  herdrSession?: string;
  /** Isolated fake socket in tests; production derives it only from home and herdrSession. */
  socketPath?: string;
  env?: Record<string, string | undefined>;
  timing?: Partial<Timing>;
  /** Tests only: the native PTY capture and restore around each control. */
  captureSize?: HerdrTerminalOptions['captureSize'];
}

export function herdrSocketPath(home: string, session?: string): string {
  if (session !== undefined && !/^[A-Za-z0-9_-]{1,64}$/.test(session)) throw new Error('invalid herdr_session');
  return session ? join(home, '.config/herdr/sessions', session, 'herdr.sock') : join(home, '.config/herdr/herdr.sock');
}
function herdrEnvironment(env: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => !entry[0].startsWith('HERDR_') && entry[1] !== undefined));
}

/** Transport state only: events trigger a fresh snapshot; Server owns all business decisions. */
export class HerdrBridge {
  private readonly terminals = new Map<string, HerdrTerminal>();
  onFrame?: (frame: HerdrTerminalFrameMessage) => unknown;
  onClosed?: (message: HerdrTerminalClosedMessage) => unknown;
  onChange?: (state: HerdrStateMessage) => unknown;
  private current: HerdrStateMessage = {
    kind: 'herdr.state', status: { state: 'unavailable', reason: 'not_running' }, workspaces: [], tabs: [], agents: [],
  };
  private readonly timing: Timing;
  private readonly socketPath: string;
  private readonly env: Record<string, string>;
  private readonly home: string;
  private stopped = true;
  private controller?: AbortController;
  private global?: HerdrSubscription;
  private panes?: HerdrSubscription;
  private paneKey?: string;
  private debounce?: ReturnType<typeof setTimeout>;
  private poll?: ReturnType<typeof setInterval>;
  private retry?: ReturnType<typeof setTimeout>;
  private backoff: number;
  private refreshing = false;
  private admittingGeneration?: number;
  private dirty = false;
  private generation = 0;
  private versions: Omit<HerdrStatus, 'state'> = {};

  constructor(private readonly options: HerdrBridgeOptions = {}) {
    this.home = options.home ?? homedir();
    this.socketPath = options.socketPath ?? herdrSocketPath(this.home, options.herdrSession);
    this.env = herdrEnvironment(options.env ?? process.env);
    this.timing = { ...DEFAULT_TIMING, ...options.timing };
    this.backoff = this.timing.reconnectBaseMs;
  }
  get status(): HerdrStatus { return this.current.status; }
  get latest(): HerdrStateMessage { return this.current; }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    void this.admit();
  }
  async stop(): Promise<void> {
    this.stopped = true;
    this.release();
    clearTimeout(this.retry);
    await this.closeAll();
  }
  async open(payload: Extract<Command, { name: 'herdr.terminal.open' }>['payload']): Promise<void> {
    if (this.terminals.has(payload.streamId)) throw new CommandError('herdr_terminal_failed', 'herdr stream already exists');
    const defaultPath = join(this.home, '.local/bin/herdr');
    const path = this.options.herdrPath ?? (existsSync(defaultPath) ? defaultPath : Bun.which('herdr', { PATH: this.env.PATH ?? '' }));
    if (!path) throw new CommandError('herdr_terminal_failed', 'herdr executable not found');
    const terminal = new HerdrTerminal({ ...this.options, herdrPath: path, env: this.env, payload,
      onFrame: (frame) => this.onFrame?.(frame),
      onClosed: (message) => {
        this.onClosed?.(message);
        // Keep ownership until the process has ended, including busy and taken-over streams.
        void terminal.close().then(() => {
          if (this.terminals.get(payload.streamId) === terminal) this.terminals.delete(payload.streamId);
        }, () => {});
      },
    });
    this.terminals.set(payload.streamId, terminal);
    try { await terminal.open(); } catch (error) { await this.close(payload.streamId); throw error; }
  }
  async write(streamId: string, inputs: HerdrTerminalInput[]): Promise<void> {
    const terminal = this.terminals.get(streamId);
    if (!terminal) throw new CommandError('herdr_terminal_failed', 'herdr stream not found');
    await terminal.write(inputs);
  }
  async close(streamId: string): Promise<void> {
    const terminal = this.terminals.get(streamId);
    if (!terminal) return;
    // A failed close is this caller's to report, once; kept, it would fail every later closeAll and stop (KI-127).
    try { await terminal.close(); } finally { if (this.terminals.get(streamId) === terminal) this.terminals.delete(streamId); }
  }
  /** Waits for every control, also after one has failed, so stopping never leaves the others running. */
  async closeAll(): Promise<void> {
    const results = await Promise.allSettled([...this.terminals.keys()].map((id) => this.close(id)));
    const reasons = results.flatMap((result) => result.status === 'rejected' ? [result.reason] : []);
    if (reasons.length) throw new AggregateError(reasons, reasons.map(String).join('; '));
  }
  private release(): void {
    this.generation++;
    this.controller?.abort(); this.controller = undefined;
    this.global?.close(); this.global = undefined;
    this.panes?.close(); this.panes = undefined;
    this.paneKey = undefined;
    clearTimeout(this.debounce); clearInterval(this.poll);
    this.dirty = false;
  }
  private emit(state: HerdrStateMessage): void {
    if (this.stopped || JSON.stringify(state) === JSON.stringify(this.current)) return;
    this.current = state;
    this.onChange?.(state);
  }
  /** Admission and refresh are the top-level error boundaries for the bridge. */
  private async admit(): Promise<void> {
    const generation = this.generation;
    this.admittingGeneration = generation;
    const controller = new AbortController();
    this.controller = controller;
    try {
      this.versions = {};
      const defaultPath = join(this.home, '.local/bin/herdr');
      const path = this.options.herdrPath ?? (existsSync(defaultPath) ? defaultPath : Bun.which('herdr', { PATH: this.env.PATH ?? '' }));
      if (!path || !existsSync(path)) throw new HerdrError('not_installed', 'herdr executable not found');
      const version = await this.binaryVersion(path, controller.signal);
      if (!this.active(generation)) return;
      if (version) this.versions.binaryVersion = version;
      const ping = await this.request('ping', {}, controller.signal) as Record<string, unknown>;
      if (ping?.type !== 'pong' || typeof ping.version !== 'string' || !Number.isSafeInteger(ping.protocol))
        throw new HerdrError('unsupported', 'invalid herdr ping response');
      this.versions = { ...this.versions, serverVersion: ping.version, protocol: ping.protocol as number };
      // Probe snapshot support before subscribing, then resnapshot after both subscriptions to close the admission race.
      normalize(await this.request('session.snapshot', {}, controller.signal));
      if (!this.active(generation)) return;
      this.global = await this.subscription(LIFECYCLE.map((type) => ({ type })), generation, controller.signal);
      if (!this.active(generation)) { this.global.close(); return; }
      await this.readSnapshot(generation, controller.signal);
      if (!this.active(generation)) return;
      await this.readSnapshot(generation, controller.signal);
      if (!this.active(generation)) return;
      this.backoff = this.timing.reconnectBaseMs;
      this.poll = setInterval(() => this.schedule(true), this.timing.pollMs);
    } catch (error) {
      if (this.active(generation)) this.unavailable(error);
    } finally {
      if (this.admittingGeneration === generation) this.admittingGeneration = undefined;
      if (this.dirty && this.active(generation)) { this.dirty = false; this.schedule(); }
    }
  }
  private active(generation: number): boolean { return !this.stopped && this.generation === generation; }
  private request(method: string, params: object, signal: AbortSignal): Promise<unknown> {
    return request(this.socketPath, method, params, this.timing.requestMs, signal);
  }
  private async binaryVersion(path: string, signal: AbortSignal): Promise<string | undefined> {
    const proc = Bun.spawn([path, ...(this.options.herdrSession ? ['--session', this.options.herdrSession] : []), '--version'], {
      env: this.env, stdin: 'ignore', stdout: 'pipe', stderr: 'ignore',
    });
    const abort = () => proc.kill('SIGKILL');
    signal.addEventListener('abort', abort, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; abort(); }, this.timing.requestMs);
    const [output, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
    clearTimeout(timer); signal.removeEventListener('abort', abort);
    if (signal.aborted) throw new HerdrError('aborted', 'herdr --version cancelled');
    if (timedOut) throw new HerdrError('version_failed', 'herdr --version timed out');
    if (code !== 0) throw new HerdrError('version_failed', `herdr --version exited with ${code}`);
    return /^herdr\s+(\S+)\s*$/.exec(output.trim())?.[1];
  }
  private subscription(subscriptions: Subscription[], generation: number, signal: AbortSignal): Promise<HerdrSubscription> {
    return subscribe(this.socketPath, subscriptions, () => {
      if (this.active(generation)) this.schedule();
    }, (error) => {
      if (this.active(generation)) this.unavailable(error);
    }, this.timing.requestMs, signal);
  }
  private async syncPanes(snapshot: ReturnType<typeof normalize>, generation: number, signal: AbortSignal): Promise<void> {
    const ids = [...new Set(snapshot.agents.map((a) => a.paneId))].sort();
    const key = JSON.stringify(ids);
    if (this.paneKey === key) return;
    this.panes?.close(); this.panes = undefined; this.paneKey = undefined;
    if (ids.length) {
      const subscription = await this.subscription(ids.map((pane_id) => ({ type: 'pane.agent_status_changed', pane_id })), generation, signal);
      if (!this.active(generation)) { subscription.close(); return; }
      this.panes = subscription;
    }
    this.paneKey = key;
  }
  private async readSnapshot(generation: number, signal: AbortSignal): Promise<void> {
    // A pane can disappear between snapshot and subscription. Re-read in the same admission/refresh cycle.
    for (let attempt = 0; attempt < 3; attempt++) {
      const snapshot = normalize(await this.request('session.snapshot', {}, signal));
      if (!this.active(generation)) return;
      const result = await this.syncPanes(snapshot, generation, signal).then(() => undefined, (error: unknown) => error);
      if (!this.active(generation)) return;
      if (result !== undefined) {
        if (result instanceof HerdrError && /pane.*(not_found|not found)|not_found.*pane/.test(`${result.code} ${result.message}`) && attempt < 2) continue;
        throw result;
      }
      this.emit({ kind: 'herdr.state', status: { state: 'connected', ...this.versions }, ...snapshot });
      return;
    }
  }
  private schedule(immediate = false): void {
    if (this.admittingGeneration === this.generation) { this.dirty = true; return; }
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => { void this.refresh(); }, immediate ? 0 : this.timing.debounceMs);
  }
  private async refresh(): Promise<void> {
    if (this.stopped || !this.controller) return;
    if (this.refreshing) { this.dirty = true; return; }
    this.refreshing = true;
    const generation = this.generation;
    try {
      await this.readSnapshot(generation, this.controller.signal);
    } catch (error) {
      if (this.active(generation)) this.unavailable(error);
    } finally {
      this.refreshing = false;
      if (this.dirty && this.active(generation)) { this.dirty = false; this.schedule(); }
    }
  }
  private unavailable(error: unknown): void {
    this.release();
    const code = error instanceof HerdrError ? String(error.code) : '';
    const reason = ['not_installed', 'unsupported'].includes(code) ? code
      : ['unknown_method', 'method_not_found', 'invalid_params', '-32601', '-32602'].includes(code) || error instanceof TypeError ? 'unsupported'
      : ['not_running', 'disconnected', 'events_lost', 'timeout'].includes(code) ? 'not_running' : 'error';
    this.emit({ kind: 'herdr.state', status: { state: 'unavailable', reason, detail: String(error), ...this.versions }, workspaces: [], tabs: [], agents: [] });
    const wait = this.backoff;
    this.backoff = Math.min(this.backoff * 2, this.timing.reconnectMaxMs);
    this.retry = setTimeout(() => { if (!this.stopped) void this.admit(); }, wait);
  }
}
