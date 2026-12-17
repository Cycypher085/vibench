import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { herdrTerminalFrameMessageSchema, type Command, type HerdrTerminalClosedMessage, type HerdrTerminalFrameMessage, type HerdrTerminalInput } from '@vibench/protocol';
import { CommandError } from '../errors.ts';
import { recordHerdrControl } from '../orphans.ts';
import { capturePaneSize } from './pane-size.ts';

export const TERMINAL_TIMING = { openMs: 5000, releaseMs: 2000, termMs: 2000, killMs: 2000 };
export interface HerdrTerminalOptions {
  herdrPath: string;
  herdrSession?: string;
  stateDir?: string;
  env?: Record<string, string | undefined>;
  terminalTiming?: Partial<typeof TERMINAL_TIMING>;
  captureSize?: typeof capturePaneSize;
  payload: Extract<Command, { name: 'herdr.terminal.open' }>['payload'];
  onFrame(frame: HerdrTerminalFrameMessage): unknown;
  onClosed(message: HerdrTerminalClosedMessage): unknown;
}

/** Owns one control process. No replay, input interpretation, or pane ownership decisions. */
export class HerdrTerminal {
  private child?: ChildProcessWithoutNullStreams;
  private closing?: Promise<void>;
  private opening?: Promise<void>;
  private ended = false;
  private closed = false;
  private first = false;
  private resolveFirst?: () => void;
  private rejectFirst?: (error: Error) => void;
  private done: Promise<void> = Promise.resolve();
  private forget?: () => void;
  private fragments: Buffer[] = [];
  private buffered = 0;
  private restoreSize?: () => Promise<void>;
  private closedReason?: string;
  private readonly timing;
  constructor(private readonly options: HerdrTerminalOptions) { this.timing = { ...TERMINAL_TIMING, ...options.terminalTiming }; }
  get pid(): number { return this.child?.pid ?? 0; }
  open(): Promise<void> { return this.opening ??= this.start(); }
  private async start(): Promise<void> {
    const { payload, herdrPath, herdrSession, stateDir } = this.options;
    const args = [...(herdrSession ? ['--session', herdrSession] : []), 'terminal', 'session', 'control', payload.paneId,
      ...(payload.cols !== undefined ? ['--cols', String(payload.cols)] : []),
      ...(payload.rows !== undefined ? ['--rows', String(payload.rows)] : []), ...(payload.takeover ? ['--takeover'] : [])];
    const env = Object.fromEntries(Object.entries(this.options.env ?? process.env).filter((entry): entry is [string, string] => !/^(HERDR_|VIBENCH_)/.test(entry[0]) && entry[1] !== undefined));
    const ready = new Promise<void>((resolve, reject) => { this.resolveFirst = resolve; this.rejectFirst = reject; });
    // A synchronous spawn/ownership failure can precede the await below.
    void ready.catch(() => {});
    const timer = setTimeout(() => this.fail('herdr control first frame timed out'), this.timing.openMs);
    try {
      if (this.closed) throw this.error('herdr control already closed');
      this.restoreSize = await (this.options.captureSize ?? capturePaneSize)(herdrPath, herdrSession, payload.paneId, env);
      if (this.closed) throw this.error('herdr control already closed');
      const child = this.child = spawn(herdrPath, args, { detached: true, stdio: 'pipe', env });
      this.done = new Promise<void>((resolve) => {
        child.once('error', (error) => this.fail(error.message));
        child.once('close', () => {
          this.ended = true;
          this.finish('exited');
          this.forget?.();
          resolve();
        });
      });
      child.stdin.on('error', (error) => this.fail(error.message));
      child.stdout.on('data', (chunk: Buffer) => this.readChunk(chunk));
      child.stderr.resume();
      if (stateDir && this.pid) this.forget = recordHerdrControl(stateDir, this.pid, [herdrPath, ...args].join(' '));
      await ready;
    } catch (error) {
      // Process/decoding errors are surfaced at this transport boundary, never as unhandled events.
      this.rejectFirst?.(this.error(error instanceof Error ? error.message : String(error)));
      await this.close();
      throw error instanceof CommandError ? error : this.error(String(error));
    } finally { clearTimeout(timer); }
  }
  private readChunk(chunk: Buffer): void {
    try {
      let start = 0;
      while (start < chunk.length && !this.closed) {
        const end = chunk.indexOf(10, start);
        const part = chunk.subarray(start, end < 0 ? chunk.length : end);
        this.fragments.push(part); this.buffered += part.length;
        if (end < 0) return;
        const line = Buffer.concat(this.fragments, this.buffered).toString('utf8');
        this.fragments = []; this.buffered = 0;
        const value = JSON.parse(line);
        if (value.type === 'terminal.closed' && typeof value.reason === 'string') this.finish(value.reason);
        else if (value.type === 'terminal.frame') {
          const { type: _, ...frame } = value;
          const message = herdrTerminalFrameMessageSchema.parse({ ...frame, kind: 'herdr.terminal.frame', streamId: this.options.payload.streamId });
          this.options.onFrame(message);
          this.first = true; this.resolveFirst?.();
        } else throw new Error('invalid herdr control message');
        start = end + 1;
      }
    } catch { this.fail('invalid herdr control stdout'); }
  }
  private error(reason: string): CommandError {
    return new CommandError(reason.includes('already has an attached client') ? 'herdr_terminal_busy' : 'herdr_terminal_failed', reason);
  }
  private finish(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    this.closedReason = reason;
    if (!this.first) this.rejectFirst?.(this.error(reason));
    this.options.onClosed({ kind: 'herdr.terminal.closed', streamId: this.options.payload.streamId, reason });
  }
  private fail(reason: string): void {
    this.rejectFirst?.(this.error(reason));
    this.finish('exited');
    void this.close().catch(() => {});
  }
  async write(inputs: HerdrTerminalInput[]): Promise<void> {
    if (!this.first || this.closed || this.closing || this.ended) throw this.error('herdr control is not live');
    // One write preserves the batch order even when another command is handled concurrently.
    await this.writeLines(inputs.map((input) => ({ ...input, type: `terminal.${input.type}` })));
  }
  private writeLines(inputs: object[]): Promise<void> {
    return new Promise((resolve, reject) => {
      this.child!.stdin.write(inputs.map((input) => JSON.stringify(input) + '\n').join(''), (error) => error ? reject(this.error(error.message)) : resolve());
    });
  }
  close(): Promise<void> { return this.closing ??= this.dispose(); }
  private async dispose(): Promise<void> {
    if (!this.child) { this.finish('exited'); return; }
    if (!this.ended && !this.child.stdin.destroyed && this.child.stdin.writable) {
      await this.writeLines([{ type: 'terminal.release' }]).catch(() => {});
      this.child.stdin.end();
    }
    await this.wait(this.timing.releaseMs);
    // Always signal the group: children may survive an already exited control process.
    await this.signalGroup('TERM');
    await this.wait(this.timing.termMs);
    await this.signalGroup('KILL');
    await this.wait(this.timing.killMs);
    if (!this.ended) throw this.error('herdr control did not exit; PID ownership retained');
    // The control has ended; a restore command that failed (or was killed with a shutdown) is a command error, not a crash.
    if (this.closedReason === 'detached')
      await this.restoreSize?.().catch((error: unknown) => { throw this.error(`could not restore the pane size: ${error instanceof Error ? error.message : String(error)}`); });
  }
  private async wait(ms: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([this.done, new Promise<void>((resolve) => { timer = setTimeout(resolve, ms); })]);
    clearTimeout(timer);
  }
  private async signalGroup(signal: string): Promise<void> {
    if (this.pid) await Bun.spawn(['/bin/kill', `-${signal}`, '--', `-${this.pid}`], { stdout: 'ignore', stderr: 'ignore' }).exited;
  }
}
