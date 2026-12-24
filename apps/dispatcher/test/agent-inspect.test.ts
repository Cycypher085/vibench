import { expect, test } from 'bun:test';
import { CodexDriver } from '../src/agents/codex/driver.ts';
import { FakeCodex } from './support/fake-codex.ts';
import { CommandError } from '../src/errors.ts';
test('Codex inspection pages model directory, filters hidden, closes on completion and abort', async () => {
  const rpc = new FakeCodex();
  let pages = 0;
  rpc.handle = async (method, params) => {
    if (method === 'model/list') {
      pages++;
      return {
        data: [
          {
            model: pages === 1 ? 'a' : 'b',
            displayName: 'test',
            isDefault: pages === 1,
            supportedReasoningEfforts: [{ reasoningEffort: 'high' }],
            defaultReasoningEffort: 'high',
          },
          { model: 'hidden', hidden: true },
        ],
        nextCursor: pages === 1 ? 'next' : null,
      };
    }
    return rpc.result(method, params);
  };
  const result = await new CodexDriver(() => '/codex', rpc.factory).inspect(new AbortController().signal);
  expect(result.models.map((m) => m.id)).toEqual(['a', 'b']);
  await new Promise((resolve) => setImmediate(resolve));
  expect(rpc.closes).toBe(1);
});
test('missing executable is reported without a process', async () => {
  expect(await new CodexDriver(() => undefined).inspect(new AbortController().signal)).toMatchObject({
    installed: false,
    authenticated: false,
    error: { code: 'agent_not_found' },
  });
});

import { SdkDriver } from '../src/agents/claude/sdk-driver.ts';
import { FakeSdk } from './support/fake-sdk.ts';
import { createLogger } from '../src/log.ts';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test.each([
  ['subscription', { apiProvider: 'firstParty', tokenSource: 'ANTHROPIC_AUTH_TOKEN' }, false],
  [
    'subscription',
    {
      apiProvider: 'firstParty',
      tokenSource: 'claude.ai',
      apiKeySource: '/login managed key',
      email: 'user@fixture.test',
      subscriptionType: 'pro',
    },
    false,
  ],
  [
    'subscription',
    { apiProvider: 'firstParty', tokenSource: 'unknown', email: 'user@fixture.test', subscriptionType: 'pro' },
    false,
  ],
  ['subscription', { apiProvider: 'bedrock', tokenSource: 'claude.ai' }, false],
  ['api_key', { apiProvider: 'firstParty', tokenSource: 'apiKeyHelper', apiKeySource: 'apiKeyHelper' }, true],
  ['api_key', { apiProvider: 'firstParty', tokenSource: 'ANTHROPIC_AUTH_TOKEN', apiKeySource: 'apiKeyHelper' }, false],
  ['api_key', { apiProvider: 'firstParty', tokenSource: 'claude.ai', apiKeySource: 'none' }, false],
])('Claude %s inspection matches the selected source: %j', async (mode, account, authenticated) => {
  const stateDir = mkdtempSync(join(tmpdir(), 'vibench-inspect-auth-'));
  const apiKey = 'synthetic-inspect-account-key';
  const sdk = new FakeSdk();
  try {
    const factory: typeof sdk.factory = (args) =>
      Object.assign(sdk.factory(args), {
        accountInfo: async () => ({ ...account, organization: apiKey }),
        supportedModels: async () => [{ value: 'test', displayName: apiKey }],
      });
    const driver = new SdkDriver(
      () => process.execPath,
      createLogger('error'),
      'test',
      factory,
      undefined,
      'none',
      undefined,
      undefined,
      stateDir,
    );
    const result = await driver.inspect(AbortSignal.timeout(10_000), {
      claudeAuth: mode === 'api_key' ? { mode, apiKey } : { mode: 'subscription' },
    });
    expect(result.authenticated).toBe(authenticated);
    if (mode === 'api_key') {
      expect(result.account).toEqual({ label: 'API Key' });
      expect(JSON.stringify(result)).not.toContain(apiKey);
      expect(readdirSync(join(stateDir, 'claude-auth'))).toEqual([]);
    }
  } finally {
    rmSync(stateDir, { recursive: true, force: true });
  }
});

test('Claude inspection resolves model aliases and preserves unknown default effort', async () => {
  const sdk = new FakeSdk();
  let closed = false;
  const factory = ((args: any) => {
    const q = sdk.factory(args);
    return Object.assign(q, {
      accountInfo: async () => ({ tokenSource: 'oauth' }),
      supportedModels: async () => [
        {
          value: 'opus',
          resolvedModel: 'claude-opus-5-5',
          displayName: 'Opus',
          supportedEffortLevels: ['high', 'max'],
        },
      ],
      close: () => {
        closed = true;
      },
    });
  }) as any;
  const result = await new SdkDriver(() => process.execPath, createLogger('error'), 'test', factory).inspect(
    AbortSignal.timeout(10000),
  );
  expect(result.authenticated).toBe(true);
  expect(result.models[0]).toEqual({
    id: 'claude-opus-5-5',
    displayName: 'Opus',
    isDefault: false,
    efforts: ['high', 'max'],
  });
  expect(result.version).toBeDefined();
  expect(closed).toBe(true);
});

