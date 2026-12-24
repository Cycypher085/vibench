// JSON-RPC over the stdin and stdout of an Agent process, one JSON value per line: the process group and its
// record, framing, and pairing responses with requests. What the messages mean is the driver's.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import type { AgentId, JsonObject } from '@vibench/protocol';
import { CommandError } from '../errors.ts';
import type { RecordProcess } from '../orphans.ts';
import { yielding } from './priority.ts';

/** A notification or request of the Agent whose JSON-RPC envelope has been checked. */
export type NativeMessage = JsonObject & { method: string; id?: string | number; params?: JsonObject };

export interface ProcessExit {
  code: number | null;
  signal: string | null;
  error?: { message: string; detail?: string };
}

export interface StdioRpcHandlers {
  message(message: NativeMessage): void;
  /** Once, after the whole process group is gone. */
  exit(exit: ProcessExit): void;
}

export interface StdioRpcOptions {
  agent: AgentId;
  /** What the Agent is called in error messages. */
  name: string;
  command: string;
  args: string[];
  /** The whole environment of the process, not additions to the dispatcher's. */
  env: Record<string, string | undefined>;
  cwd?: string;
  /** Frames carry `"jsonrpc":"2.0"`. */
  jsonrpc: boolean;
  /** How long a process whose stdin was closed gets to exit by itself before SIGTERM. */
  exitGraceMs: number;
  /** How long a process gets to be gone after SIGTERM, then after SIGKILL; 2 s each unless given. */
  signalWaitMs?: { term: number; kill: number };
  /** How long a request waits for its response, unless it says otherwise. */
  timeoutMs: number;
  /** A stdout line that is not JSON is counted and skipped; without it the line ends the process. */
  skipNonJson?: boolean;
  record?: RecordProcess;
}

export interface RequestOptions {
  signal?: AbortSignal;
  /** null: no deadline. */
  timeoutMs?: number | null;
  /**
   * The Agent's answer as it is read, before the line after it: a promise's callback runs only once every line
   * that came together has been handed over. Not called when the request ends any other way.
   */
  answered?: (outcome: { result: unknown } | { error: RpcError }) => void;
}

/** A request on its way: written once the process has its frame, response when it answers. */
export interface SentRequest {
  written: Promise<void>;
  response: Promise<unknown>;
}

export class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

/** What a driver uses of it; a test can stand in for the process. */
export type RpcConnection = Pick<
  StdioRpc,
  'pid' | 'open' | 'skippedLines' | 'request' | 'send' | 'notification' | 'respond' | 'close'
>;

interface Pending {
  answered?: RequestOptions['answered'];
  resolve(value: unknown): void;
  reject(error: Error): void;
  clear(): void;
}

const SIGNAL_WAIT_MS = { term: 2000, kill: 2000 };
const STDERR_KEPT = 64 * 1024;

export class StdioRpc {
  readonly pid: number;
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly done: Promise<void>;
  private readonly pending = new Map<number, Pending>();
  private seq = 0;
  private stderr = '';
  private failure?: Error;
  private ended = false;
  private closing?: Promise<void>;
  private fragments: Buffer[] = [];
  private bufferedBytes = 0;
  private skipped = 0;

  constructor(
    private readonly options: StdioRpcOptions,
    private readonly handlers: StdioRpcHandlers,
  ) {
    const { command, args, env, cwd, name } = options;
    // One step below the dispatcher, with the commands it runs. A separate process group lets stop kill tool
    // descendants, including after the root exits.
    this.child = spawn(...yielding(command, args, env.PATH), { stdio: 'pipe', detached: true, env: env as NodeJS.ProcessEnv, cwd });
    this.pid = this.child.pid ?? 0;
    // Recorded at once, sessions and probes alike: <state_dir>/agent-processes (orphans.ts).
    if (this.pid) options.record?.(this.pid, options.agent);
    const { promise, resolve } = Promise.withResolvers<void>();
    this.done = promise;
    this.child.once('error', (error) =>
      this.fail(
        (error as NodeJS.ErrnoException).code === 'ENOENT'
          ? new CommandError('agent_not_found', `${name} executable not found: ${command}`)
          : error,
      ),
    );
    // Descendants may inherit our pipes: waiting for close before killing them deadlocks.
    this.child.once('exit', () => void this.signalGroup('SIGKILL'));
    this.child.once('close', (code, signal) => void this.finish(code, signal).then(resolve));
    this.child.stdin.on('error', (error) => this.fail(error));
    this.child.stderr.on('data', (chunk: Buffer) => {
      this.stderr = (this.stderr + chunk.toString()).slice(-STDERR_KEPT);
    });
    this.child.stdout.on('data', (chunk: Buffer) => this.readChunk(chunk));
    this.child.stdout.on('error', (error) => this.fail(error));
    this.child.stdout.once('end', () => this.stdoutEnded());
  }

