import { afterAll, test, expect } from 'bun:test';
import {
  mkdirSync,
  realpathSync,
  readFileSync,
  writeFileSync,
  existsSync,
  unlinkSync,
  symlinkSync,
  linkSync,
  chmodSync,
} from 'node:fs';
import { join } from 'node:path';
import { withCredentialLock } from '../../src/login.ts';
import { uninstall } from '../../src/admin/uninstall.ts';
import { scriptedIO } from '../../src/admin/io.ts';
import { tempDir } from '../support/run.ts';
import { installedHost } from './support/host.ts';
import { fixedSystem } from './support/context.ts';

const work = tempDir('uninstall-safe');
afterAll(() => work.remove());
let n = 0;
const host = (answers: string[] = []) =>
  installedHost(join(realpathSync.native(work.path), String(++n)), { running: false, answers });
const full = { yes: false, purgeData: false, full: true };
test('never follow a config or lock into the data being destroyed, even through a directory link', async () => {
  const { ctx } = await host(['uninstall']);
  const dir = join(ctx.osHome, 'custom');
  symlinkSync(ctx.paths.data, dir);
  ctx.env.VIBENCH_CONFIG_DIR = dir;
  const file = join(dir, 'credentials.json');
  writeFileSync(file, 'secret');
  await expect(uninstall(ctx, full)).rejects.toThrow('重叠');
  expect(readFileSync(file, 'utf8')).toBe('secret');
});
test('busy client lock survives. Retry removes both hosts and the lock only after selecting all logins', async () => {
  const { ctx, io } = await host(['y', 'uninstall']);
  const dir = join(ctx.osHome, 'custom');
  mkdirSync(dir);
  ctx.env.VIBENCH_CONFIG_DIR = dir;
  const file = join(dir, 'credentials.json');
  writeFileSync(file, '{"one":{"token":"secret"},"two":{"token":"hidden"}}');
  writeFileSync(join(dir, 'other'), 'untouched');
  await withCredentialLock(file, async () => {
    await expect(uninstall(ctx, full)).rejects.toThrow('正在登录');
    expect(existsSync(file + '.lock')).toBe(true);
    expect(existsSync(file)).toBe(true);
    expect(existsSync(ctx.paths.cli)).toBe(true);
    expect(io.stderr).toContain('已停');
  });
  ctx.io = scriptedIO(['y', 'uninstall']);
  await uninstall(ctx, full);
  expect(existsSync(file + '.lock')).toBe(false);
  expect(existsSync(file)).toBe(false);
  expect(readFileSync(join(dir, 'other'), 'utf8')).toBe('untouched');
});
test('TCC failure after PATH cleanup leaves signed app, preferences and executable for retry', async () => {
  const { ctx, io } = await host(['y', 'y', 'uninstall']);
  const command = '/usr/bin/tccutil reset All dev.vibench.host';
  const sign = () => ({
    signature: { identifier: 'dev.vibench.host', authority: 'test', teamId: 'abc' },
    unreadable: null,
    invalid: null,
  });
  const system = fixedSystem({ signature: sign });
  ctx.system = system;
  mkdirSync(ctx.paths.app);
  mkdirSync(join(ctx.osHome, '.agents'));
  const prefs = join(ctx.osHome, '.agents/coordinator.yaml');
  writeFileSync(prefs, 'preferences');
  const profile = join(ctx.osHome, '.zprofile');
  writeFileSync(profile, `# Vibench\nexport PATH="${ctx.home}/bin:$PATH"\n`);
  await expect(uninstall(ctx, full)).rejects.toThrow('隐私与安全性');
  expect(readFileSync(profile, 'utf8')).toBe('');
  expect(system.ran).toEqual([command]);
  expect(existsSync(prefs) && existsSync(ctx.paths.cli) && existsSync(ctx.paths.app)).toBe(true);
  expect(io.stderr).toContain('卸载失败');
  ctx.io = scriptedIO(['y', 'y', 'uninstall']);
  ctx.system = fixedSystem({ signature: sign, runs: { [command]: { code: 0 } } });
  await uninstall(ctx, full);
  expect(existsSync(prefs) || existsSync(ctx.home)).toBe(false);
});
test('denies a stale upgrade, direct record or probe, escapes control characters and does not log malformed config', async () => {
  const { ctx, io } = await host(['uninstall']);
  mkdirSync(ctx.paths.relay);
  const record = join(ctx.paths.relay, 'direct.json');
  writeFileSync(record, 'secret');
  writeFileSync(join(ctx.home, 'unknown\x1b[2J'), 'x');
  await uninstall(ctx, { ...full, dryRun: true });
  expect(io.stdout).toContain('转发目标');
  expect(io.stdout).not.toContain('\x1b');
  await expect(uninstall(ctx, full)).rejects.toThrow('direct off');
  unlinkSync(record);
  const original = ctx.launchctl.print;
  ctx.launchctl.print = (label) => (label.endsWith('probe') ? { state: 'running' } : undefined);
  await expect(uninstall(ctx, full)).rejects.toThrow('探测');
  ctx.launchctl.print = original;
  writeFileSync(ctx.paths.dispatcherToml, 'token = secret');
  await expect(uninstall(ctx, full)).rejects.toThrow('无法解析');
  expect(io.stdout + io.stderr).not.toContain('secret');
  expect(existsSync(ctx.paths.run)).toBe(false);
});
test('shared hardlinks, read-only profiles and opt-out choices stay intact', async () => {
  const { ctx, io } = await host(['uninstall']);
  const profile = join(ctx.osHome, '.zprofile');
  const block = `# Vibench\nexport PATH="${ctx.home}/bin:$PATH"\n`;
  writeFileSync(profile, block);
  linkSync(profile, join(ctx.osHome, 'second'));
  const bash = join(ctx.osHome, '.bash_profile');
  writeFileSync(bash, block);
  chmodSync(bash, 0o400);
  await uninstall(ctx, full);
  expect(readFileSync(profile, 'utf8')).toBe(block);
  expect(readFileSync(bash, 'utf8')).toBe(block);
  expect(io.stdout).toContain('需手动核对');
});
