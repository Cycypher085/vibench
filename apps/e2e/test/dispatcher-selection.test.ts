import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  chmodSync,
  rmSync,
  existsSync,
  readFileSync,
  realpathSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { vibenchPaths } from '@vibench/home';
import { type DispatcherOptions, startDispatcher } from '../src/dispatcher.ts';
import { Run } from '../src/run.ts';
import { runVibenchHome } from '../src/vibench-home.ts';

/** HOME of the test: the dev config the Claude proxy falls back to is read below it, never the user's own. */
let home: string;
const runs: string[] = [];

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'vibench-selection-home-'));
  vi.stubEnv('HOME', home);
  vi.stubEnv('VIBENCH_CLAUDE_PROXY', undefined);
  // herdr's config directory, where it keeps named sessions; never the user's own in these tests.
  vi.stubEnv('XDG_CONFIG_HOME', undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of [home, ...runs.splice(0)]) rmSync(dir, { recursive: true, force: true });
});
it('跳过 Claude 时连版本探测也不能启动真实 Claude', () => {
  const root = mkdtempSync(join(tmpdir(), 'vibench-no-claude-'));
  const spawn = vi.fn();
  try {
    vi.stubEnv('VIBENCH_SKIP_CLAUDE_E2E', '1');
    startDispatcher({ root, spawn } as unknown as Run, '/binary', {
      id: 'test',
      serverUrl: 'http://localhost',
      token: 'test',
      env: { VIBENCH_CLAUDE_PATH: '/real/claude' },
    });
    expect(spawn.mock.calls[0]![3].VIBENCH_CLAUDE_PATH).toBe(join(root, 'claude-disabled'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

/** The environment the dispatcher is started with. */
function dispatcherEnv(env?: DispatcherOptions['env']): Record<string, string> {
  const root = mkdtempSync(join(tmpdir(), 'vibench-codex-path-'));
  const spawn = vi.fn();
  try {
    startDispatcher({ root, spawn } as unknown as Run, '/binary', {
      id: 'test',
      serverUrl: 'http://localhost',
      token: 'test',
      env,
    });
    return spawn.mock.calls[0]![3];
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

it('外层设置的 VIBENCH_CODEX_PATH 显式传给 Dispatcher，其余 VIBENCH_ 变量仍然去掉', () => {
  vi.stubEnv('VIBENCH_CODEX_PATH', '/faults/codex-wrapper.mjs');
  vi.stubEnv('VIBENCH_SESSION', 'ses_outer');
  const env = dispatcherEnv();
  expect(env.VIBENCH_CODEX_PATH).toBe('/faults/codex-wrapper.mjs');
  expect(env.VIBENCH_SESSION).toBeUndefined();
});

it('外层没有设置时不传，Dispatcher 从 PATH 查找 codex', () => {
  vi.stubEnv('VIBENCH_CODEX_PATH', undefined);
  expect(dispatcherEnv()).not.toHaveProperty('VIBENCH_CODEX_PATH');
});

it('调用方明确给出的 VIBENCH_CODEX_PATH 优先于外层', () => {
  vi.stubEnv('VIBENCH_CODEX_PATH', '/outer/codex');
  expect(dispatcherEnv({ VIBENCH_CODEX_PATH: '/explicit/codex' }).VIBENCH_CODEX_PATH).toBe('/explicit/codex');
});

it('命名 herdr 验证显式启用桥，未指定时不继承外层开关', () => {
  vi.stubEnv('VIBENCH_HERDR', '1');
  vi.stubEnv('VIBENCH_HERDR_SESSION', 'outer');
  expect(dispatcherEnv()).not.toHaveProperty('VIBENCH_HERDR');
  expect(dispatcherEnv()).not.toHaveProperty('VIBENCH_HERDR_SESSION');
  const root = mkdtempSync(join(tmpdir(), 'vibench-herdr-selection-'));
  const spawn = vi.fn();
  try {
    startDispatcher({ root, spawn } as unknown as Run, '/binary', {
      id: 'test',
      serverUrl: 'http://localhost',
      token: 'test',
      herdrSession: 'vb-accept-hd1',
    });
    expect(spawn.mock.calls[0]![3].VIBENCH_HERDR).toBe('true');
    expect(spawn.mock.calls[0]![3].VIBENCH_HERDR_SESSION).toBe('vb-accept-hd1');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('Reporter uses the run CLI under an isolated home, retaining the explicit Claude configuration', () => {
  const root = mkdtempSync(join(tmpdir(), 'vibench-reporter-home-'));
  const spawn = vi.fn();
  try {
    const cli = vibenchPaths(runVibenchHome({ root })).cli;
    mkdirSync(dirname(cli), { recursive: true });
    writeFileSync(cli, 'fixture');
    startDispatcher({ root, spawn } as unknown as Run, '/binary', {
      id: 'test',
      serverUrl: 'http://localhost',
      token: 'test',
      env: { CLAUDE_CONFIG_DIR: '/isolated-noauth' },
    });
    expect(spawn.mock.calls[0]![3].HOME).toBe(join(root, 'agent-home'));
    expect(spawn.mock.calls[0]![3].VIBENCH_HOME).toBe(join(root, 'vibench-home'));
    expect(spawn.mock.calls[0]![3].CLAUDE_CONFIG_DIR).toBe('/isolated-noauth');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('Claude 包装器恢复默认认证环境，同时保留未登录测试的配置目录', () => {
  const root = mkdtempSync(join(tmpdir(), 'vibench-claude-auth-'));
  const spawn = vi.fn();
  try {
    vi.stubEnv('CLAUDE_CONFIG_DIR', undefined);
    const cli = vibenchPaths(runVibenchHome({ root })).cli;
    mkdirSync(dirname(cli), { recursive: true });
    writeFileSync(cli, 'fixture');
    const fake = join(root, 'claude');
    writeFileSync(fake, '#!/bin/sh\nprintf "%s\\n%s\\n" "$HOME" "${CLAUDE_CONFIG_DIR-unset}"\n');
    chmodSync(fake, 0o755);
    startDispatcher({ root, spawn } as unknown as Run, '/binary', {
      id: 'test',
      serverUrl: 'http://localhost',
      token: 'test',
    });
    const env = { ...spawn.mock.calls[0]![3], PATH: root };
    const wrapper = join(root, 'agent-home', 'claude');
    expect(execFileSync(wrapper, [], { env, encoding: 'utf8' })).toBe(`${homedir()}\nunset\n`);
    expect(execFileSync(wrapper, [], { env: { ...env, CLAUDE_CONFIG_DIR: '/noauth' }, encoding: 'utf8' })).toBe(
      `${homedir()}\n/noauth\n`,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

/** Starts the dispatcher of a fake run in a fresh directory; returns the directory and the environment it got. */
function startIn(
  options: Pick<DispatcherOptions, 'env'> = {},
  spawn = vi.fn(),
): { root: string; env: Record<string, string> } {
  const root = mkdtempSync(join(tmpdir(), 'vibench-run-home-'));
  runs.push(root);
  startDispatcher({ root, spawn } as unknown as Run, '/binary', {
    id: 'test',
    serverUrl: 'http://localhost',
    token: 'test',
    ...options,
  });
  return { root, env: spawn.mock.calls[0]![3] };
}

/** The dev Dispatcher's config, below the test's HOME. */
function writeDevConfig(text: string): void {
  mkdirSync(join(home, '.vibench.dev'), { recursive: true });
  writeFileSync(join(home, '.vibench.dev', 'dispatcher.toml'), text);
}

it('VIBENCH_HOME 是运行目录下的 vibench-home，没有命令行时也设；附件、worktree 不另给，state_dir 在它下面按设备 id 分', () => {
  const { root, env } = startIn();
  expect(env.VIBENCH_HOME).toBe(join(root, 'vibench-home'));
  expect(env).not.toHaveProperty('VIBENCH_WORKTREE_ROOT');
  expect(env).not.toHaveProperty('VIBENCH_ATTACHMENT_ROOT');
  expect(env.VIBENCH_STATE_DIR).toBe(join(root, 'vibench-home', 'dispatcher', 'test'));
});

it('外层的 VIBENCH_CLAUDE_PROXY 原样传给 Dispatcher，优先于 dev 的配置', () => {
  writeDevConfig('claude_proxy = "http://127.0.0.1:7897"\n');
  vi.stubEnv('VIBENCH_CLAUDE_PROXY', 'http://proxy.test:8080');
  expect(startIn().env.VIBENCH_CLAUDE_PROXY).toBe('http://proxy.test:8080');
});

it('外层没有时用 dev 的 ~/.vibench.dev/dispatcher.toml 里的 claude_proxy', () => {
  writeDevConfig('token = "secret"\nclaude_proxy = "http://127.0.0.1:7897"\n');
  expect(startIn().env.VIBENCH_CLAUDE_PROXY).toBe('http://127.0.0.1:7897');
});

it('外层和 dev 的配置都没有时是 none', () => {
  expect(startIn().env.VIBENCH_CLAUDE_PROXY).toBe('none');
});

/**
 * The Dispatcher of a stack with this herdr session: the command line is compiled, so it gets the isolated HOME.
 * Started twice, as `pnpm stack dispatcher restart` does; returns the second start's environment.
 */
function startStackDispatcher(herdrSession?: string): { root: string; env: Record<string, string> } {
  const root = mkdtempSync(join(tmpdir(), 'vibench-herdr-home-'));
  runs.push(root);
  const cli = vibenchPaths(runVibenchHome({ root })).cli;
  mkdirSync(dirname(cli), { recursive: true });
  writeFileSync(cli, 'fixture');
  const spawn = vi.fn();
  const options = { id: 'test', serverUrl: 'http://localhost', token: 'test', herdrSession };
  startDispatcher({ root, spawn } as unknown as Run, '/binary', options);
  startDispatcher({ root, spawn } as unknown as Run, '/binary', options);
  return { root, env: spawn.mock.calls[1]![3] };
}

/** Where the Dispatcher looks for a named session's socket: below its own HOME (herdrSocketPath, apps/dispatcher/src/herdr/bridge.ts). */
function dispatcherSocket(env: Record<string, string>, session: string): string {
  return join(env.HOME!, '.config', 'herdr', 'sessions', session, 'herdr.sock');
}

it.each([
  ['~/.config', undefined],
  ['XDG_CONFIG_HOME', 'xdg-config'],
])(
  'KI-105：stack 的 Dispatcher 在自己的 HOME 下找到的就是用户的命名 herdr session（herdr 的配置目录是 %s），herdr 晚于 stack 启动也一样',
  (_, xdg) => {
    const config = xdg ? join(home, xdg) : join(home, '.config');
    if (xdg) vi.stubEnv('XDG_CONFIG_HOME', config);
    const { env } = startStackDispatcher('vb-accept-hd1');
    expect(env.HOME).not.toBe(home);
    // The walkthrough starts herdr after the stack: only now does the session directory appear.
    const session = join(config, 'herdr', 'sessions', 'vb-accept-hd1');
    mkdirSync(session, { recursive: true });
    writeFileSync(join(session, 'herdr.sock'), '');
    expect(realpathSync(dispatcherSocket(env, 'vb-accept-hd1'))).toBe(realpathSync(join(session, 'herdr.sock')));
  },
);

it.each([
  ['~/.local/bin', '.local/bin'],
  ['PATH', 'path-bin'],
])(
  'KI-105：Dispatcher 接管终端时运行的 herdr（%s 里的）拿回用户的 HOME，按 herdr 自己的规则找命名 session',
  (_, dir) => {
    const bin = join(home, dir);
    mkdirSync(bin, { recursive: true });
    // Stands for herdr: prints the arguments and environment it got.
    symlinkSync('/usr/bin/env', join(bin, 'herdr'));
    const { env } = startStackDispatcher('vb-accept-hd1');
    const printed = execFileSync(env.VIBENCH_HERDR_PATH!, ['PROBE=passed'], {
      env: { ...env, PATH: `${join(home, 'path-bin')}:/usr/bin:/bin` },
      encoding: 'utf8',
    }).split('\n');
    expect(printed).toContain(`HOME=${home}`);
    expect(printed).toContain('PROBE=passed');
  },
);

it('没指定 herdr session 的 stack 不建链接、不给 herdr 包装器', () => {
  const { root, env } = startStackDispatcher();
  expect(env).not.toHaveProperty('VIBENCH_HERDR_PATH');
  expect(existsSync(join(root, 'agent-home', '.config'))).toBe(false);
  expect(existsSync(join(root, 'agent-home', 'herdr'))).toBe(false);
});

it('运行结束删掉运行目录时只删链接，用户的命名 session 目录原样还在', () => {
  const session = join(home, '.config', 'herdr', 'sessions', 'vb-accept-hd1');
  mkdirSync(session, { recursive: true });
  writeFileSync(join(session, 'herdr-server.log'), 'kept');
  const { root } = startStackDispatcher('vb-accept-hd1');
  Run.prototype.remove.call({ root } as Run);
  expect(existsSync(root)).toBe(false);
  expect(readFileSync(join(session, 'herdr-server.log'), 'utf8')).toBe('kept');
});

it('临时 HOME 里的钥匙串目录就是用户的：codex 启动的 Chrome 找得到默认钥匙串，macOS 不弹「Keychain Not Found」', () => {
  const keychains = join(home, 'Library', 'Keychains');
  mkdirSync(keychains, { recursive: true });
  const { env } = startStackDispatcher();
  expect(env.HOME).not.toBe(home);
  expect(realpathSync(join(env.HOME!, 'Library', 'Keychains'))).toBe(realpathSync(keychains));
});

it('运行结束删掉运行目录时只删钥匙串目录的链接，用户的钥匙串原样还在', () => {
  const keychains = join(home, 'Library', 'Keychains');
  mkdirSync(keychains, { recursive: true });
  writeFileSync(join(keychains, 'login.keychain-db'), 'kept');
  const { root, env } = startStackDispatcher();
  expect(existsSync(join(env.HOME!, 'Library', 'Keychains', 'login.keychain-db'))).toBe(true);
  Run.prototype.remove.call({ root } as Run);
  expect(existsSync(root)).toBe(false);
  expect(readFileSync(join(keychains, 'login.keychain-db'), 'utf8')).toBe('kept');
});

it('根目录不在运行目录下就抛错，不启动 Dispatcher', () => {
  for (const VIBENCH_HOME of [join(tmpdir(), 'vibench-elsewhere'), '~/.vibench']) {
    const spawn = vi.fn();
    expect(() => startIn({ env: { VIBENCH_HOME } }, spawn), VIBENCH_HOME).toThrow(/outside the run directory/);
    expect(spawn).not.toHaveBeenCalled();
  }
});
