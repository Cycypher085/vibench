// session.start env (protocol v9): the VIBENCH_ variables the server hands over reach the Agent's
// process, so every command the Agent runs (the vibench CLI) sees them; the proxy stays ours.
// The dispatcher's own VIBENCH_ variables never do.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Options } from '@anthropic-ai/claude-agent-sdk';
import { claudeEnvironment } from '../src/agents/claude/proxy.ts';
import { SdkDriver } from '../src/agents/claude/sdk-driver.ts';
import { AgyDriver } from '../src/agents/agy/driver.ts';
import { startAgy } from '../src/agents/agy/process.ts';
import { CodexDriver } from '../src/agents/codex/driver.ts';
import { loadConfig } from '../src/config.ts';
import { Probes } from '../src/permissions/children.ts';
import { runtimeHome } from '../src/home.ts';
import { StdioTransport } from '../src/agents/codex/transport.ts';
import type { OpenOptions } from '../src/agents/interface.ts';
import { createLogger } from '../src/log.ts';
import { FakeCodex } from './support/fake-codex.ts';
import { FakeSdk } from './support/fake-sdk.ts';

const env = {
  VIBENCH_URL: 'http://127.0.0.1:4620',
  VIBENCH_SESSION: 'ses_01K6A8Q2ZB7M3X9T4V5W6Y7Z8A',
  VIBENCH_SESSION_AUTH: 'q3Zr0xQm8yJb2nVfL5tKc9WsHd1pGe7aUo4iRz6XlEw',
};
const options: OpenOptions = { permissions: 'full', cwd: tmpdir(), planMode: false, env };
/** An explicit proxy, not the default none (P1, D6). */
const PROXY = 'http://127.0.0.1:7899';

/** Variables of the user's own that every Agent process keeps as they are. */
const USER_VARIABLES = { CLAUDE_CODE_MAX_OUTPUT_TOKENS: '32000', CLAUDE_CONFIG_DIR: '/tmp/fixture-claude' };

const AUTH_VARIABLES = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_CUSTOM_HEADERS',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
  'CLAUDE_CODE_USE_MANTLE',
  'CLAUDE_CODE_USE_ANTHROPIC_AWS',
  'CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD',
  'ANTHROPIC_PROFILE',
  'ANTHROPIC_FEDERATION_RULE_ID',
  'ANTHROPIC_ORGANIZATION_ID',
  'CLAUDE_CODE_SIMPLE',
];

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-env-'));
  dirs.push(dir);
  return dir;
}

/**
 * JavaScript for the value of the variables a test process looks at, and no others: a failed
 * assertion prints what it got, and the rest of the environment has secrets. Double quotes only,
 * so it fits in a shell script's single quotes.
 */
const PICKED = `Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith("VIBENCH_") || ${JSON.stringify(['HOME', 'PATH', 'HTTPS_PROXY', 'NO_PROXY', ...Object.keys(USER_VARIABLES), ...AUTH_VARIABLES])}.includes(k)))`;

/**
 * Spawns a process the way the SDK spawns claude: through our spawnClaudeCodeProcess, with
 * options.env in place of process.env. Returns the variables PICKED keeps.
 */
async function claudeProcessEnvironment(sdkOptions: Options): Promise<Record<string, string>> {
  const child = sdkOptions.spawnClaudeCodeProcess!({
    command: process.execPath,
    args: ['-e', `console.log(JSON.stringify(${PICKED}))`],
    cwd: tmpdir(),
    env: { ...sdkOptions.env, ...Object.fromEntries(AUTH_VARIABLES.map((name) => [name, 'synthetic-sdk-env'])) },
    signal: new AbortController().signal,
  });
  let output = '';
  for await (const chunk of child.stdout) output += chunk.toString();
  return JSON.parse(output);
}

function vibench(seen: Record<string, string>) {
  return Object.fromEntries(Object.entries(seen).filter(([name]) => name.startsWith('VIBENCH_')));
}

