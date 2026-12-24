// agent.version and agent.update (v47), the same for every Agent: its driver says where its command line is, how its
// processes start and where its newest version is published. An update is the Agent's own `update` command; how each
// one behaves was tried on copies, kb/docs/claude-code-behavior.md「命令行的版本与更新」.
import { realpathSync, statSync } from 'node:fs';
import { delimiter, dirname } from 'node:path';
import type { AgentId, AgentUpdateReport, AgentVersionReport, ProtocolError } from '@vibench/protocol';
import { CommandError } from '../errors.ts';
import { outputTail, runCommand, type Ran, type StartCommand } from './run-command.ts';

/** What the driver of an Agent gives; everything of Claude's goes through its guard and proxy by `start` and `env`. */
export interface CommandLine {
  agent: AgentId;
  path: string | undefined;
  start: StartCommand;
  env: Record<string, string | undefined>;
  latest: LatestSource;
}

/** Where the newest version is published, and how it is read from there. */
export interface LatestSource {
  /** run: for what the address depends on, as another process of this Agent. */
  url(run: (command: string, args: string[]) => Promise<Ran>): Promise<string>;
  read(body: string): string | undefined;
}

/** Not Bun's fetch: it skips the proxy it is given when the dispatcher's own NO_PROXY matches the host. */
const CURL = '/usr/bin/curl';
/** -q first: the user's ~/.curlrc is not read. */
const CURL_ARGS = ['-q', '--silent', '--show-error', '--fail', '--max-time', '12', '--max-filesize', '1000000'];

const VERSION = /\d+\.\d+\.\d+[\w.+-]*/;
export const versionIn = (text: string): string | undefined => VERSION.exec(text)?.[0];

/** Installs nothing. Not installed: no process is started and nothing is asked. */
export async function agentVersion(line: CommandLine, signal: AbortSignal): Promise<AgentVersionReport> {
  const { agent } = line;
  const path = installed(line);
  if (!path) return { agent, current: null, latest: null };
  const [version, latest] = await Promise.all([
    run(line, path, ['--version'], signal),
    latestVersion(line, path, signal),
  ]);
  if (signal.aborted) throw new CommandError('agent_timeout', `${agent} version check cancelled`);
  const current = readVersion(version);
  if (!current) {
    const why = version.code === 0 ? 'printed no version' : `failed (${exitOf(version)})`;
    throw new CommandError('internal_error', `${agent} --version ${why}`, outputTail(version.output));
  }
  return { agent, current, ...latest };
}

export async function updateAgent(line: CommandLine, signal: AbortSignal): Promise<AgentUpdateReport> {
  const { agent } = line;
  const path = installed(line);
  if (!path) throw new CommandError('agent_not_found', `${agent} was not found`);
  const app = appWith(realpathSync(path));
  if (app) throw new CommandError('agent_update_unsupported', updatedBy(app, agent));
  const before = readVersion(await run(line, path, ['--version'], signal)) ?? null;
  const ran = await run(line, path, ['update'], signal);
  const output = outputTail(ran.output);
  if (signal.aborted) throw new CommandError('agent_timeout', `${agent} update was ended before it finished`, output);
  if (ran.code !== 0) throw new CommandError('agent_update_failed', `${agent} update failed (${exitOf(ran)})`, output);
  const after = readVersion(await run(line, path, ['--version'], signal));
  if (!after) throw new CommandError('agent_update_failed', `${agent} does not run after its update`, output);
  return { agent, before, after, output };
}

function installed({ path }: CommandLine): string | undefined {
  return path && statSync(path, { throwIfNoEntry: false })?.isFile() ? path : undefined;
}

/** Its own directory on PATH, for an updater that looks for it there; last, or a wrapper that runs the one PATH finds would find itself. */
function run(line: CommandLine, command: string, args: string[], signal: AbortSignal): Promise<Ran> {
  const env = { ...line.env, PATH: [line.env.PATH, dirname(command)].filter(Boolean).join(delimiter) };
  return runCommand(line.start, command, args, { env, signal });
}

const readVersion = (ran: Ran) => (ran.code === 0 ? versionIn(ran.stdout) : undefined);
const exitOf = (ran: Ran) => (ran.code === null ? 'ended by a signal' : `exit ${ran.code}`);

type Latest = { latest: string } | { latest: null; error: ProtocolError };

async function latestVersion(line: CommandLine, path: string, signal: AbortSignal): Promise<Latest> {
  const { agent, latest } = line;
  const realPath = realpathSync(path);
  const app = appWith(realPath);
  if (app) return unknown('agent_update_unsupported', updatedBy(app, agent));
  const manager = packageManager(realPath);
  if (manager)
    return unknown('agent_latest_unsupported', `${agent} is installed by ${manager}, which decides its version`);
  const ask = (command: string, args: string[]) => runCommand(line.start, command, args, { env: line.env, signal });
  const url = await latest.url(ask);
  const ran = await ask(CURL, [...CURL_ARGS, url]);
  const found = ran.code === 0 ? latest.read(ran.stdout) : undefined;
  if (found) return { latest: found };
  const why = ran.code === 0 ? 'the answer has no version' : outputTail(ran.output);
  return unknown(
    'agent_latest_unreachable',
    `could not read the latest ${agent} version from ${new URL(url).host}`,
    why,
  );
}

function unknown(code: string, message: string, detail?: string): Latest {
  return { latest: null, error: { code, message, ...(detail && { detail }) } };
}

/** The page reads the app's name from it (apps/web/src/lib/agent-versions.ts). */
const updatedBy = (app: string, agent: AgentId) => `${agent} comes with ${app}.app, which updates it`;

/**
 * The app that brought this command line and replaces it with its own updates, as ChatGPT does its codex. In Resources
 * only: Claude Code's installer wraps the program itself as claude.app/Contents/MacOS/claude, and that one updates itself.
 */
export function appWith(realPath: string): string | undefined {
  return /\/([^/]+)\.app\/Contents\/Resources\//.exec(realPath)?.[1];
}

/** Its version follows the package manager, not the Agent's own releases. */
export function packageManager(realPath: string): 'Homebrew' | 'npm' | undefined {
  if (/\/(?:Caskroom|Cellar)\//.test(realPath)) return 'Homebrew';
  if (realPath.includes('/node_modules/')) return 'npm';
  return undefined;
}
