import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { vibenchPaths } from '@vibench/home';
import { isDefaultVibenchHome, legacyConfigPath } from './config.ts';
import { installSystemdService } from './systemd.ts';
const LABEL = 'com.vibench.dispatcher';
function xml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}
// bootoutTimeoutMs: how long a reload waits for the old job to go (10 seconds; tests give a stuck launchctl less).
// platform: the system it runs on, unless a test says another.
export interface ServiceInput { home: string; vibenchHome: string; executable: string; path: string; uid: number; bootoutTimeoutMs?: number; platform?: NodeJS.Platform }
/** Installs and (re)starts the background service: launchd's on macOS, systemd's on Linux. Returns what is left for the user to do, a line each. */
export async function installService(input: ServiceInput): Promise<string[]> {
  if ((input.platform ?? process.platform) === 'linux') return installSystemdService(input);
  await installLaunchAgent(input);
  return [];
}
// The plist has no --config: the service reads <Vibench home>/dispatcher.toml, found from the HOME (and, when
// not the default, VIBENCH_HOME) the plist sets. A config at the old location is moved there first.
// ProcessType, and VIBENCH_PROCESS_TYPE that tells the Dispatcher so (agents/priority.ts): as in the installed host's
// plists (apps/cli src/admin/launchd.ts). Without them the Dispatcher and its Agents run as background work.
async function installLaunchAgent(input: ServiceInput): Promise<void> {
  const paths = vibenchPaths(input.vibenchHome);
  const directory = join(input.home, 'Library/LaunchAgents'), logs = paths.logs;
  mkdirSync(directory, { recursive: true }); mkdirSync(input.vibenchHome, { recursive: true, mode: 0o700 }); mkdirSync(logs, { recursive: true, mode: 0o700 });
  moveLegacyConfig(input);
  const file = join(directory, LABEL + '.plist');
  const vibenchHome = isDefaultVibenchHome(input.vibenchHome, input.home) ? '' : `<key>VIBENCH_HOME</key><string>${xml(input.vibenchHome)}</string>`;
  const text = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${LABEL}</string>
<key>ProgramArguments</key><array><string>${xml(input.executable)}</string></array>
<key>ProcessType</key><string>Interactive</string>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
<key>ThrottleInterval</key><integer>10</integer>
<key>EnvironmentVariables</key><dict><key>HOME</key><string>${xml(input.home)}</string><key>PATH</key><string>${xml(input.path)}</string>${vibenchHome}<key>VIBENCH_PROCESS_TYPE</key><string>Interactive</string></dict>
<key>StandardOutPath</key><string>${xml(join(logs, 'dispatcher.stdout.log'))}</string>
<key>StandardErrorPath</key><string>${xml(join(logs, 'dispatcher.stderr.log'))}</string>
</dict></plist>
`;
  const changed = !existsSync(file) || readFileSync(file, 'utf8') !== text;
  const temp = file + '.' + process.pid; writeFileSync(temp, text, { mode: 0o600 }); renameSync(temp, file);
  const launchctl = Bun.which('launchctl', { PATH: input.path });
  if (!launchctl) throw new Error('launchctl not found in PATH');
  const target = `gui/${input.uid}/${LABEL}`;
  const run = (args: string[]) => Bun.spawnSync([launchctl, ...args], { env: { ...process.env, HOME: input.home, PATH: input.path }, timeout: 5000 });
  const checked = (args: string[]) => {
    const result = run(args);
    if (result.exitCode !== 0) throw new Error(`launchctl ${args[0]} failed: ${result.stderr.toString()}`);
  };
  const loaded = run(['print', target]).exitCode === 0;
  // kickstart alone does not reload a changed PATH/plist from disk.
  if (loaded && changed) {
    checked(['bootout', target]);
    // bootout acknowledges the request before a SIGTERMed KeepAlive job disappears.
    // bootstrap during that interval fails with macOS error 5.
    const deadline = performance.now() + (input.bootoutTimeoutMs ?? 10_000);
    while (true) {
      const status = run(['print', target]);
      if (status.exitCode === 113) break; // launchctl: service not found in this domain
      if (status.exitCode !== 0) throw new Error(`launchctl print failed: ${status.stderr.toString()}`);
      if (performance.now() >= deadline) throw new Error(`Timed out waiting for launchctl bootout: ${target}`);
      await Bun.sleep(100);
    }
  }
  if (!loaded || changed) checked(['bootstrap', `gui/${input.uid}`, file]);
  else checked(['kickstart', '-k', target]);
}

/**
 * A device paired before the Vibench home keeps its config at ~/.config/vibench/dispatcher.toml (plan D5).
 * Moved as it is (same bytes, same mode) when the default Vibench home has none; never into another home.
 */
function moveLegacyConfig(input: ServiceInput): void {
  const legacy = legacyConfigPath(input.home), target = vibenchPaths(input.vibenchHome).dispatcherToml;
  if (!isDefaultVibenchHome(input.vibenchHome, input.home) || existsSync(target) || !existsSync(legacy)) return;
  renameSync(legacy, target);
}
