// The background service on Linux: a systemd user unit (src/systemd.ts; kb/plans/2026-12-22-device-pack.md, L1).
// systemctl and loginctl are stand-ins that note their calls; install.test.ts has launchd's.
import { afterAll, afterEach, beforeAll, expect, it } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installService } from '../src/service.ts';

/** One pair of stand-ins for the file: every new executable costs a malware scan on its first run. */
let tools: string;
beforeAll(() => {
  tools = mkdtempSync(join(tmpdir(), 'vibench-systemd-'));
  const note = '#!/bin/sh\nprintf "%s %s\\n" "${0##*/}" "$*" >> "$HOME/calls"\n';
  const systemctl = `${note}[ -f "$HOME/no-manager" ] && { echo "Failed to connect to bus: No medium found" >&2; exit 1; }
[ "$XDG_RUNTIME_DIR" ] && printf '%s' "$XDG_RUNTIME_DIR" > "$HOME/runtime-dir"
if [ "$2" = restart ] && [ -f "$HOME/broken" ]; then echo "Job for vibench-dispatcher.service failed" >&2; exit 1; fi
exit 0
`;
  const loginctl = `${note}case "$1" in
  show-user) if [ -f "$HOME/lingers" ]; then echo yes; else echo no; fi ;;
  *) [ -f "$HOME/refused" ] && { echo "Could not enable linger: Access denied" >&2; exit 1; }; touch "$HOME/lingers" ;;
esac
`;
  writeFileSync(join(tools, 'systemctl'), systemctl, { mode: 0o755 });
  writeFileSync(join(tools, 'loginctl'), loginctl, { mode: 0o755 });
});
afterAll(() => rmSync(tools, { recursive: true, force: true }));

const homes: string[] = [];
afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});
function machine(name = '') {
  const home = mkdtempSync(join(tmpdir(), `vibench-linux${name}-`));
  homes.push(home);
  const root = join(home, '.vibench');
  const input = {
    home,
    vibenchHome: root,
    executable: join(root, 'bin/vibench-dispatcher'),
    path: `${tools}:/usr/bin:/bin`,
    uid: 1000,
    platform: 'linux' as const,
  };
  return {
    home,
    root,
    input,
    unit: () => readFileSync(join(home, '.config/systemd/user/vibench-dispatcher.service'), 'utf8'),
    /** The calls since the last time, one line each. */
    calls: () => {
      const file = join(home, 'calls');
      const lines = existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : [];
      rmSync(file, { force: true });
      return lines;
    },
  };
}

const STARTED = [
  'systemctl --user show-environment',
  'systemctl --user daemon-reload',
  'systemctl --user enable vibench-dispatcher.service',
  'systemctl --user restart vibench-dispatcher.service',
];

it('writes the unit, starts it now and at every start of the machine, and keeps it after logout', async () => {
  const { input, home, root, unit, calls } = machine();
  expect(await installService(input)).toEqual([]);
  expect(unit()).toBe(`[Unit]
Description=Vibench Dispatcher

[Service]
Type=exec
ExecStart="${root}/bin/vibench-dispatcher"
Environment="HOME=${home}"
Environment="PATH=${input.path}"
Restart=always
RestartSec=10
KillMode=process
OOMPolicy=continue
StandardOutput=append:${root}/logs/dispatcher.stdout.log
StandardError=append:${root}/logs/dispatcher.stderr.log

[Install]
WantedBy=default.target
`);
  expect(calls()).toEqual([...STARTED, 'loginctl show-user 1000 --property=Linger --value', 'loginctl --no-ask-password enable-linger 1000']);
  // append: does not make the directory.
  expect(statSync(join(root, 'logs')).mode & 0o777).toBe(0o700);
  expect(existsSync(join(home, 'Library'))).toBe(false);
});

it('installed again: the unit is read again and the service starts anew; lingering is not asked for twice', async () => {
  const { input, unit, calls } = machine();
  await installService(input);
  calls();
  await installService({ ...input, path: `${input.path}:/new-tools` });
  expect(unit()).toContain(':/new-tools"');
  expect(calls()).toEqual([...STARTED, 'loginctl show-user 1000 --property=Linger --value']);
});

it('a Vibench home of its own goes into the unit; the default one does not', async () => {
  const { input, home, unit } = machine();
  await installService(input);
  expect(unit()).not.toContain('VIBENCH_HOME');
  await installService({ ...input, vibenchHome: join(home, 'other') });
  expect(unit()).toContain(`Environment="VIBENCH_HOME=${home}/other"\n`);
  expect(unit()).toContain(`StandardError=append:${home}/other/logs/dispatcher.stderr.log\n`);
});

it("escapes what systemd reads in a value: %, \\ and quotes; spaces stay as they are", async () => {
  const { input, home, unit } = machine(` 100% "a" \\ $b`);
  await installService(input);
  const quoted = home.replaceAll('%', '%%').replaceAll('\\', '\\\\').replaceAll('"', '\\"');
  expect(unit()).toContain(`ExecStart="${quoted}/.vibench/bin/vibench-dispatcher"\n`);
  expect(unit()).toContain(`Environment="HOME=${quoted}"\n`);
  // The path after append: is not a quoted value: only % is special.
  expect(unit()).toContain(`StandardOutput=append:${home.replaceAll('%', '%%')}/.vibench/logs/dispatcher.stdout.log\n`);
});

it('a system that does not let the user linger: installed all the same, with the command for the administrator', async () => {
  const { input, home, calls } = machine();
  writeFileSync(join(home, 'refused'), '');
  const notes = await installService(input);
  expect(notes.join('\n')).toContain('sudo loginctl enable-linger 1000');
  expect(calls()).toContain('systemctl --user restart vibench-dispatcher.service');
});

it('no systemd user services: an error that says what to do, before anything is written', async () => {
  const { input, home } = machine();
  writeFileSync(join(home, 'no-manager'), '');
  await expect(installService(input)).rejects.toThrow(/systemd.*No medium found/s);
  await expect(installService({ ...input, path: '/usr/bin:/bin' })).rejects.toThrow('systemd');
  expect(existsSync(join(home, '.config'))).toBe(false);
});

it('a service that does not start is an error with what systemctl said', async () => {
  const { input, home } = machine();
  writeFileSync(join(home, 'broken'), '');
  await expect(installService(input)).rejects.toThrow('Job for vibench-dispatcher.service failed');
});

it("finds the user's systemd when the shell was not logged in directly (su): XDG_RUNTIME_DIR is filled in", async () => {
  const { input, home } = machine();
  const before = process.env.XDG_RUNTIME_DIR;
  const seen = () => readFileSync(join(home, 'runtime-dir'), 'utf8');
  try {
    delete process.env.XDG_RUNTIME_DIR;
    await installService(input);
    expect(seen()).toBe('/run/user/1000');
    process.env.XDG_RUNTIME_DIR = '/run/of-the-user';
    await installService(input);
    expect(seen()).toBe('/run/of-the-user');
  } finally {
    if (before === undefined) delete process.env.XDG_RUNTIME_DIR;
    else process.env.XDG_RUNTIME_DIR = before;
  }
});