function claudeDriver(sdk: FakeSdk, claudePath = process.execPath, stateDir?: string) {
  return new SdkDriver(
    () => claudePath,
    createLogger('error'),
    'test',
    sdk.factory,
    undefined,
    PROXY,
    undefined,
    undefined,
    stateDir,
  );
}

test('Claude auth clears both layers and enforces auth even if SDK spawn puts variables back', async () => {
  const apiKey = 'synthetic-account-key-for-testing';
  const stateDir = tempDir();
  for (const claudeAuth of [undefined, { mode: 'subscription' }, { mode: 'api_key', apiKey }] as const) {
    const sdk = new FakeSdk();
    const session = await claudeDriver(sdk, process.execPath, stateDir).create(
      {
        ...options,
        claudeAuth,
        permissions: claudeAuth?.mode === 'api_key' ? 'read_with_cli' : 'full',
        cli: '/bin/echo',
        env: {
          ...env,
          ...USER_VARIABLES,
          ...Object.fromEntries(AUTH_VARIABLES.map((name) => [name, 'synthetic-inherited'])),
        },
      },
      () => {},
    );
    let keyPath: string | undefined;
    try {
      const settings = sdk.options!.settings as { apiKeyHelper: string; env: Record<string, string> };
      if (claudeAuth?.mode === 'api_key') {
        expect(sdk.options!.settingSources).toEqual([]);
        const helper = Bun.spawnSync(['/bin/sh', '-c', settings.apiKeyHelper], { env: { PATH: '/usr/bin:/bin' } });
        expect(helper.stdout.toString()).toBe(apiKey);
        keyPath = settings.apiKeyHelper.match(/'([^']+)'$/)?.[1];
        expect(statSync(keyPath!).mode & 0o777).toBe(0o600);
        expect(statSync(dirname(keyPath!)).mode & 0o777).toBe(0o700);
        expect(JSON.stringify(sdk.options)).not.toContain(apiKey);
      } else {
        expect(settings.apiKeyHelper).toBe('');
        expect(sdk.options!.settingSources).toEqual(['user', 'project', 'local']);
      }
      for (const name of AUTH_VARIABLES) {
        expect(sdk.options!.env![name]).toBeUndefined();
        expect(settings.env[name]).toBe('');
      }
      expect(settings.env.HTTPS_PROXY).toBe(PROXY);
      const seen = await claudeProcessEnvironment(sdk.options!);
      for (const name of AUTH_VARIABLES) expect(seen[name]).toBeUndefined();
      expect(seen).toMatchObject({ ...env, ...USER_VARIABLES, HTTPS_PROXY: PROXY, NO_PROXY: '' });
    } finally {
      await session.stop();
    }
    if (keyPath) expect(existsSync(keyPath)).toBe(false);
  }
});

/** A codex that answers its first request with the variables PICKED keeps, then waits. */
function pickingCodex() {
  const codex = join(tempDir(), 'codex');
  writeFileSync(
    codex,
    `#!/bin/sh\nread -r line\n'${process.execPath}' -e 'console.log(JSON.stringify({ id: 1, result: ${PICKED} }))'\nsleep 300\n`,
  );
  chmodSync(codex, 0o755);
  return codex;
}

async function codexProcessEnvironment(transportEnv?: Record<string, string>): Promise<Record<string, string>> {
  const rpc = new StdioTransport(pickingCodex(), { message: () => {}, exit: () => {} }, transportEnv, 3000);
  try {
    return (await rpc.request('initialize', {})) as Record<string, string>;
  } finally {
    await rpc.close();
  }
}

async function agyProcessEnvironment(sessionEnv?: Record<string, string>): Promise<Record<string, string>> {
  const home = tempDir();
  const rpc = startAgy(pickingCodex(), { home }, { args: [], cwd: home, env: sessionEnv }, { message: () => {}, exit: () => {} });
  try {
    return (await rpc.request('initialize', {})) as Record<string, string>;
  } finally {
    await rpc.close();
  }
}

