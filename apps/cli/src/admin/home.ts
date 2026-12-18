// The Vibench home the management commands work on (spec C1, plan D3): an installed binary at
// <home>/bin/vibench manages <home>; anything else (source, a binary elsewhere) uses VIBENCH_HOME or
// ~/.vibench, and then the P1 guard keeps it out of the production home.
import { chmodSync, existsSync, mkdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { assertHomeAllowed, resolveVibenchHome, vibenchPaths, type VibenchPaths } from '@vibench/home';

export interface HomeSources {
  env: Readonly<Record<string, string | undefined>>;
  /** HOME of the account, for VIBENCH_HOME's `~/` and the default `~/.vibench`. */
  osHome: string;
  /** process.execPath: the binary itself when compiled, bun when run from source. */
  execPath: string;
  /** Only a compiled binary's place names a home (version.ts COMPILED). */
  compiled: boolean;
  /** The production home for the guard; defaults to the real one. Tests pass a temporary directory. */
  production?: string;
}

/** Where things live under an installed home: P1's layout plus what the installed version adds (spec 数据变动 1). */
export interface AdminPaths extends VibenchPaths {
  root: string;
  app: string;
  /** `config.toml`: the host's configuration, 0600. */
  config: string;
  /** `current`, `previous`: links to `versions/<version>`. */
  current: string;
  previous: string;
  versions: string;
  /** `current/release.json`, `current/build.json`. */
  release: string;
  build: string;
  run: string;
  /** `run/state.json`, `run/upgrade.json`, `run/vibench.lock`. */
  state: string;
  upgrade: string;
  lock: string;
  /** `run/restart/<server|dispatcher>`: the restart back-off of each service. */
  restart: string;
  /** `run/boot/<server|dispatcher>.json`: the last start of each service. */
  boot: string;
  backups: string;
  data: string;
  /** `data/vibench.sqlite` */
  database: string;
  relay: string;
}

/**
 * The home to manage. A compiled `vibench` whose real path is `<root>/bin/vibench` manages `<root>`:
 * it is the installed one, so the production home is allowed. Otherwise VIBENCH_HOME (or ~/.vibench)
 * under the guard. Throws with the reason.
 */
export function adminHome(sources: HomeSources): string {
  const own = sources.compiled ? installedRoot(sources.execPath) : undefined;
  if (own) return own;
  const root = resolveVibenchHome(sources.env, sources.osHome);
  assertHomeAllowed(root, false, sources.production);
  return root;
}

/** adminHome, and it must be an installed home: the install script made `current`. */
export function installedHome(sources: HomeSources): string {
  const root = adminHome(sources);
  if (!existsSync(join(root, 'current')))
    throw new Error(`这不是安装版的目录：${root} 下没有 current。先用安装脚本装好 Vibench，再运行管理命令。`);
  return root;
}

export function adminPaths(root: string): AdminPaths {
  const at = (...parts: string[]) => join(root, ...parts);
  return {
    ...vibenchPaths(root),
    root,
    app: at('Vibench.app'),
    config: at('config.toml'),
    current: at('current'),
    previous: at('previous'),
    versions: at('versions'),
    release: at('current', 'release.json'),
    build: at('current', 'build.json'),
    run: at('run'),
    state: at('run', 'state.json'),
    upgrade: at('run', 'upgrade.json'),
    lock: at('run', 'vibench.lock'),
    restart: at('run', 'restart'),
    boot: at('run', 'boot'),
    backups: at('backups'),
    data: at('data'),
    database: at('data', 'vibench.sqlite'),
    relay: at('relay'),
  };
}

/** The home is 0700 (plan D3): config.toml, the database and the Dispatcher's token are under it. */
export function ensureHomeDir(root: string): void {
  mkdirSync(root, { recursive: true, mode: 0o700 });
  chmodSync(root, 0o700);
}

/** `<root>` when the binary's real path is `<root>/bin/vibench`. */
function installedRoot(execPath: string): string | undefined {
  if (!existsSync(execPath)) return undefined;
  const real = realpathSync.native(execPath);
  if (basename(real) !== 'vibench' || basename(dirname(real)) !== 'bin') return undefined;
  return dirname(dirname(real));
}
