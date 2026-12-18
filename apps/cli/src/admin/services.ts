// Starting and stopping the host's two services (spec 逻辑变动「launchd 任务」), and waiting until they
// are up: the Server answers /healthz and its browser entrance's /api/auth/me with 401; the host's own
// Dispatcher is online in the Server's server_status. The order is the rule: stop the Dispatcher before the
// Server (it waits for the Server to acknowledge its last events), start the Server before the Dispatcher.
import { existsSync, mkdirSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import type { AdminContext } from './context.ts';
import { readDispatcherToml, type Settings } from './config.ts';
import { resetRestart } from './launcher.ts';
import { adminPaths } from './home.ts';
import {
  APP_BUNDLE_ID,
  LABELS,
  plistContent,
  plistPath,
  removePlist,
  writePlist,
  type Launchctl,
  type PlistOptions,
  type ServiceName,
} from './launchd.ts';
import { serverStatus } from './owner.ts';

/** What the management commands do to a service; launchdServices in real life, processes in tests. */
export interface ServiceControl {
  /**
   * Registers the service (its plist), lets launchd load it at login, and starts it unless it runs. The plist
   * keeps the PATH it has unless `freshPath` (setup, `service enable`): then it takes the terminal's.
   * When `keepPlist` is true, the caller already wrote the target plist and it is loaded as-is.
   */
  start(service: ServiceName, options?: { freshPath?: boolean; keepPlist?: boolean }): Promise<void>;
  /** Stops it and waits until it has exited; throws when it does not in time. Not loaded is fine. */
  stop(service: ServiceName): Promise<void>;
  /** Loaded in launchd (running, or waiting to be restarted). */
  loaded(service: ServiceName): boolean;
  /** Stops it, and launchd no longer loads it at login (`service disable`, `uninstall`). */
  disable(service: ServiceName): Promise<void>;
}

/** How long stop waits for a service to exit (spec upgrade step 3). */
const STOP_TIMEOUT_MS = 20_000;

/**
 * The real thing: plists in ~/Library/LaunchAgents, launchctl in the gui/<uid> domain. The PATH in a plist is
 * the one setup took from the terminal; an existing plist keeps its PATH when it is rewritten.
 */
export function launchdServices(options: {
  home: string;
  osHome: string;
  launchctl: Launchctl;
  path: string;
}): ServiceControl {
  const { home, osHome, launchctl } = options;
  const plist = (service: ServiceName) => plistPath(osHome, LABELS[service]);
  return {
    start: async (service, { freshPath = false, keepPlist = false } = {}) => {
      const file = plist(service);
      if (!keepPlist) {
        const path = (!freshPath && plistPathValue(file)) || options.path;
        writePlist(file, servicePlist({ service, home, osHome, path }));
      }
      launchctl.enable(LABELS[service]);
      if (launchctl.print(LABELS[service])) return;
      // Started by someone: not an automatic restart, no back-off.
      resetRestart(home, service);
      // The plist's StandardOutPath is logs/launchd-<service>.log; install.sh makes no logs/.
      mkdirSync(join(home, 'logs'), { recursive: true, mode: 0o700 });
      launchctl.bootstrap(file);
    },
    stop: async (service) => {
      const { gone } = await launchctl.stop(LABELS[service], { timeoutMs: STOP_TIMEOUT_MS });
      if (!gone)
        throw new Error(
          `${service} ${STOP_TIMEOUT_MS / 1000} 秒内没有退出（launchctl print gui/${process.getuid!()}/${LABELS[service]}）`,
        );
    },
    loaded: (service) => launchctl.print(LABELS[service]) !== undefined,
    disable: async (service) => {
      const { gone } = await launchctl.stop(LABELS[service], { timeoutMs: STOP_TIMEOUT_MS });
      if (!gone) throw new Error(`${service} ${STOP_TIMEOUT_MS / 1000} 秒内没有退出`);
      launchctl.disable(LABELS[service]);
      removePlist(plist(service));
    },
  };
}

/** PATH in an existing plist (what setup snapshotted), read by plutil; undefined without one. */
export function plistPathValue(file: string): string | undefined {
  return plistValue(file, 'EnvironmentVariables.PATH');
}

/** The existing registration owns the grants. Never migrate a CLI registration on upgrade. */
export function servicePlist(options: Pick<PlistOptions, 'service' | 'home' | 'osHome' | 'path'>): string {
  if (options.service === 'server') return plistContent(options);
  const file = plistPath(options.osHome, LABELS.dispatcher);
  const app = join(adminPaths(options.home).app, 'Contents/MacOS/Vibench');
  if (!existsSync(app) || (existsSync(file) && plistValue(file, 'ProgramArguments.0') !== app))
    return plistContent(options);
  return plistContent({ ...options, program: [app, 'dispatcher'], associatedBundle: APP_BUNDLE_ID });
}

/** Reads ProgramArguments from a plist via plutil; undefined when missing or unreadable. */
export function plistProgramArguments(file: string): string[] | undefined {
  if (!existsSync(file)) return undefined;
  const result = Bun.spawnSync(['/usr/bin/plutil', '-extract', 'ProgramArguments', 'json', '-o', '-', file], {
    stdout: 'pipe',
    stderr: 'ignore',
  });
  if (result.exitCode !== 0) return undefined;
  try {
    const parsed = JSON.parse(result.stdout.toString());
    return Array.isArray(parsed) && parsed.every((item) => typeof item === 'string') ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function plistValue(file: string, key: string): string | undefined {
  if (!existsSync(file)) return undefined;
  const result = Bun.spawnSync(['/usr/bin/plutil', '-extract', key, 'raw', '-o', '-', file], {
    stdout: 'pipe',
    stderr: 'ignore',
  });
  const value = result.stdout.toString().trim();
  return result.exitCode === 0 && value ? value : undefined;
}

/**
 * The PATH to snapshot for the LaunchAgents: the terminal's, without what package managers add while they
 * run a script. launchd's own PATH has no Homebrew, mise or ~/.local/bin, where
 * claude, codex and portless are. The places Agents install to are in it even when they are not there yet: an Agent
 * installed after Vibench is then found without restarting the services.
 */
export function pathSnapshot(path: string | undefined, osHome: string): string {
  const dirs = (path ?? '')
    .split(':')
    .filter((dir) => dir.startsWith('/') && !dir.includes('/node_modules/') && !dir.endsWith('/node-gyp-bin'));
  dirs.push(join(osHome, '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin');
  dirs.push('/usr/bin', '/bin', '/usr/sbin', '/sbin');
  return [...new Set(dirs)].join(':');
}

/** Stops both, the Dispatcher first. */
export async function stopAll(services: ServiceControl): Promise<void> {
  await services.stop('dispatcher');
  await services.stop('server');
}

/** One HTTP GET to 127.0.0.1 (node:http: Bun's fetch goes through HTTP(S)_PROXY even there); its status, 0 when none. */
function httpStatus(port: number, path: string, timeoutMs = 2000): Promise<number> {
  return new Promise((resolve) => {
    const req = request({ host: '127.0.0.1', port, path, timeout: timeoutMs }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(0));
    req.end();
  });
}

/** The Server is up: /healthz on its port, and its browser entrance answers /api/auth/me with 401 (live's waitHealthy). */
export async function serverHealthy(settings: Settings): Promise<boolean> {
  const [health, me] = await Promise.all([
    httpStatus(settings.server.port, '/healthz'),
    httpStatus(settings.server.webPort, '/api/auth/me'),
  ]);
  return health >= 200 && health < 300 && me === 401;
}

/** Polls `check` every `pollMs` until it holds or `seconds` have passed. */
export async function waitFor(check: () => Promise<boolean>, seconds: number, pollMs = 250): Promise<boolean> {
  const deadline = Date.now() + seconds * 1000;
  for (;;) {
    if (await check().catch(() => false)) return true;
    if (Date.now() >= deadline) return false;
    await Bun.sleep(pollMs);
  }
}

/** The host's own Dispatcher, by dispatcher.toml's dispatcher_id: online in server_status. */
export async function dispatcherOnline(ctx: AdminContext): Promise<boolean> {
  const id = readDispatcherToml(ctx.paths.dispatcherToml)?.dispatcher_id;
  const status = await serverStatus(ctx.paths.relay, 1500);
  return status.devices.some(
    (device) => device.online && (typeof id === 'string' ? device.id === id : device.loopback),
  );
}

/** Whether the Dispatcher has been set up (paired): setup's step 3 wrote dispatcher.toml. */
export function dispatcherConfigured(ctx: AdminContext): boolean {
  return existsSync(ctx.paths.dispatcherToml);
}

/** logs/<service>.log, for messages. */
export function logOf(ctx: AdminContext, service: ServiceName): string {
  return join(ctx.paths.logs, `${service}.log`);
}
