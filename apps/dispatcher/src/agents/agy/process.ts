// How every agy process is started: sessions, the inspection and its probe alike.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RecordProcess } from '../../orphans.ts';
import { agentEnvironment } from '../environment.ts';
import { StdioRpc, type StdioRpcHandlers } from '../stdio-rpc.ts';

/** A key of these makes agy bill by use instead of the user's plan, without a word; GEMINI_HOME moves its config. */
const DROPPED = ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_APPLICATION_CREDENTIALS', 'AGY_ADC_AUTH', 'GEMINI_HOME'];
const PROXY_VARIABLES = ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY'];

/** Skills that make an Agent work through the user's terminal panes: not for a session Vibench runs. */
const HIDDEN_SKILLS = ['herdr', 'herdr-coordinator'];

export interface AgyProcessOptions {
  /** `<Vibench home>/agy` (VibenchPaths.agy). */
  home: string;
  agentRoot?: string;
  /** An HTTP(S) proxy URL; `none` or unset: agy connects directly, whatever proxy the dispatcher has itself. */
  proxy?: string;
  record?: RecordProcess;
  /** Where the pkill and killall of the sessions are kept (kill-guard.ts); without it they are the system's. */
  stateDir?: string;
  /** Where the latest version is published; tests give their own. */
  releases?: string;
}

/** The environment of an agy process. inherited is for tests: the dispatcher's own, cleaned (environment.ts). */
export function agyEnvironment(
  proxy: string | undefined,
  inherited: Record<string, string | undefined>,
): Record<string, string | undefined> {
  const dropped = new Set([...DROPPED, ...PROXY_VARIABLES, ...PROXY_VARIABLES.map((name) => name.toLowerCase())]);
  const direct = proxy === undefined || proxy === 'none';
  return {
    ...Object.fromEntries(Object.entries(inherited).filter(([name]) => !dropped.has(name))),
    // agy replaces its own executable while it runs; the user's agy in a terminal still updates it.
    AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
    // Not signed in, it would open a browser on a Mac nobody may be at.
    BROWSER: '/usr/bin/false',
    ...(!direct && { HTTP_PROXY: proxy, HTTPS_PROXY: proxy }),
  };
}

/** Messages of agy go with jsonrpc; with its stdin closed it stores the conversation and exits by itself. */
export function startAgy(
  path: string,
  { proxy, record }: AgyProcessOptions,
  process: { args: string[]; cwd: string; env?: Record<string, string> },
  handlers: StdioRpcHandlers,
): StdioRpc {
  return new StdioRpc(
    {
      agent: 'agy',
      name: 'agy',
      command: path,
      args: ['acp', ...process.args],
      env: agyEnvironment(proxy, agentEnvironment(process.env)),
      cwd: process.cwd,
      jsonrpc: true,
      exitGraceMs: 2000,
      timeoutMs: 25_000,
      // A login hint may come between the messages.
      skipNonJson: true,
      record,
    },
    handlers,
  );
}

/** A directory for --add-dir that hides the skills: the user's own agy config stays as it is. */
export function hideSkills(home: string): string {
  const dir = join(home, '.agents');
  const file = join(dir, 'skills.json');
  const wanted = `${JSON.stringify({ exclude: HIDDEN_SKILLS }, null, 2)}\n`;
  if (!existsSync(file) || readFileSync(file, 'utf8') !== wanted) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, wanted);
  }
  return home;
}
