// `vibench status` (spec C4): what the installed host reports and the fixes it suggests when the Mac is not
// set up for unattended use : LaunchAgents missing, rewritten or
// disabled, tools missing from their PATH, no automatic login, sleep. Not restarting after a power cut is no
// problem (Atlas stays off on purpose). --json carries the top-level build deploy_all.sh reads.
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LABELS, plistContent, plistPath, writePlist } from '../../src/admin/launchd.ts';
import { pathSnapshot } from '../../src/admin/services.ts';
import { writeMarker } from '../../src/admin/state.ts';
import { hostStatus, renderStatus } from '../../src/admin/status.ts';
import { powerValue } from '../../src/admin/unattended.ts';
import { fixedSystem } from './support/context.ts';
import { installedHost } from './support/host.ts';
import { tempDir } from '../support/run.ts';

const work = tempDir('vb-status-');
afterAll(() => work.remove());
let count = 0;
const root = () => join(work.path, String(++count));

// pmset -g custom on a Mac mini: one section.
const DESKTOP = 'AC Power:\n Sleep On Power Button 1\n autorestart          0\n sleep                10\n';
const LAPTOP = 'Battery Power:\n sleep 1\n displaysleep 2\nAC Power:\n sleep 0\n displaysleep 10\n womp 1\n';

function unattendedMac(power: string, autoLogin: string | null) {
  return fixedSystem({
    outputs: {
      [`/bin/launchctl print-disabled gui/${process.getuid!()}`]:
        'disabled services = {\n\t"com.vibench.server" => enabled\n\t"com.vibench.dispatcher" => disabled\n}',
      '/usr/bin/pmset -g custom': power,
      '/usr/bin/defaults read /Library/Preferences/com.apple.loginwindow autoLoginUser': autoLogin,
    },
    username: 'someone',
  });
}

test('powerValue reads the AC section of a laptop and the only one of a desktop', () => {
  expect(powerValue(DESKTOP, 'autorestart')).toBe(0);
  expect(powerValue(DESKTOP, 'sleep')).toBe(10);
  expect(powerValue(LAPTOP, 'sleep')).toBe(0);
  expect(powerValue(LAPTOP, 'autorestart')).toBeNull();
  expect(powerValue(null, 'sleep')).toBeNull();
});

