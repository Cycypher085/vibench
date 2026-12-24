// The dispatcher as it ships: the binary that `pnpm build` in apps/dispatcher compiles, started
// with its settings in the environment. The binary is copied into the run directory, so that a
// rebuild during the run cannot change it.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, chmodSync, lstatSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { resolveVibenchHome, vibenchPaths } from '@vibench/home';
import { claudeProxy } from './claude-proxy.ts';
import { type Child, E2E_DIR, type Run, childEnv } from './run.ts';
import { assertRunHome, runVibenchHome } from './vibench-home.ts';

const DISPATCHER_DIR = resolve(E2E_DIR, '..', 'dispatcher');

/** Legacy process-level fallback. P3 session selections supplied by the API take precedence. */
export const MODEL = process.env.VIBENCH_E2E_MODEL ?? 'claude-sonnet-5';

export function buildDispatcher(run: Run): string {
  const build = spawnSync('pnpm', ['build'], { cwd: DISPATCHER_DIR, env: childEnv({}), encoding: 'utf8' });
  writeFileSync(join(run.logDir, 'dispatcher-build.log'), `${build.stdout}${build.stderr}`);
  if (build.status !== 0) throw new Error(`pnpm build in apps/dispatcher failed:\n${build.stdout}${build.stderr}`);
  mkdirSync(join(run.root, 'bin'), { recursive: true });
  const binary = join(run.root, 'bin', 'vibench-dispatcher');
  copyFileSync(join(DISPATCHER_DIR, 'dist', 'vibench-dispatcher'), binary);
  return binary;
}

export interface DispatcherOptions {
  id: string;
  /** The device name the web shows. Defaults to the id. */
  name?: string;
  serverUrl: string;
  token: string;
  /** Defaults to MODEL; an empty string leaves the choice to claude. */
  model?: string;
  /** Explicit named herdr session for isolated verification only. */
  herdrSession?: string;
  /** Added to the environment, after the variables of the surrounding claude session are removed. */
  env?: Record<string, string>;
}

/**
 * Where the dispatcher with this id keeps the events the server has not acknowledged: in the run's
 * Vibench home, by id only, so that one started again with another server address finds them.
 */
export function stateDir(run: Pick<Run, 'root'>, id: string): string {
  return join(vibenchPaths(runVibenchHome(run)).dispatcher, id);
}

