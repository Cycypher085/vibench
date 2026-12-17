import { afterEach, expect, test } from 'bun:test';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SDKMessage, query } from '@anthropic-ai/claude-agent-sdk';
import { claudeAuthLaunch } from '../src/agents/claude/auth.ts';
import { redactClaudeMessage } from '../src/agents/claude/message-redaction.ts';
import { SdkDriver } from '../src/agents/claude/sdk-driver.ts';
import { ClaudeGuard } from '../src/agents/claude/guard.ts';
import type { DriverEvent, OpenOptions } from '../src/agents/interface.ts';
import { createLogger } from '../src/log.ts';
import { FakeSdk } from './support/fake-sdk.ts';

const apiKey = 'synthetic-claude-lifecycle-key';
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

test('credential substrings preserve result metadata and correlation while recursively filtering result data', () => {
  const stateDir = mkdtempSync(join(tmpdir(), 'vibench-redaction-'));
  dirs.push(stateDir);
  const uuid = 'abcd1234-0123-4321-abcd-0123456789ef';
  let seed = 20261204;
  const random = (max: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * max);
  };
  for (const field of ['type', 'subtype', 'result', 'modelUsage', 'contextWindow', 'success', uuid]) {
    for (let run = 0; run < 12; run++) {
      const start = random(field.length - 1);
      const key = field.slice(start, start + 1 + random(Math.min(8, field.length - start)));
      const auth = claudeAuthLaunch({ mode: 'api_key', apiKey: key }, stateDir);
      try {
        expect(
          redactClaudeMessage(
            {
              type: 'result',
              subtype: 'success',
              uuid,
              user_message_uuids: [uuid],
              modelUsage: { 'test-model': { contextWindow: 200000 } },
              result: key,
              structured_output: { [key]: [key] },
            },
            auth,
          ),
        ).toEqual({
          type: 'result',
          subtype: 'success',
          uuid,
          user_message_uuids: [uuid],
          modelUsage: { [auth.redactText('test-model')]: { contextWindow: 200000 } },
          result: '[redacted]',
          [auth.redactText('structured_output')]: { '[redacted]': ['[redacted]'] },
        });
      } finally {
        auth.cleanup();
      }
    }
  }
  const auth = claudeAuthLaunch({ mode: 'api_key', apiKey: uuid }, stateDir);
  try {
    expect(redactClaudeMessage({ type: 'user', uuid }, auth)).toEqual({ type: 'user', uuid: '[redacted]' });
  } finally {
    auth.cleanup();
  }
});

function setup() {
  const stateDir = mkdtempSync(join(tmpdir(), "vibench-auth-'"));
  dirs.push(stateDir);
  const authDir = join(stateDir, 'claude-auth');
  const logs: string[] = [];
  const options: OpenOptions = {
    permissions: 'full',
    cwd: stateDir,
    planMode: false,
    claudeAuth: { mode: 'api_key', apiKey },
  };
  const driver = (factory: typeof query) =>
    new SdkDriver(
      () => process.execPath,
      createLogger('debug', (line) => logs.push(line)),
      'test',
      factory,
      new ClaudeGuard(stateDir),
      'none',
      undefined,
      undefined,
      stateDir,
    );
  return { stateDir, authDir, options, driver, logs };
}

test('a synchronous SDK error or a hostile auth directory leaves no Key file', async () => {
  const { stateDir, authDir, options, driver, logs } = setup();
  const open = () =>
    driver(() => {
      throw new Error(`SDK failure with ${apiKey}`);
    }).create(options, () => {});
  await expect(open()).rejects.toThrow('SDK failure with [redacted]');
  expect(readdirSync(authDir)).toEqual([]);
  rmSync(authDir, { recursive: true });
  const other = join(stateDir, 'other');
  mkdirSync(other);
  symlinkSync(other, authDir);
  await expect(open()).rejects.toThrow('Claude auth directory');
  expect(readdirSync(other)).toEqual([]);
  expect(logs.join('')).not.toContain(apiKey);
});

test('late cancelled initialization revokes only that launch, even with the same native ID', async () => {
  const { authDir, options, driver } = setup();
  const cancelledSdk = new FakeSdk();
  cancelledSdk.automaticReady = false;
  const controller = new AbortController();
  const events: DriverEvent[] = [];
  const handle = { agent: 'claude', agentSessionId: 'same-native-id' } as const;
  const cancelled = driver(cancelledSdk.factory).resume(handle, { ...options, signal: controller.signal }, (event) =>
    events.push(event),
  );
  const secondSdk = new FakeSdk();
  const current = await driver(secondSdk.factory).resume(handle, options, () => {});
  try {
    expect(readdirSync(authDir)).toHaveLength(2);
    controller.abort();
    cancelledSdk.initialization.resolve();
    await expect(cancelled).rejects.toThrow('cancelled');
    expect(events).toEqual([]);
    const remaining = readdirSync(authDir);
    expect(remaining).toHaveLength(1);
    expect(statSync(join(authDir, remaining[0]!, 'key')).mode & 0o777).toBe(0o600);
    const settings = secondSdk.options!.settings as { apiKeyHelper: string };
    const helper = Bun.spawnSync(['/bin/sh', '-c', settings.apiKeyHelper], { env: { PATH: '/usr/bin:/bin' } });
    expect(helper.stdout.toString()).toBe(apiKey);
  } finally {
    await current.stop();
  }
  expect(readdirSync(authDir)).toEqual([]);
});