  /** Takes messages; false from the first sign of the end: closing, a failure, the exit. */
  get open(): boolean {
    return !this.ended && !this.closing;
  }

  /** Lines of stdout that were not JSON. Never their text: it can hold a login address. */
  get skippedLines(): number {
    return this.skipped;
  }

  request(method: string, params: JsonObject, options: RequestOptions = {}): Promise<unknown> {
    const { written, response } = this.send(method, params, options);
    // The response fails with the process; the write is only of use to whoever asks send for it.
    written.catch(() => {});
    return response;
  }

  send(
    method: string,
    params: JsonObject,
    { signal, timeoutMs = this.options.timeoutMs, answered }: RequestOptions = {},
  ): SentRequest {
    const { name } = this.options;
    if (!this.open) {
      const closed = Promise.reject(new CommandError('agent_disconnected', `${name} transport is closed`));
      closed.catch(() => {});
      return { written: closed, response: closed };
    }
    signal?.throwIfAborted();
    const id = ++this.seq;
    const response = new Promise<unknown>((resolve, reject) => {
      const giveUp = (why: string) => {
        this.pending.delete(id);
        clear();
        reject(new CommandError('agent_timeout', `${name} ${method} ${why}`));
      };
      const abort = () => giveUp('cancelled');
      const timer = timeoutMs === null ? undefined : setTimeout(() => giveUp('receipt timed out'), timeoutMs);
      const clear = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
      };
      this.pending.set(id, { answered, resolve, reject, clear });
      signal?.addEventListener('abort', abort, { once: true });
    });
    return { written: this.write({ id, method, params }), response };
  }

  notification(method: string, params?: JsonObject): void {
    // A broken stdin ends the process (its own error event): nobody waits for a notification.
    this.write({ method, ...(params && { params }) }).catch(() => {});
  }

  /** response.$error answers with a JSON-RPC error: a request we do not know never gets an invented success. */
  async respond(id: string | number, response: JsonObject): Promise<void> {
    if (!this.open)
      throw new CommandError('agent_disconnected', `${this.options.name} transport is closed`);
    await this.write(response.$error ? { id, error: response.$error } : { id, result: response });
  }

  close(): Promise<void> {
    return (this.closing ??= this.dispose().catch((error) => {
      this.closing = undefined;
      throw error;
    }));
  }

  private write(frame: JsonObject): Promise<void> {
    const line = `${JSON.stringify(this.options.jsonrpc ? { jsonrpc: '2.0', ...frame } : frame)}\n`;
    return new Promise((resolve, reject) => {
      this.child.stdin.write(line, (error) => (error ? reject(error) : resolve()));
    });
  }

  private readChunk(chunk: Buffer): void {
    // Delimited by LF bytes only. readline also splits on U+2028/U+2029, which are valid inside JSON
    // strings (including command output).
    let start = 0;
    while (start < chunk.length && !this.closing && !this.ended) {
      const end = chunk.indexOf(0x0a, start);
      const part = chunk.subarray(start, end === -1 ? chunk.length : end);
      this.fragments.push(part);
      this.bufferedBytes += part.length;
      if (end === -1) return;
      const frame = Buffer.concat(this.fragments, this.bufferedBytes);
      this.fragments = [];
      this.bufferedBytes = 0;
      // Decode only complete frames, preserving UTF-8 characters split across chunks.
      this.readFrame(frame);
      start = end + 1;
    }
  }

  private readFrame(frame: Buffer): void {
    const { name, skipNonJson } = this.options;
    let value: unknown;
    // Transport boundaries: distinguish decoding from downstream callback failures.
    // Do not include native parser text: it can quote private tool output.
    try {
      value = JSON.parse(frame.toString('utf8'));
    } catch {
      if (skipNonJson) this.skipped += 1;
      else this.fail(new Error(`Invalid ${name} JSONL frame (${frame.length} bytes)`));
      return;
    }
    try {
      this.receive(value);
    } catch (error) {
      this.fail(
        error instanceof CommandError
          ? error
          : new Error(`${name} message handler failed: ${error instanceof Error ? error.message : String(error)}`),
      );
    }
  }

  private receive(value: unknown): void {
    this.check(isObject(value), 'frame');
    if ('method' in value) {
      const { id, method, params } = value;
      this.check(isText(method) && !('result' in value) && !('error' in value), 'method envelope');
      this.check(id === undefined || isText(id) || Number.isSafeInteger(id), 'request id');
      this.check(params === undefined || isObject(params), 'params');
      this.handlers.message(value as NativeMessage);
      return;
    }
    const { id } = value;
    this.check(isText(id) || Number.isSafeInteger(id), 'response id');
    this.check('result' in value !== 'error' in value, 'result/error');
    const rejection = 'error' in value ? this.rpcError(value.error) : undefined;
    // Our request ids are numbers: a string id answers nothing we sent.
    if (typeof id !== 'number') return;
    const entry = this.pending.get(id);
    if (!entry) return;
    this.pending.delete(id);
    entry.clear();
    entry.answered?.(rejection ? { error: rejection } : { result: value.result });
    if (rejection) entry.reject(rejection);
    else entry.resolve(value.result);
  }

  private rpcError(error: unknown): RpcError {
    this.check(
      isObject(error) && Number.isSafeInteger(error.code) && typeof error.message === 'string',
      'error.code/message',
    );
    return new RpcError(error.code as number, error.message as string);
  }

  private check(condition: unknown, field: string): asserts condition {
    if (!condition)
      throw new CommandError('agent_protocol_error', `${this.options.name} JSON-RPC: incompatible ${field}`);
  }

  private stdoutEnded(): void {
    if (this.closing || this.ended) return;
    const { name } = this.options;
    this.fail(
      new Error(
        this.bufferedBytes
          ? `${name} stdout ended with incomplete JSONL frame (${this.bufferedBytes} bytes)`
          : `${name} stdout closed before process exit`,
      ),
    );
  }

  private rejectPending(error: Error): void {
    for (const entry of this.pending.values()) {
      entry.clear();
      entry.reject(error);
    }
    this.pending.clear();
  }

  private fail(error: Error): void {
    this.failure ??= error;
    this.rejectPending(error);
    void this.close().catch(() => {});
  }

  private async finish(code: number | null, signal: string | null): Promise<void> {
    const { name } = this.options;
    this.ended = true;
    this.rejectPending(new CommandError('agent_disconnected', `${name} process exited`));
    await this.signalGroup('SIGKILL');
    const message = this.failure?.message ?? (code ? `${name} exited (${code})` : undefined);
    this.handlers.exit({ code, signal, ...(message && { error: { message, detail: this.stderr || undefined } }) });
  }

  private async dispose(): Promise<void> {
    const { name, exitGraceMs, signalWaitMs = SIGNAL_WAIT_MS } = this.options;
    this.fragments = [];
    this.bufferedBytes = 0;
    this.rejectPending(new CommandError('agent_disconnected', `${name} transport is closing`));
    this.child.stdin.end();
    // Once it is gone nothing more is signalled: its group number may go to another program.
    if (exitGraceMs && (await this.doneWithin(exitGraceMs))) return;
    await this.signalGroup('SIGTERM');
    if (await this.doneWithin(signalWaitMs.term)) return;
    await this.signalGroup('SIGKILL');
    if (await this.doneWithin(signalWaitMs.kill)) return;
    throw new CommandError('agent_timeout', `${name} process did not exit; PID ownership retained`);
  }

  /** Whether the process is gone, and its exit reported, within ms. */
  private async doneWithin(ms: number): Promise<boolean> {
    const late = Promise.withResolvers<false>();
    const timer = setTimeout(() => late.resolve(false), ms);
    const gone = await Promise.race([this.done.then(() => true), late.promise]);
    clearTimeout(timer);
    return gone;
  }

  private async signalGroup(signal: 'SIGTERM' | 'SIGKILL'): Promise<void> {
    if (!this.pid) return;
    // kill is a subprocess so ESRCH is an exit status, without hiding unrelated JS errors.
    await Bun.spawn(['/bin/kill', `-${signal.slice(3)}`, '--', `-${this.pid}`], { stdout: 'ignore', stderr: 'ignore' })
      .exited;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}