export function startDispatcher(run: Run, binary: string, options: DispatcherOptions): Child {
  const model = options.model ?? MODEL;
  const emptyConfig = join(run.root, 'empty.toml');
  // An empty config file, so that one in the user's home cannot interfere.
  writeFileSync(emptyConfig, '');
  const vibenchHome = runVibenchHome(run);
  const isolatedHome = join(run.root, 'agent-home');
  const hasCli = existsSync(vibenchPaths(vibenchHome).cli);
  const claudeWrapper = join(isolatedHome, 'claude');
  if (hasCli) {
    // Keep Claude's macOS login/keychain identity and user settings. Only the Dispatcher HOME is
    // isolated (git and ssh of the user stay out of the run). No credentials are copied.
    mkdirSync(isolatedHome, { recursive: true });
    const quotedHome = shellQuote(homedir());
    writeFileSync(
      claudeWrapper,
      `#!/bin/sh\nexport HOME=${quotedHome}\n${process.env.CLAUDE_CONFIG_DIR ? '' : `if [ "$CLAUDE_CONFIG_DIR" = ${quotedHome}/.claude ]; then unset CLAUDE_CONFIG_DIR; fi\n`}exec claude "$@"\n`,
    );
    chmodSync(claudeWrapper, 0o755);
    // codex keeps the isolated HOME, and so does a Chrome it starts. macOS looks for the default keychain
    // below HOME: without one, every such Chrome opens a "Keychain Not Found" dialog on the user's screen.
    linkUserDirectory(join(homedir(), 'Library', 'Keychains'), join(isolatedHome, 'Library', 'Keychains'));
  }
  const herdrWrapper =
    hasCli && options.herdrSession ? connectHerdrSession(isolatedHome, options.herdrSession) : undefined;
  const env = childEnv({
    VIBENCH_PERMISSION_PROBE: join(DISPATCHER_DIR, 'test/support/fake-permission-probe.ts'),
    VIBENCH_FAKE_PERMISSIONS: join(run.root, options.id + '-permissions.json'),
    VIBENCH_SERVER_URL: options.serverUrl,
    VIBENCH_DISPATCHER_TOKEN: options.token,
    VIBENCH_DISPATCHER_ID: options.id,
    VIBENCH_DISPATCHER_NAME: options.name ?? options.id,
    // Worktrees, attachments and the ssh directory follow from it; the Dispatcher reports it, so the
    // session note and the Reporter get this run's command line. Never ~/.vibench (P1).
    VIBENCH_HOME: vibenchHome,
    // A dispatcher of this run that is started again finds what it left there; the end of the run removes it.
    VIBENCH_STATE_DIR: stateDir(run, options.id),
    VIBENCH_DISPATCHER_CONFIG: emptyConfig,
    // Explicit: the Dispatcher's default is none, so pass the configured proxy.
    VIBENCH_CLAUDE_PROXY: claudeProxy(),
    VIBENCH_LOG_LEVEL: 'debug',
    // Retained for legacy snapshots without a model. P3 starts pass an explicit model.
    ...(model ? { ANTHROPIC_MODEL: model } : {}),
    // childEnv drops every VIBENCH_ variable; this one is meant to be set by whoever starts the
    // run (a Codex at another path, or a wrapper that injects faults), so it is passed on.
    ...(process.env.VIBENCH_CODEX_PATH ? { VIBENCH_CODEX_PATH: process.env.VIBENCH_CODEX_PATH } : {}),
    // The claude wrapper puts the user's HOME back for claude itself.
    ...(hasCli
      ? {
          HOME: isolatedHome,
          VIBENCH_CLAUDE_PATH: claudeWrapper,
          CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'),
        }
      : {}),
    ...options.env,
    ...(options.herdrSession ? { VIBENCH_HERDR: 'true', VIBENCH_HERDR_SESSION: options.herdrSession } : {}),
    ...(herdrWrapper ? { VIBENCH_HERDR_PATH: herdrWrapper } : {}),
    // Strict Codex-only runs must not even invoke Claude for hello's version probe.
    ...(process.env.VIBENCH_SKIP_CLAUDE_E2E === '1' ? { VIBENCH_CLAUDE_PATH: join(run.root, 'claude-disabled') } : {}),
  });
  // A caller's env must not move it out of the run either; resolved as the Dispatcher will.
  assertRunHome(run, resolveVibenchHome(env, env.HOME!));
  return run.spawn(options.id, binary, [], env);
}

/**
 * Connects the isolated HOME to the user's named herdr session (KI-105) and returns the herdr that the
 * Dispatcher is to run. herdr keeps the session in its config directory ($XDG_CONFIG_HOME, else
 * ~/.config), perhaps only after the stack has started; the Dispatcher looks for the socket below its
 * own HOME (<HOME>/.config/herdr/sessions/<name>/herdr.sock), so that directory is a link to the user's.
 * Removing the run directory removes only the link. Through the link the socket path is longer than a
 * Unix socket address may be: the Dispatcher (Bun) still connects, but the herdr command line it runs
 * to take over a terminal does not, so that one gets the user's HOME back, as claude does.
 */
function connectHerdrSession(isolatedHome: string, session: string): string {
  const sessions = join(isolatedHome, '.config', 'herdr', 'sessions');
  const herdrConfig = process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
  linkUserDirectory(join(herdrConfig, 'herdr', 'sessions', session), join(sessions, session));
  // The one the Dispatcher picks with the user's HOME: ~/.local/bin/herdr, else herdr on PATH.
  const installed = join(homedir(), '.local', 'bin', 'herdr');
  const wrapper = join(isolatedHome, 'herdr');
  writeFileSync(
    wrapper,
    `#!/bin/sh\nexport HOME=${shellQuote(homedir())}\nexec ${existsSync(installed) ? shellQuote(installed) : 'herdr'} "$@"\n`,
  );
  chmodSync(wrapper, 0o755);
  return wrapper;
}

/** Makes link, inside the run directory, point to a directory of the user's. A restarted Dispatcher finds it already there. */
function linkUserDirectory(target: string, link: string): void {
  mkdirSync(dirname(link), { recursive: true });
  if (!lstatSync(link, { throwIfNoEntry: false })) symlinkSync(target, link);
}

function shellQuote(value: string): string {
  return "'" + value.replaceAll("'", "'\\''") + "'";
}
