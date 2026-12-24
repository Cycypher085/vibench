import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import { devicePlatforms } from '../src/device-programs.ts';
import { startDispatcher } from '../src/dispatcher.ts';
import { Stack } from '../src/stack.ts';

vi.mock('../src/dispatcher.ts', () => ({ MODEL: '', buildDispatcher: vi.fn(), startDispatcher: vi.fn() }));

it('stack 的 Dispatcher 首次启动和重新启动沿用明确指定的 herdr session', async () => {
  vi.mocked(startDispatcher).mockReturnValue({ pid: 123, running: false } as ReturnType<typeof startDispatcher>);
  const stack = Object.assign(Object.create(Stack.prototype), {
    herdrSession: 'vb-accept-hd1', run: { root: '/tmp/isolated-stack' }, binary: '/binary',
    server: { url: 'http://localhost', secret: 'test' }, api: { waitForDevice: vi.fn() },
    log: vi.fn(), save: vi.fn(),
  });
  await stack.startDispatcher('normal');
  await stack.startDispatcher('logged-out');
  expect(vi.mocked(startDispatcher).mock.calls.map((call) => call[2].herdrSession)).toEqual([
    'vb-accept-hd1', 'vb-accept-hd1',
  ]);
});

it.each(['', '../default', 'has space', 'a'.repeat(65)])('不合法的命名 session %j 在创建环境前拒绝', async (herdrSession) => {
  await expect(Stack.start({ herdrSession })).rejects.toThrow('invalid --herdr-session');
});

it('--background-timeout 给 Server 的 VIBENCH_BACKGROUND_TIMEOUT_MINUTES；不给就用 Server 的默认', () => {
  const serverEnv = (backgroundTimeoutMinutes?: number) =>
    Object.assign(Object.create(Stack.prototype), { hosted: false, backgroundTimeoutMinutes }).serverEnv(0);
  expect(serverEnv(1)).toEqual({ VIBENCH_BACKGROUND_TIMEOUT_MINUTES: '1' });
  expect(serverEnv()).toEqual({});
});

it.each([0, 1.5, Number.NaN])('不合法的 --background-timeout %s 在创建环境前拒绝', async (backgroundTimeoutMinutes) => {
  await expect(Stack.start({ backgroundTimeoutMinutes })).rejects.toThrow('invalid --background-timeout');
});

it('--linux 编译出的程序目录给 Server 的 VIBENCH_DEVICE_BINARIES_DIR；不给就没有', () => {
  const serverEnv = (deviceBinaries?: string) =>
    Object.assign(Object.create(Stack.prototype), { hosted: false, deviceBinaries }).serverEnv(0);
  expect(serverEnv('/run/device-binaries')).toEqual({ VIBENCH_DEVICE_BINARIES_DIR: '/run/device-binaries' });
  expect(serverEnv()).toEqual({});
});

it('--linux 和 --intel-mac 说明要编译哪些平台的设备程序，可以一起给', () => {
  expect(devicePlatforms({})).toEqual([]);
  expect(devicePlatforms({ linux: 'arm64' })).toEqual(['linux-arm64']);
  expect(devicePlatforms({ intelMac: true })).toEqual(['darwin-x64']);
  expect(devicePlatforms({ linux: 'x64', intelMac: true })).toEqual(['linux-x64', 'darwin-x64']);
});

it.each(['', 'x86', 'linux-x64'])('不合法的 --linux %j 在创建环境前拒绝', async (linux) => {
  await expect(Stack.start({ linux })).rejects.toThrow('invalid --linux');
});

it('--idle-timeout 给 Server 的 VIBENCH_IDLE_TIMEOUT_MINUTES，0 是关闭；不给就用 Server 的默认', () => {
  const serverEnv = (idleTimeoutMinutes?: number) =>
    Object.assign(Object.create(Stack.prototype), { hosted: false, idleTimeoutMinutes }).serverEnv(0);
  expect(serverEnv(1)).toEqual({ VIBENCH_IDLE_TIMEOUT_MINUTES: '1' });
  expect(serverEnv(0)).toEqual({ VIBENCH_IDLE_TIMEOUT_MINUTES: '0' });
  expect(serverEnv()).toEqual({});
});

it.each([-1, 1.5, Number.NaN])('不合法的 --idle-timeout %s 在创建环境前拒绝', async (idleTimeoutMinutes) => {
  await expect(Stack.start({ idleTimeoutMinutes })).rejects.toThrow('invalid --idle-timeout');
});

it('--coordinator-limits 原样传给 Server，省略时采用 Server 的默认值', () => {
  const serverEnv = (coordinatorLimits?: string) =>
    Object.assign(Object.create(Stack.prototype), { hosted: false, coordinatorLimits }).serverEnv(0);
  const json = '{ "stallSilentMs": 90000, "questionRemindMs": 60000 }';
  expect(serverEnv(json)).toEqual({ VIBENCH_COORDINATOR_LIMITS: json });
  expect(serverEnv()).toEqual({});
});

it('stack up 在创建运行目录和启动 Server 前拒绝非法的 --coordinator-limits JSON', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-stack-limits-'));
  const stateFile = join(dir, 'stack.json');
  const logs = join(dir, 'logs');
  try {
    const script = resolve(import.meta.dirname, '../scripts/stack.ts');
    const result = spawnSync(process.execPath, [script, 'up', '--logs', logs, '--coordinator-limits', '{'], {
      env: { ...process.env, VIBENCH_STACK_STATE: stateFile },
      encoding: 'utf8',
      timeout: 2000,
    });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('invalid --coordinator-limits: expected JSON');
    expect(existsSync(stateFile)).toBe(false);
    expect(existsSync(logs)).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
