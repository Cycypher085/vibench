// The background service on Linux: a systemd user unit that behaves like the launchd job of service.ts
// (kb/plans/2026-12-22-device-pack.md, L1). It always comes back, ten seconds later, which is also how a self-update
// starts the new program.
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { vibenchPaths } from '@vibench/home';
import { isDefaultVibenchHome } from './config.ts';
import type { ServiceInput } from './service.ts';

const UNIT = 'vibench-dispatcher.service';
/** Stopping waits for the sessions to end: systemd gives them 90 seconds before it kills. */
const RESTART_MS = 120_000;

/** A quoted value of a unit: % starts a specifier, \ an escape (systemd.syntax(7)). */
const quoted = (value: string) => `"${value.replaceAll('%', '%%').replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
/** The rest of the line as it is, but for specifiers. */
const plain = (value: string) => value.replaceAll('%', '%%');

/**
 * KillMode=process: stopping signals the Dispatcher alone. The Agents' process groups are its own to end, by its
 * records (orphans.ts), and what an Agent put in the background lives on, as under launchd. OOMPolicy=continue: a
 * build of an Agent that the kernel kills for its memory does not take the Dispatcher down (systemd before 243 does
 * not know the setting and leaves it out).
 */
function unitOf({ home, vibenchHome, executable, path }: ServiceInput): string {
  const { logs } = vibenchPaths(vibenchHome);
  const environment = {
    HOME: home,
    PATH: path,
    ...(isDefaultVibenchHome(vibenchHome, home) ? {} : { VIBENCH_HOME: vibenchHome }),
  };
  return `[Unit]
Description=Vibench Dispatcher

[Service]
Type=exec
ExecStart=${quoted(executable)}
${Object.entries(environment)
  .map(([name, value]) => `Environment=${quoted(`${name}=${value}`)}`)
  .join('\n')}
Restart=always
RestartSec=10
KillMode=process
OOMPolicy=continue
StandardOutput=append:${plain(join(logs, 'dispatcher.stdout.log'))}
StandardError=append:${plain(join(logs, 'dispatcher.stderr.log'))}

[Install]
WantedBy=default.target
`;
}

/** Installs and (re)starts the service. Returns what is left for the user to do, a line each. */
export async function installSystemdService(input: ServiceInput): Promise<string[]> {
  const run = runner(input);
  const asked = run('systemctl', ['--user', 'show-environment']);
  if (!asked.ok)
    throw new Error(
      `systemd does not run user services for this account: ${asked.error}\n` +
        'Log in as this user directly (over ssh, not with su or sudo) and try again. Without systemd, ' +
        `run ${input.executable} in the foreground or under another supervisor.`,
    );
  const directory = join(input.home, '.config/systemd/user');
  mkdirSync(directory, { recursive: true });
  mkdirSync(vibenchPaths(input.vibenchHome).logs, { recursive: true, mode: 0o700 });
  const file = join(directory, UNIT);
  const written = `${file}.${process.pid}`;
  writeFileSync(written, unitOf(input), { mode: 0o600 });
  renameSync(written, file);
  // Read again whether it changed or not: a run that was cut short after the rename has not done it. restart also
  // starts a service that does not run.
  for (const args of [['daemon-reload'], ['enable', UNIT], ['restart', UNIT]]) {
    const done = run('systemctl', ['--user', ...args]);
    if (!done.ok) throw new Error(`systemctl --user ${args.join(' ')} failed: ${done.error}`);
  }
  return linger(input.uid, run);
}

/** Lingering: the user's services run without a login, from the start of the machine. Not every system lets a user turn it on. */
function linger(uid: number, run: Run): string[] {
  const user = String(uid);
  if (run('loginctl', ['show-user', user, '--property=Linger', '--value']).output === 'yes') return [];
  const enabled = run('loginctl', ['--no-ask-password', 'enable-linger', user]);
  if (enabled.ok) return [];
  return [
    `系统不允许当前用户自己打开「退出登录后继续运行」（${enabled.error}）。`,
    `请让管理员运行：sudo loginctl enable-linger ${user}`,
    '不运行的话，这个用户退出登录后设备就会掉线，机器重启后也要等这个用户登录才会上线。',
  ];
}

type Run = (program: string, args: string[]) => { ok: boolean; output: string; error: string };

function runner({ home, path, uid }: ServiceInput): Run {
  // su leaves the variable out, though the user's systemd may well be running.
  const XDG_RUNTIME_DIR = process.env.XDG_RUNTIME_DIR || `/run/user/${uid}`;
  const env = { ...process.env, HOME: home, PATH: path, XDG_RUNTIME_DIR };
  return (program, args) => {
    const found = Bun.which(program, { PATH: path });
    if (!found) return { ok: false, output: '', error: `${program} is not installed` };
    const result = Bun.spawnSync([found, ...args], { env, stdin: 'ignore', timeout: RESTART_MS });
    const error = result.stderr.toString().trim() || `exit ${result.exitCode}`;
    return { ok: result.exitCode === 0, output: result.stdout.toString().trim(), error };
  };
}