test('configured Codex executable that no longer exists reports not installed', async () => {
  const result = await new CodexDriver(() => '/not/an/installed/codex').inspect(AbortSignal.timeout(1000));
  expect(result).toMatchObject({ installed: false, error: { code: 'agent_not_found' } });
});

test('Claude OAuth account without tokenSource remains authenticated and aliases are deduplicated', async () => {
  const sdk = new FakeSdk();
  const factory = ((args: any) =>
    Object.assign(sdk.factory(args), {
      accountInfo: async () => ({ apiProvider: 'firstParty', email: 'fixture@example.test', subscriptionType: 'pro' }),
      supportedModels: async () => [
        { value: 'default', resolvedModel: 'claude-opus-5-5', displayName: 'Default' },
        { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5', supportedEffortLevels: ['high'] },
      ],
      close: () => {},
    })) as any;
  const result = await new SdkDriver(() => process.execPath, createLogger('error'), 'test', factory).inspect(
    AbortSignal.timeout(10000),
  );
  expect(result.authenticated).toBe(true);
  expect(result.account).toEqual({ label: 'fixture@example.test', plan: 'pro' });
  expect(result.models).toEqual([
    { id: 'claude-opus-5-5', displayName: 'Opus 5.5', isDefault: false, efforts: ['high'] },
  ]);
});

for (const account of [
  { apiProvider: 'firstParty', tokenSource: 'none' },
  { apiProvider: 'firstParty', apiKeySource: 'none' },
]) {
  test('Claude unauthenticated none source is not a credential: ' + JSON.stringify(account), async () => {
    const sdk = new FakeSdk();
    const factory = ((args: any) =>
      Object.assign(sdk.factory(args), {
        accountInfo: async () => account,
        supportedModels: async () => [],
        close: () => {},
      })) as any;
    const result = await new SdkDriver(() => process.execPath, createLogger('error'), 'test', factory).inspect(
      AbortSignal.timeout(10000),
    );
    expect(result).toMatchObject({ authenticated: false, error: { code: 'agent_not_authenticated' } });
    expect(result.account).toBeNull();
  });
}

for (const account of [
  { type: 'chatgpt', email: 'fixture@example.test', planType: 'prolite' },
  { type: 'apiKey' },
  null,
]) {
  test('Codex exposes only known account labels: ' + JSON.stringify(account), async () => {
    const rpc = new FakeCodex();
    rpc.handle = async (method, params) =>
      method === 'account/read'
        ? { account, requiresOpenaiAuth: true, secret: 'do not return' }
        : rpc.result(method, params);
    const result = await new CodexDriver(() => '/codex', rpc.factory).inspect(AbortSignal.timeout(1000));
    expect(result.account).toEqual(account?.email ? { label: account.email, plan: account.planType } : null);
    expect(JSON.stringify(result)).not.toContain('do not return');
  });
}

// 2026-11-14 (ri-tcc-explore): a Claude inspection stuck behind a macOS privacy prompt was cancelled at
// the deadline; close() makes the SDK reject initializationResult with a plain Error, which went out as
// internal_error with the dispatcher's stack. Cancelled is agent_timeout, as for Codex.
test('Claude inspection cancelled while initializing is agent_timeout, not the SDK error', async () => {
  const sdk = new FakeSdk();
  const factory = ((args: any) => {
    const closed = Promise.withResolvers<never>();
    return Object.assign(sdk.factory(args), {
      initializationResult: () => closed.promise,
      close: () => closed.reject(new Error('Query closed before response received')),
    });
  }) as any;
  const controller = new AbortController();
  const inspection = new SdkDriver(() => process.execPath, createLogger('error'), 'test', factory).inspect(controller.signal);
  await Bun.sleep(50);
  controller.abort();
  const error = await inspection.catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(CommandError);
  expect(error).toMatchObject({ code: 'agent_timeout' });
});

test('Claude inspection cancelled before it reached claude is agent_timeout as well', async () => {
  const controller = new AbortController();
  controller.abort();
  const error = await new SdkDriver(() => process.execPath, createLogger('error'), 'test', new FakeSdk().factory)
    .inspect(controller.signal)
    .catch((caught: unknown) => caught);
  expect(error).toMatchObject({ code: 'agent_timeout' });
});
