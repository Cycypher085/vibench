// agent.inspect: the version and the models from agy's own commands, which leave no session behind.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentInspection } from '@vibench/protocol';
import { CommandError } from '../../errors.ts';
import { agentEnvironment } from '../environment.ts';
import { initialize, rpcFailure } from './handshake.ts';
import { modelDirectory, parseModels } from './models.ts';
import { agyEnvironment, startAgy, type AgyProcessOptions } from './process.ts';

const NOT_SIGNED_IN = { code: 'agent_not_authenticated', message: 'Run agy login on the device' } as const;

interface Ran {
  code: number | null;
  stdout: string;
}

export function notInstalled(message: string): AgentInspection {
  return {
    agent: 'agy',
    installed: false,
    authenticated: false,
    models: [],
    error: { code: 'agent_not_found', message },
  };
}

export async function inspectAgy(
  path: string,
  options: AgyProcessOptions,
  signal: AbortSignal,
): Promise<AgentInspection> {
  const [version, listed] = await Promise.all([
    run(path, ['--version'], options, signal),
    run(path, ['models'], options, signal),
  ]).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [undefined, undefined] as const;
    throw error;
  });
  if (!version || !listed) return notInstalled(`agy executable not found: ${path}`);
  const found = /\d+\.\d+\.\d+\S*/.exec(version.stdout)?.[0];
  const known = { agent: 'agy', installed: true, account: null, ...(found && { version: found }) } as const;
  if (listed.code === 0) {
    const models = modelDirectory(parseModels(listed.stdout));
    if (!models.length) throw new CommandError('agent_protocol_error', 'agy models lists no Gemini model');
    return { ...known, authenticated: true, models };
  }
  // Its text is for people and changes: whether it is the sign-in is asked the way a session finds out.
  if (await signedOut(path, options, signal))
    return { ...known, authenticated: false, models: [], error: NOT_SIGNED_IN };
  throw new CommandError('internal_error', `agy models failed (exit ${listed.code})`);
}

/** One command of agy to its end; in its own process group and recorded, as every Agent process. */
export async function run(
  path: string,
  args: string[],
  { proxy, record }: AgyProcessOptions,
  signal: AbortSignal,
  env?: Record<string, string>,
): Promise<Ran> {
  signal.throwIfAborted();
  const child = Bun.spawn([path, ...args], {
    env: agyEnvironment(proxy, agentEnvironment(env)),
    cwd: tmpdir(),
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'ignore',
    detached: true,
  });
  record?.(child.pid, 'agy');
  const end = () => endGroup(child.pid);
  signal.addEventListener('abort', end, { once: true });
  try {
    const [stdout, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
    signal.throwIfAborted();
    return { code, stdout };
  } finally {
    signal.removeEventListener('abort', end);
  }
}

/** A subprocess, so that a group already gone is an exit status and not an exception. */
function endGroup(pid: number): void {
  Bun.spawn(['/bin/kill', '-KILL', '--', `-${pid}`], { stdout: 'ignore', stderr: 'ignore' });
}

/** The sign-in is in the keychain, not under --gemini-dir: a temporary one keeps the probe's session out of the user's. */
async function signedOut(path: string, options: AgyProcessOptions, signal: AbortSignal): Promise<boolean> {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-agy-probe-'));
  const rpc = startAgy(
    path,
    options,
    { args: ['--gemini-dir', join(dir, 'gemini')], cwd: dir },
    {
      message: () => {},
      exit: () => {},
    },
  );
  try {
    await initialize(rpc, signal);
    await rpc.request('session/new', { cwd: dir, mcpServers: [] }, { signal });
    return false;
  } catch (error) {
    const failure = rpcFailure(error, 'session/new');
    if (failure instanceof CommandError && failure.code === 'agent_not_authenticated') return true;
    throw failure;
  } finally {
    await rpc.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