describe.concurrent('vibench status', () => {
  test('a running host: version, build, services, relay, devices; the fixes for a desktop Mac', async () => {
    const host = await installedHost(root(), { system: unattendedMac(DESKTOP, 'someone') });
    try {
      const { ctx } = host;
      // The Server's LaunchAgent as this version writes it, with a PATH that has git but no claude; the
      // Dispatcher's is not there.
      writePlist(
        plistPath(ctx.osHome, LABELS.server),
        plistContent({ service: 'server', home: ctx.home, osHome: ctx.osHome, path: '/usr/bin:/bin' }),
      );
      writePlist(
        plistPath(ctx.osHome, LABELS.dispatcher),
        plistContent({ service: 'dispatcher', home: ctx.home, osHome: ctx.osHome, path: '/usr/bin:/bin' }).replace(
          '<integer>15</integer>',
          '<integer>99</integer>',
        ),
      );
      mkdirSync(join(ctx.paths.backups, '20261113T120000.000Z-0.15.0'), { recursive: true });
      writeFileSync(
        join(ctx.paths.backups, '20261113T120000.000Z-0.15.0', 'backup.json'),
        '{"at":"2026-11-13T12:00:00.000Z"}',
      );
      mkdirSync(join(ctx.paths.data, 'failed-20261113T130000.000Z'), { recursive: true });
      const status = await hostStatus(ctx);
      expect(status).toMatchObject({ version: host.a.version, build: host.a.build, channel: 'local', previous: null });
      expect(status.services.server.loaded && status.services.dispatcher.loaded).toBe(true);
      expect(status.relay).toMatchObject({ membership: 'unjoined' });
      expect('error' in status.server ? status.server.error : status.server.devices).toEqual([
        expect.objectContaining({ id: 'dsp_host', online: true, loopback: true }),
      ]);
      expect(status.snapshot).toMatchObject({ at: '2026-11-13T12:00:00.000Z' });
      expect(status.storage.failed).toHaveLength(1);
      const problems = status.unattended.problems.join('\n');
      expect(problems).toContain('dispatcher 的 plist 和这个版本写的不一样：运行 vibench service restart dispatcher');
      expect(problems).toContain('dispatcher 被 launchctl disable 了');
      expect(problems).toContain('dispatcher 的 PATH 里没有 claude');
      expect(problems).not.toContain('server 的 PATH');
      // autorestart 0 on a desktop: not a problem, nothing about it.
      expect(problems).not.toContain('autorestart');
      expect(problems).not.toContain('停电');
      expect(problems).toContain('系统空闲 10 分钟后会睡眠：在终端运行 sudo pmset -a sleep 0');
      expect(problems).not.toContain('自动登录');
      const text = renderStatus(status);
      expect(text).toContain(`Vibench ${host.a.version}（local通道，构建 ${host.a.build.slice(0, 12)}）`);
      expect(text).toContain('中转：没有加入');
      expect(text).toContain('host（dsp_host，本机）：在线');
      expect(text).toContain('子设备入口：没有开');
      expect(text).toContain('要处理：');
      expect(JSON.parse(JSON.stringify(status)).build).toBe(host.a.build);

      // A device that is not ready, with the reasons as the Server sends them (DeviceReadiness).
      if ('error' in status.server) throw new Error(status.server.error);
      expect(text).toContain('局域网入口：没有开（vibench config set server.web_bind <IP>）');
      const lan = { host: '10.0.0.3', port: 4638, listening: true, error: null };
      status.server.listeners.lan = lan;
      expect(renderStatus(status)).toContain('局域网入口：监听 http://10.0.0.3:4638');
      status.server.listeners.lan = { ...lan, listening: false, error: 'EADDRNOTAVAIL' };
      expect(renderStatus(status)).toContain('局域网入口：没有监听上 10.0.0.3:4638（EADDRNOTAVAIL）');
      expect(status.permissionHolder).toBeNull();
      const holder = { name: 'Test Terminal', path: '/Terminal.app', bundleId: null };
      const local = {
        ...status.server.devices[0]!,
        permissions: {
          holder,
          screenLocked: false,
          checkedAt: 'now',
          items: [
            { id: 'accessibility', status: 'granted' },
            { id: 'screen_recording', status: 'not_determined' },
          ],
        },
      };
      const permissions = renderStatus({
        ...status,
        permissionHolder: holder,
        server: { ...status.server, devices: [local] },
      });
      expect(permissions).toContain('授权记在 Test Terminal 名下');
      expect(permissions).toContain('屏幕录制');
      const update = {
        current: '1.0.0',
        latest: { version: '1.1.0', notes: '', affectsPhone: true },
        checkedAt: 1000,
        error: '检查超时',
      };
      const report = renderStatus({ ...status, server: { ...status.server, update } });
      expect(report).toContain('1.1.0');
      expect(report).toContain('vibench upgrade');
      expect(report).toContain('检查超时');
      expect(report).toContain('1970-01-01');
      const blocked = renderStatus({
        ...status,
        server: {
          ...status.server,
          devices: [
            {
              id: 'dsp_mini',
              name: 'mini',
              online: true,
              loopback: false,
              version: '0.18.0',
              readiness: {
                state: 'blocked',
                reasons: [
                  { id: 'agent', message: '没有可用的 Agent' },
                  { id: 'git', message: '没有找到 git' },
                ],
              },
            },
          ],
        },
      });
      expect(blocked).toContain('mini（dsp_mini）：在线，0.18.0，blocked：没有可用的 Agent；没有找到 git');
      expect(blocked).not.toContain('[object Object]');
    } finally {
      await host.services.stopAll();
    }
  }, 30_000);

  test('a laptop, nothing registered, nothing running, an upgrade cut short', async () => {
    const host = await installedHost(root(), { running: false, system: unattendedMac(LAPTOP, null) });
    const { ctx } = host;
    writeMarker(ctx.paths, {
      kind: 'upgrade',
      from: host.a.version,
      to: '0.16.0-local.202611130002',
      previous: null,
      phase: 'switching',
      snapshot: null,
      snapshotMigrations: null,
      createdVersion: true,
      startedAt: '2026-11-13T12:00:00.000Z',
    });
    const status = await hostStatus(ctx);
    expect(status.services.server.loaded).toBe(false);
    expect('error' in status.server).toBe(true);
    expect(status.unattended.laptop).toBe(true);
    const problems = status.unattended.problems.join('\n');
    expect(problems).toContain('server 没有注册成后台服务：运行 vibench setup');
    expect(problems).not.toContain('停电');
    expect(problems).not.toContain('睡眠');
    expect(problems).toContain('没有开自动登录');
    const text = renderStatus(status);
    expect(text).toContain('在「switching」中断了：运行 vibench upgrade --recover');
    expect(text).toContain('server：没有运行');
    expect(text).toContain('设备：读不到');
  }, 30_000);

  test('a host set up for unattended use has nothing to fix', async () => {
    const host = await installedHost(root(), {
      system: fixedSystem({
        outputs: {
          [`/bin/launchctl print-disabled gui/${process.getuid!()}`]: 'disabled services = {\n}',
          // No autorestart line (it could not be read): still nothing to fix.
          '/usr/bin/pmset -g custom': 'AC Power:\n sleep 0\n',
          '/usr/bin/defaults read /Library/Preferences/com.apple.loginwindow autoLoginUser': 'someone',
        },
        username: 'someone',
      }),
    });
    try {
      const { ctx } = host;
      const path = pathSnapshot(process.env.PATH, ctx.osHome);
      for (const service of ['server', 'dispatcher'] as const)
        writePlist(
          plistPath(ctx.osHome, LABELS[service]),
          plistContent({ service, home: ctx.home, osHome: ctx.osHome, path }),
        );
      // claude on that PATH, or named in dispatcher.toml.
      writeFileSync(
        ctx.paths.dispatcherToml,
        `${await Bun.file(ctx.paths.dispatcherToml).text()}claude_path = "/opt/claude"\n`,
      );
      const status = await hostStatus(ctx);
      expect(status.unattended.problems).toEqual([]);
      expect(renderStatus(status)).toContain('无人值守的条件都满足。');
    } finally {
      await host.services.stopAll();
    }
  }, 30_000);
});