test('Claude: the env of session.start is in the claude process, on create and on resume', async () => {
  for (const resume of [false, true]) {
    const sdk = new FakeSdk();
    const driver = claudeDriver(sdk);
    const session = resume
      ? await driver.resume({ agent: 'claude', agentSessionId: 'saved' }, options, () => {})
      : await driver.create(options, () => {});
    try {
      const seen = await claudeProcessEnvironment(sdk.options!);
      expect(seen).toMatchObject(env);
      // Added to the dispatcher's own environment, not in place of it.
      expect(seen.HOME).toBe(process.env.HOME!);
      expect(seen.HTTPS_PROXY).toBe(PROXY);
    } finally {
      await session.stop();
    }
  }
});

test('Claude: env cannot change the proxy, even with names the protocol would refuse', async () => {
  const sdk = new FakeSdk();
  const session = await claudeDriver(sdk).create(
    { ...options, env: { ...env, HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: '*' } },
    () => {},
  );
  try {
    const { HTTPS_PROXY, NO_PROXY } = sdk.options!.env!;
    expect({ HTTPS_PROXY, NO_PROXY }).toEqual({ HTTPS_PROXY: PROXY, NO_PROXY: '' });
    const seen = await claudeProcessEnvironment(sdk.options!);
    expect(seen).toMatchObject({
      VIBENCH_SESSION: env.VIBENCH_SESSION,
      HTTPS_PROXY: PROXY,
      NO_PROXY: '',
    });
  } finally {
    await session.stop();
  }
});

test('Claude: a config without claude_proxy starts claude with every proxy variable empty', async () => {
  // Not set in process.env: Bun's fetch keeps using proxy variables set there, even after they are restored.
  const names = ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy', 'NO_PROXY', 'no_proxy', 'ALL_PROXY', 'all_proxy'];
  const empty = Object.fromEntries(names.map((name) => [name, '']));
  const sources = { VIBENCH_SERVER_URL: 'http://127.0.0.1:4620', VIBENCH_DISPATCHER_TOKEN: 'secret' };
  const config = loadConfig({ argv: [], env: sources, home: tempDir(), vibenchHome: tempDir() });
  expect(config.claudeProxy).toBe('none');
  // What main.ts builds from the config, and the constructor's own default.
  for (const proxy of [config.claudeProxy, undefined]) {
    const sdk = new FakeSdk();
    const driver = new SdkDriver(() => process.execPath, createLogger('error'), 'test', sdk.factory, undefined, proxy);
    const session = await driver.create(options, () => {});
    try {
      expect(sdk.options!.env).toMatchObject(empty);
      expect((await claudeProcessEnvironment(sdk.options!)).HTTPS_PROXY).toBe('');
    } finally {
      await session.stop();
    }
  }
  // A proxy the dispatcher inherited does not get through either.
  const inherited = Object.fromEntries(names.map((name) => [name, 'http://127.0.0.1:1']));
  expect(claudeEnvironment(config.claudeProxy, { ...inherited, PATH: '/bin' })).toEqual({ ...empty, PATH: '/bin' });
});

test('Codex: the env of session.start goes to the app-server process, on create and on resume', async () => {
  for (const resume of [false, true]) {
    const rpc = new FakeCodex();
    const driver = new CodexDriver(() => '/codex', rpc.factory);
    const session = resume
      ? await driver.resume({ agent: 'codex', agentSessionId: 'thread-1' }, options, () => {})
      : await driver.create(options, () => {});
    try {
      expect(rpc.env).toEqual(env);
    } finally {
      await session.stop();
    }
  }
});

test('Codex: the app-server runs with the dispatcher environment plus env', async () => {
  const seen = await codexProcessEnvironment(env);
  expect(seen).toMatchObject(env);
  expect(seen.HOME).toBe(process.env.HOME!);
});

