import { afterEach, expect, it } from 'bun:test';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ClaudeGuard } from '../src/agents/claude/guard.ts';
import { claudeEnvironment, validateClaudeProxy } from '../src/agents/claude/proxy.ts';

const homes: string[] = [];
afterEach(() => { for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true }); });
function setup() {
  const home = mkdtempSync(join(tmpdir(), 'vibench-halt-')); homes.push(home);
  return { home, path: join(home, '.halt.claude'), guard: new ClaudeGuard(home) };
}
it('allows only absence, preserves reasons, and treats directories and broken links as halted', async () => {
  for (const kind of ['text', 'empty', 'directory', 'link']) {
    const { guard, path } = setup();
    expect(() => guard.assertAllowed()).not.toThrow();
    if (kind === 'directory') mkdirSync(path);
    else if (kind === 'link') symlinkSync('/no-such-halt-target', path);
    else writeFileSync(path, kind === 'text' ? ' reason\n' : '');
    expect(() => guard.assertAllowed()).toThrow('Claude');
    await guard.refresh();
    expect(guard.snapshot.state).toBe('halted');
    if (kind === 'text') expect(guard.snapshot.reason).toBe(' reason\n');
    rmSync(path, { recursive: true, force: true });
    await guard.refresh();
    expect(guard.snapshot.state).toBe('clear');
    guard.close();
  }
});
it('blocks while termination is pending even if the file disappears, without restarting work', async () => {
  const { guard, path } = setup();
  const { promise, resolve } = Promise.withResolvers<void>();
  let stops = 0;
  guard.onHalt = () => { stops++; return promise; };
  writeFileSync(path, 'pause');
  const stopping = guard.refresh();
  expect(guard.snapshot.state).toBe('stopping');
  rmSync(path);
  expect(() => guard.assertAllowed()).toThrow();
  resolve(); await stopping; await guard.refresh();
  expect(guard.snapshot.state).toBe('clear');
  expect(stops).toBe(1);
  guard.close();
});
it('forces proxy precedence and rejects unsupported or empty endpoints', () => {
  const env = claudeEnvironment('http://127.0.0.1:7897', { PATH: '/bin', https_proxy: 'http://wrong', NO_PROXY: '*', all_proxy: 'socks5://wrong' });
  expect(env.HTTPS_PROXY).toBe('http://127.0.0.1:7897');
  expect(env.https_proxy).toBe(env.HTTPS_PROXY);
  expect(env.NO_PROXY).toBe(''); expect(env.no_proxy).toBe('');
  expect(env.all_proxy).toBe(''); expect(env.PATH).toBe('/bin');
  for (const value of ['', 'socks5://localhost:7898', 'localhost:7897']) expect(() => validateClaudeProxy(value)).toThrow();
  expect(validateClaudeProxy('https://proxy.example:443')).toBe('https://proxy.example:443');
});

it('lets only the hosts it is given past the proxy; without them NO_PROXY stays empty', () => {
  const proxy = 'http://127.0.0.1:7897';
  const inherited = { PATH: '/bin', NO_PROXY: '*', no_proxy: '*', all_proxy: 'socks5://wrong' };
  expect(claudeEnvironment(proxy, inherited, [])).toEqual(claudeEnvironment(proxy, inherited));
  expect(claudeEnvironment(proxy, inherited)).toMatchObject({ NO_PROXY: '', no_proxy: '' });
  const env = claudeEnvironment(proxy, inherited, ['127.0.0.1', 'mini.local']);
  expect(env).toMatchObject({
    NO_PROXY: '127.0.0.1,mini.local', no_proxy: '127.0.0.1,mini.local',
    HTTP_PROXY: proxy, HTTPS_PROXY: proxy, http_proxy: proxy, https_proxy: proxy, ALL_PROXY: '', all_proxy: '',
  });
});

it('puts the MCP hosts in NO_PROXY in all three places claude takes its environment from', async () => {
  const { SdkDriver } = await import('../src/agents/claude/sdk-driver.ts');
  const { FakeSdk } = await import('./support/fake-sdk.ts');
  const { createLogger } = await import('../src/log.ts');
  const { guard, home } = setup();
  const proxy = 'http://127.0.0.1:9999';
  const sdk = new FakeSdk();
  const driver = new SdkDriver(() => process.execPath, createLogger('error'), 'test', sdk.factory, guard, proxy);
  const session = await driver.create({
    cwd: home, permissions: 'full', planMode: false, env: { VIBENCH_MCP_TOKEN: 'credential' },
    mcpServers: [
      { name: 'coordinator', url: 'http://127.0.0.1:4620/mcp/crd_1/router', bearerTokenEnv: 'VIBENCH_MCP_TOKEN' },
      { name: 'again', url: 'http://127.0.0.1:4621/mcp' },
      { name: 'loopback6', url: 'http://[::1]:4620/mcp' },
      { name: 'server', url: 'https://mini.local:4630/mcp' },
    ],
  }, () => {});
  const hosts = '127.0.0.1,::1,mini.local';
  // 1. The process environment the SDK is given.
  expect(sdk.options?.env).toMatchObject({ NO_PROXY: hosts, no_proxy: hosts, HTTPS_PROXY: proxy });
  // 2. The settings env: claude would put an empty NO_PROXY back from it.
  expect(sdk.options?.settings).toMatchObject({ env: { NO_PROXY: hosts, no_proxy: hosts, https_proxy: proxy } });
  // 3. The environment the process is spawned with, whatever the SDK hands the spawn.
  const child = sdk.options!.spawnClaudeCodeProcess!({
    command: '/bin/sh', args: ['-c', 'printf "%s|%s|%s" "$NO_PROXY" "$no_proxy" "$HTTPS_PROXY"'], cwd: home,
    env: { PATH: '/usr/bin:/bin', NO_PROXY: '', no_proxy: '' }, signal: new AbortController().signal,
  });
  let printed = '';
  for await (const chunk of child.stdout) printed += chunk.toString();
  expect(printed).toBe(`${hosts}|${hosts}|${proxy}`);
  await session.stop();
  guard.close();
});

