// One command to its end, for an Agent's own command line (`--version`, `update`) and what is asked on its behalf.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { tmpdir } from 'node:os';
import type { AgentId } from '@vibench/protocol';
import type { RecordProcess } from '../orphans.ts';
import { ProcessGroup } from './process-group.ts';

/** Kept of what a command printed while it runs; what is shown is cut from its end (outputTail). */
const KEPT_OUTPUT = 64 * 1024;
/** A daemon the command started may keep its output open after it exited: no longer than this is waited for the rest. */
const DRAIN_MS = 1000;

export type StartedCommand = ChildProcessWithoutNullStreams & { stopGroup(): Promise<void> };
/** Starts a process in a group of its own and records it. Claude's goes through its guard as well (claude/process.ts). */
export type StartCommand = (
  command: string,
  args: string[],
  options: { env: Record<string, string | undefined>; cwd: string },
) => StartedCommand;

export interface Ran {
  /** null: ended by a signal, the abort's included. */
  code: number | null;
  stdout: string;
  /** stdout and stderr as they came, the last KEPT_OUTPUT characters. */
  output: string;
}

export function startRecorded(agent: AgentId, record?: RecordProcess): StartCommand {
  return (command, args, options) => {
    const child = spawn(command, args, { ...options, detached: true, stdio: 'pipe' });
    if (child.pid) record?.(child.pid, agent);
    const group = new ProcessGroup(child.pid, agent);
    return Object.assign(child, { stopGroup: () => group.stop() });
  };
}

/**
 * Resolves also when the signal ended it: what it printed until then is the caller's to report. A group is only
 * ended by the abort: what an update leaves running on purpose (codex restarts its daemon) goes on.
 */
export async function runCommand(
  start: StartCommand,
  command: string,
  args: string[],
  { env, signal }: { env: Record<string, string | undefined>; signal: AbortSignal },
): Promise<Ran> {
  signal.throwIfAborted();
  const child = start(command, args, { env, cwd: tmpdir() });
  const ran: Ran = { code: null, stdout: '', output: '' };
  const keep = (chunk: string) => (ran.output = (ran.output + chunk).slice(-KEPT_OUTPUT));
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    ran.stdout += chunk;
    keep(chunk);
  });
  child.stderr.setEncoding('utf8').on('data', keep);
  // Nobody answers a question it asks; one that exits without reading is no failure.
  child.stdin.on('error', () => {}).end();
  const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
  const { promise: exited, resolve, reject } = Promise.withResolvers<number | null>();
  child.once('error', reject).once('exit', resolve);
  const end = () => void child.stopGroup().catch(reject);
  signal.addEventListener('abort', end, { once: true });
  try {
    ran.code = await exited;
    await atMost(DRAIN_MS, closed);
    return ran;
  } finally {
    signal.removeEventListener('abort', end);
    child.stdout.destroy();
    child.stderr.destroy();
  }
}

async function atMost(ms: number, done: Promise<void>): Promise<void> {
  const { promise: late, resolve } = Promise.withResolvers<void>();
  const timer = setTimeout(resolve, ms);
  await Promise.race([done, late]);
  clearTimeout(timer);
}

/** The most of a command's output that is passed on, in UTF-8 bytes (agent.update output and error detail). */
export const OUTPUT_TAIL_BYTES = 4096;

/** The end of what a command printed, as a terminal would have left it: no colours, a progress line in its last state. */
export function outputTail(output: string, limit = OUTPUT_TAIL_BYTES): string {
  const text = output
    .replace(/\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[ -/]*[0-~])/g, '')
    .split('\n')
    .map((line) => line.replace(/\r+$/, ''))
    .map((line) => line.slice(line.lastIndexOf('\r') + 1))
    .join('\n')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
    .trim();
  const bytes = Buffer.from(text);
  if (bytes.length <= limit) return bytes.toString();
  let start = bytes.length - limit;
  while ((bytes[start]! & 0xc0) === 0x80) start += 1;
  return bytes.subarray(start).toString();
}