describe("the dispatcher's own VIBENCH_ variables stay out of every claude, codex and agy process", () => {
  // What dev, stack and e2e hand the dispatcher (the token is the server's dispatcherSecret there),
  // and what a dispatcher started inside a Vibench session inherits from that session.
  const own = {
    VIBENCH_SERVER_URL: 'http://127.0.0.1:4620',
    VIBENCH_DISPATCHER_TOKEN: 'dispatcher-secret-of-the-server',
    VIBENCH_PERMISSION_PROBE: '/test/probe',
    VIBENCH_FAKE_PERMISSIONS: '/test/state.json',
    VIBENCH_LOCAL_DISPATCHER_PROOF: 'synthetic-local-dispatcher-proof',
    VIBENCH_DISPATCHER_ID: 'dsp_outer',
    VIBENCH_CLAUDE_PROXY: PROXY,
    VIBENCH_SESSION: 'ses_outer',
    VIBENCH_SESSION_AUTH: 'credential-of-the-outer-session',
  };
  let saved: [string, string | undefined][] = [];
  beforeEach(() => {
    saved = Object.keys(own).map((name) => [name, process.env[name]]);
    Object.assign(process.env, own);
  });
  afterEach(() => {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  test('only the fake permission probe gets its state path', async () => {
    for (const fake of [true, false]) {
      if (!fake) delete process.env.VIBENCH_PERMISSION_PROBE;
      const script = `const keys=Object.keys(process.env).filter(k=>k.startsWith("VIBENCH_"));
        const clean=JSON.stringify(keys)===JSON.stringify(${fake ? '["VIBENCH_FAKE_PERMISSIONS"]' : '[]'});
        console.log(JSON.stringify({outcome:clean?"prompted":"unavailable"}))`;
      const probes = new Probes([process.execPath, '-e', script]);
      try {
        expect(await probes.request({ id: 'accessibility' })).toEqual({ outcome: 'prompted' });
      } finally {
        await probes.stop();
      }
    }
  });

  test('Claude: only the variables of env, on create and on resume', async () => {
    for (const resume of [false, true]) {
      const sdk = new FakeSdk();
      const driver = claudeDriver(sdk);
      const session = resume
        ? await driver.resume({ agent: 'claude', agentSessionId: 'saved' }, options, () => {})
        : await driver.create(options, () => {});
      try {
        const seen = await claudeProcessEnvironment(sdk.options!);
        expect(vibench(seen)).toEqual(env);
        expect(seen.HOME).toBe(process.env.HOME!);
      } finally {
        await session.stop();
      }
    }
  });

  test('Claude: without env, no VIBENCH_ variable at all', async () => {
    const sdk = new FakeSdk();
    const session = await claudeDriver(sdk).create({ ...options, env: undefined }, () => {});
    try {
      const seen = await claudeProcessEnvironment(sdk.options!);
      expect(vibench(seen)).toEqual({});
      expect(seen.HTTPS_PROXY).toBe(PROXY);
    } finally {
      await session.stop();
    }
  });

  test('Claude: inspect, its --version and its claude process, has none of them', async () => {
    const dir = tempDir();
    const claude = join(dir, 'claude');
    // Writes down the names only, then answers like claude --version.
    writeFileSync(claude, `#!/bin/sh\nenv | grep '^VIBENCH_' | cut -d= -f1 > '${dir}/version-env'\necho 2.9.0\n`);
    chmodSync(claude, 0o755);
    const sdk = new FakeSdk();
    const factory = ((args: Parameters<FakeSdk['factory']>[0]) =>
      Object.assign(sdk.factory(args), {
        accountInfo: async () => ({ tokenSource: 'oauth' }),
        supportedModels: async () => [],
      })) as FakeSdk['factory'];
    const driver = new SdkDriver(() => claude, createLogger('error'), 'test', factory, undefined, PROXY);
    expect((await driver.inspect(AbortSignal.timeout(10000))).version).toBe('2.9.0');
    expect(readFileSync(join(dir, 'version-env'), 'utf8')).toBe('');
    expect(vibench(await claudeProcessEnvironment(sdk.options!))).toEqual({});
  });

  test('Codex: only the variables of env, and none without env', async () => {
    expect(vibench(await codexProcessEnvironment(env))).toEqual(env);
    const seen = await codexProcessEnvironment();
    expect(vibench(seen)).toEqual({});
    expect(seen.HOME).toBe(process.env.HOME!);
  });

  test('agy: only the variables of env in a session; none in an inspection, its probe included', async () => {
    expect(vibench(await agyProcessEnvironment(env))).toEqual(env);
    const dir = tempDir();
    const agy = join(dir, 'agy');
    // Writes down the names each of its processes has; without a model directory the inspection goes on to a probe.
    writeFileSync(agy, `#!/bin/sh\nenv | grep '^VIBENCH_' | cut -d= -f1 > '${dir}/'"$1"'-env'\n[ "$1" = --version ] && echo 1.5.32 && exit\nexit 1\n`);
    chmodSync(agy, 0o755);
    const driver = new AgyDriver(() => agy, createLogger('error'), { home: dir });
    await driver.inspect(AbortSignal.timeout(10000)).catch(() => {});
    for (const process of ['--version', 'models', 'acp']) expect(readFileSync(join(dir, `${process}-env`), 'utf8')).toBe('');
  });

  test("none of the variables the dispatcher reads its configuration from; the user's own as they are", async () => {
    // As runtimeHome and loadConfig read them, not a copy of their lists; main.ts reads VIBENCH_LOG_LEVEL too.
    const read = new Set(['VIBENCH_LOG_LEVEL']);
    const sources: Record<string, string> = { VIBENCH_SERVER_URL: 'http://127.0.0.1:4620', VIBENCH_DISPATCHER_TOKEN: 'secret' };
    const recording = new Proxy(sources, { get: (target, name) => (typeof name === 'string' && read.add(name), Reflect.get(target, name)) });
    const osHome = tempDir();
    loadConfig({ argv: [], env: recording, home: osHome, vibenchHome: runtimeHome(recording, osHome, process.execPath) });
    expect(read).toContain('VIBENCH_HOME');
    const config = [...read];
    expect(config).toContain('VIBENCH_DISPATCHER_TOKEN');
    // agentEnvironment leaves them out by this prefix.
    expect(config.filter((name) => !name.startsWith('VIBENCH_'))).toEqual([]);
    const saved = [...config, ...Object.keys(USER_VARIABLES)].map((name) => [name, process.env[name]] as const);
    Object.assign(process.env, Object.fromEntries(config.map((name) => [name, `config-${name}`])), USER_VARIABLES);
    try {
      const sdk = new FakeSdk();
      const session = await claudeDriver(sdk).create(options, () => {});
      const claude = await claudeProcessEnvironment(sdk.options!).finally(() => session.stop());
      for (const seen of [claude, await codexProcessEnvironment(env), await agyProcessEnvironment(env)]) {
        expect(vibench(seen)).toEqual(env);
        expect(seen).toMatchObject({ HOME: process.env.HOME!, PATH: process.env.PATH!, ...USER_VARIABLES });
      }
    } finally {
      for (const [name, value] of saved) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });
});

test('storage du never inherits dispatcher credentials', async () => {
  const dir = tempDir();
  const probe = join(dir, 'du');
  writeFileSync(probe, '#!/bin/sh\nif /usr/bin/env | /usr/bin/grep -q "^VIBENCH_"; then exit 1; fi\necho "4 path"\n', {
    mode: 0o700,
  });
  const proc = Bun.spawn(
    [
      process.execPath,
      '-e',
      `import { du } from './src/commands/storage.ts'; console.log(await du('${dir}', new AbortController().signal, '${probe}'))`,
    ],
    {
      env: { ...process.env, VIBENCH_DISPATCHER_TOKEN: 'test-only' },
      stdout: 'pipe',
      stderr: 'ignore',
    },
  );
  expect(await proc.exited).toBe(0);
  expect((await new Response(proc.stdout).text()).trim()).toBe('4096');
});