it('terminates the owned process group and blocks new spawns before query initialization', async () => {
  const { spawnClaude } = await import('../src/agents/claude/process.ts');
  const { guard, path } = setup();
  const child = spawnClaude('/bin/sh', ['-c', 'sleep 120 & wait'], {}, guard);
  child.stderr!.resume(); child.stdout!.resume();
  await Bun.sleep(50);
  writeFileSync(path, 'stop tools too');
  expect(() => spawnClaude('/bin/sh', ['-c', 'exit 0'], {}, guard)).toThrow();
  await guard.refresh();
  expect(guard.snapshot, guard.snapshot.reason).toMatchObject({ state: 'halted' });
  expect(Bun.spawnSync(['/bin/kill', '-0', '--', `-${child.pid}`], { stderr: 'ignore' }).exitCode).not.toBe(0);
  guard.close();
});

it('lets a group go once it is empty, without waiting for the exit event', async () => {
  const { spawnClaude } = await import('../src/agents/claude/process.ts');
  const { guard } = setup();
  const child = spawnClaude('/bin/sleep', ['120'], {}, guard);
  // Under load the event comes after the group was seen empty; here it does not come at all.
  child.removeAllListeners('exit');
  await child.stopGroup();
  expect(guard['resources'].size).toBe(0);
  guard.close();
});

it('observes atomic replacement and reason changes without allowing an existing file', async () => {
  const { renameSync, chmodSync } = await import('node:fs');
  const { guard, home, path } = setup();
  writeFileSync(join(home, 'pending'), 'first\n');
  renameSync(join(home, 'pending'), path);
  await guard.refresh();
  expect(guard.snapshot.reason).toBe('first\n');
  writeFileSync(join(home, 'pending'), 'second\n');
  renameSync(join(home, 'pending'), path);
  await guard.refresh();
  expect(guard.snapshot.reason).toBe('second\n');
  chmodSync(path, 0);
  try {
    await guard.refresh();
    expect(guard.snapshot.state).toBe('halted');
    expect(guard.snapshot.reason).toBe('无法读取');
  } finally { chmodSync(path, 0o600); guard.close(); }
});

it('escalates to SIGKILL when tools ignore SIGTERM', async () => {
  const { spawn } = await import('node:child_process');
  const { ProcessGroup } = await import('../src/agents/process-group.ts');
  const child = spawn('/bin/sh', ['-c', "trap '' TERM; echo ready; while :; do sleep 1; done"], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise(resolve => child.stdout!.once('data', resolve));
  const group = new ProcessGroup(child.pid, 'test', 50);
  await group.stop();
  expect(Bun.spawnSync(['/bin/kill', '-0', '--', `-${child.pid}`], { stderr: 'ignore' }).exitCode).not.toBe(0);
});

it('enforces the proxy in SDK env and settings, and blocks queued input and future queries on halt', async () => {
  const { SdkDriver } = await import('../src/agents/claude/sdk-driver.ts');
  const { FakeSdk } = await import('./support/fake-sdk.ts');
  const { createLogger } = await import('../src/log.ts');
  const { guard, home, path } = setup();
  const sdk = new FakeSdk();
  sdk.holdInterrupt = true;
  const driver = new SdkDriver(() => process.execPath, createLogger('error'), 'test', sdk.factory, guard, 'http://127.0.0.1:9999');
  const options = { cwd: home, permissions: 'full' as const, planMode: false };
  const session = await driver.create(options, () => {});
  expect(sdk.options?.env?.HTTPS_PROXY).toBe('http://127.0.0.1:9999');
  expect(sdk.options?.settings).toMatchObject({ env: { https_proxy: 'http://127.0.0.1:9999', NO_PROXY: '' } });
  guard.onHalt = () => session.stop();
  const interrupting = session.interrupt();
  const delivery = session.send('must not reach SDK').catch(error => error);
  writeFileSync(path, 'pause before release');
  sdk.interruptGate.resolve(); await interrupting;
  expect(await delivery).toMatchObject({ code: 'claude_halted' });
  expect(sdk.inputs).toHaveLength(0);
  await expect(driver.create(options, () => {})).rejects.toMatchObject({ code: 'claude_halted' });
  await expect(driver.inspect(new AbortController().signal)).rejects.toMatchObject({ code: 'claude_halted' });
  await guard.refresh(); guard.close();
});