test('an API session redacts SDK events and exceptions and keeps the helper through a turn interrupt', async () => {
  const { authDir, options, driver, logs } = setup();
  const sdk = new FakeSdk();
  sdk.early = [
    {
      type: 'system',
      subtype: 'init',
      apiKeySource: 'apiKeyHelper',
      details: { [apiKey]: [apiKey] },
    } as unknown as SDKMessage,
  ];
  const events: DriverEvent[] = [];
  const finished = Promise.withResolvers<void>();
  const factory: typeof query = (args) => {
    const transport = sdk.factory(args);
    const next = transport[Symbol.asyncIterator].bind(transport);
    return Object.assign(transport, {
      async *[Symbol.asyncIterator]() {
        yield* { [Symbol.asyncIterator]: next };
        throw new Error(`stream echoed ${apiKey}`);
      },
      stopTask: async () => {
        throw new Error(`control echoed ${apiKey}`);
      },
    });
  };
  const session = await driver(factory).create(options, (event) => {
    events.push(event);
    if (event.type === 'exited') finished.resolve();
  });
  await session.interrupt();
  expect(readdirSync(authDir)).toHaveLength(1);
  await expect(session.stopTask('task')).rejects.toThrow('control echoed [redacted]');
  await session.stop();
  await finished.promise;
  expect(events).toContainEqual({
    type: 'message',
    message: {
      type: 'system',
      subtype: 'init',
      apiKeySource: 'apiKeyHelper',
      details: { '[redacted]': ['[redacted]'] },
    },
  });
  expect(events.at(-1)).toMatchObject({ type: 'exited', error: { message: 'stream echoed [redacted]' } });
  expect(JSON.stringify({ events, logs })).not.toContain(apiKey);
  expect(readdirSync(authDir)).toEqual([]);
});

test('SDK initialization rejection revokes the helper before returning the safe failure', async () => {
  const { authDir, options, driver } = setup();
  const sdk = new FakeSdk();
  const factory: typeof query = (args) =>
    Object.assign(sdk.factory(args), {
      initializationResult: async () => {
        throw new Error(`rejected ${apiKey}`);
      },
    });
  const events: DriverEvent[] = [];
  await expect(driver(factory).create(options, (event) => events.push(event))).rejects.toThrow('rejected [redacted]');
  expect(events).toEqual([]);
  expect(readdirSync(authDir)).toEqual([]);
});

test('an opaque short credential does not alter Dispatcher event discriminators', async () => {
  const { options, driver } = setup();
  const sdk = new FakeSdk();
  const events: DriverEvent[] = [];
  const session = await driver(sdk.factory).create(
    { ...options, claudeAuth: { mode: 'api_key', apiKey: 'type' } },
    (event) => events.push(event),
  );
  await session.stop();
  expect(events.map((event) => event.type)).toEqual(['started', 'exited']);
});

test('a late inspection initialization cannot read account information after the Key is revoked', async () => {
  const { authDir, options, driver } = setup();
  const sdk = new FakeSdk();
  sdk.automaticReady = false;
  const entered = Promise.withResolvers<void>();
  let accountCalls = 0;
  const factory: typeof query = (args) => {
    entered.resolve();
    return Object.assign(sdk.factory(args), { accountInfo: async () => (++accountCalls, {}) });
  };
  const controller = new AbortController();
  const inspected = driver(factory).inspect(controller.signal, options);
  await entered.promise;
  expect(readdirSync(authDir)).toHaveLength(1);
  controller.abort();
  await expect(inspected).rejects.toMatchObject({ code: 'agent_timeout' });
  expect(readdirSync(authDir)).toEqual([]);
  sdk.initialization.resolve();
  await sdk.initialization.promise;
  await Promise.resolve();
  expect(accountCalls).toBe(0);
});

test('stopping reports a credential cleanup failure and still delivers the exited event', async () => {
  const { authDir, options, driver, logs } = setup();
  const sdk = new FakeSdk();
  const events: DriverEvent[] = [];
  const session = await driver(sdk.factory).create(options, (event) => events.push(event));
  chmodSync(authDir, 0o500);
  try {
    await expect(session.stop()).rejects.toThrow('could not remove Claude API credential directory');
    expect(events.at(-1)).toMatchObject({
      type: 'exited',
      error: { message: 'could not remove Claude API credential directory' },
    });
    expect(logs.join('')).not.toContain(apiKey);
  } finally {
    chmodSync(authDir, 0o700);
  }
});
