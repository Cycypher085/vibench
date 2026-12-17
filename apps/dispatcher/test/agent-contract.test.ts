import { describe, expect, test } from 'bun:test';
import { tmpdir } from 'node:os';
import type { AgentDriver, DriverEvent } from '../src/agents/interface.ts';
import { FakeDriver } from './support/fake-driver.ts';

export function driverContract(name: string, make: () => AgentDriver) {
  describe(`${name}: AgentDriver contract`, () => {
    test('opening sends no input; send preserves text; concurrent stop emits one final exit', async () => {
      const events: DriverEvent[] = [];
      const driver = make();
      const session = await driver.create({ permissions: 'full', cwd: tmpdir(), planMode: false }, e => events.push(e));
      expect(events.filter(e => e.type === 'started')).toHaveLength(1);
      await session.send('  原样\n\t');
      await Promise.all([session.stop(), session.stop()]);
      expect(events.filter(e => e.type === 'exited')).toHaveLength(1);
      expect(events.at(-1)?.type).toBe('exited');
      await expect(session.send('late')).rejects.toThrow();
    });
    test('answering an absent request is a definite failure', async () => {
      const session = await make().create({ permissions: 'full', cwd: tmpdir(), planMode: false }, () => {});
      await expect(session.answer('missing', { behavior: 'deny', message: 'no' })).rejects.toMatchObject({ code: 'request_not_found' });
      await session.stop();
    });
  });
}
driverContract('fake', () => new FakeDriver());

import { SdkDriver } from '../src/agents/claude/sdk-driver.ts';
import { createLogger } from '../src/log.ts';
import { FakeSdk } from './support/fake-sdk.ts';
const sdkDriver = (sdk: FakeSdk) => new SdkDriver(() => process.execPath, createLogger('error'), 'test', sdk.factory);
driverContract('Claude with fake SDK', () => sdkDriver(new FakeSdk()));

test('Claude buffers early native events until started, preserves send text, and passes effort', async () => {
  const sdk = new FakeSdk();
  sdk.early = [{ type: 'system', subtype: 'hook_started', uuid: 'early' } as any];
  const events: DriverEvent[] = [];
  const session = await sdkDriver(sdk).create({ cwd: tmpdir(), permissions: 'full', planMode: false, effort: 'high' }, e => events.push(e));
  expect(events[0]?.type).toBe('started');
  expect(sdk.inputs).toHaveLength(0);
  await session.send('  保留\n\t');
  expect(sdk.inputs[0]?.message.content).toBe('  保留\n\t');
  expect(sdk.options?.effort).toBe('high');
  expect(events[1]).toMatchObject({ type: 'message', message: { uuid: 'early' } });
  await session.stop();
});

test('Claude opening failure never emits started or replaces a resume', async () => {
  const sdk = new FakeSdk(); sdk.failOpen = true;
  const events: DriverEvent[] = [];
  await expect(sdkDriver(sdk).resume({ agent: 'claude', agentSessionId: 'old-id' }, { cwd: tmpdir(), permissions: 'full', planMode: false }, e => events.push(e))).rejects.toThrow('native open failed');
  expect(events).toEqual([]);
  expect(sdk.options?.resume).toBe('old-id');
  expect(sdk.options?.sessionId).toBeUndefined();
});

test('a send after interrupt waits for acceptance; an absent receipt is unknown on exit', async () => {
  const sdk = new FakeSdk(); sdk.holdInterrupt = true; sdk.acknowledge = false;
  const session = await sdkDriver(sdk).create({ cwd: tmpdir(), permissions: 'full', planMode: false }, () => {});
  const interrupted = session.interrupt();
  const sent = session.send('new turn').catch(error => error);
  await Bun.sleep(1);
  expect(sdk.inputs).toHaveLength(0);
  sdk.interruptGate.resolve(); await interrupted;
  await Bun.sleep(1);
  expect(sdk.inputs).toHaveLength(1);
  await session.stop();
  expect(await sent).toMatchObject({ code: 'send_unknown' });
});

test('a failed interrupt preserves its error but does not block later sends', async () => {
  const sdk = new FakeSdk(); sdk.holdInterrupt = true;
  const session = await sdkDriver(sdk).create({ cwd: tmpdir(), permissions: 'full', planMode: false }, () => {});
  try {
    const failure = new Error('native interrupt failed');
    const interrupted = session.interrupt().catch(error => error);
    sdk.interruptGate.reject(failure);
    expect(await interrupted).toBe(failure);

    await session.send('continue after failure');
    await session.send('another turn');
    expect(sdk.inputs.map(input => input.message.content)).toEqual(['continue after failure', 'another turn']);
  } finally {
    await session.stop();
  }
});

for (const native of ['fake', 'Claude'] as const) describe(`${native}: requests and lifecycle contract`, () => {
  function setup() {
    const fake = new FakeDriver();
    const sdk = new FakeSdk();
    const events: DriverEvent[] = [];
    const driver = native === 'fake' ? fake : sdkDriver(sdk);
    return { driver, events, fake, sdk, async request() {
      if (native === 'fake') { fake.last.withdrawOnInterrupt = true; fake.last.request('UnfamiliarNativeRequest', { untouched: ['x'] }); }
      else void sdk.options!.canUseTool!('UnfamiliarNativeRequest', { untouched: ['x'] }, { signal: new AbortController().signal, toolUseID: 'tool', requestId: 'native-request' });
      return events.find(e => e.type === 'request') as Extract<DriverEvent, { type: 'request' }>;
    } };
  }
  test('idle interrupt invents no turn; unknown requests are forwarded and withdrawn requests cannot be answered', async () => {
    const fixture = setup();
    const session = await fixture.driver.create({ cwd: tmpdir(), permissions: 'full', planMode: false }, e => fixture.events.push(e));
    await session.interrupt();
    expect(fixture.events.filter(e => e.type === 'message')).toEqual([]);
    const request = await fixture.request();
    expect(request).toMatchObject({ name: 'UnfamiliarNativeRequest', input: { untouched: ['x'] } });
    expect(fixture.events.some(e => e.type === 'request_cancelled')).toBe(false);
    await session.interrupt();
    expect(fixture.events).toContainEqual({ type: 'request_cancelled', requestId: request.requestId, reason: 'interrupted' });
    await expect(session.answer(request.requestId, { behavior: 'deny', message: 'late' })).rejects.toMatchObject({ code: 'request_not_found' });
    await session.stop();
  });
  test('resume keeps the exact handle and configuration', async () => {
    const fixture = setup();
    const session = await fixture.driver.resume({ agent: 'claude', agentSessionId: 'existing' }, { cwd: tmpdir(), permissions: 'full', planMode: true, model: 'fixed', effort: 'high' }, e => fixture.events.push(e));
    expect(fixture.events.find(e => e.type === 'started')).toMatchObject({ agentSessionId: 'existing' });
    const config = native === 'fake' ? fixture.fake.last.options : fixture.sdk.options;
    expect(config).toMatchObject({ model: 'fixed', effort: 'high' });
    await session.stop();
  });
});

test('invalid Claude response leaves its pending request answerable', async () => {
  const sdk = new FakeSdk(); const events: DriverEvent[] = [];
  const session = await sdkDriver(sdk).create({ cwd: tmpdir(), permissions: 'full', planMode: false }, e => events.push(e));
  const result = sdk.options!.canUseTool!('Unknown', {}, { signal: new AbortController().signal, toolUseID: 'tool', requestId: 'native-request' });
  const request = events.find(e => e.type === 'request') as Extract<DriverEvent, { type: 'request' }>;
  await expect(session.answer(request.requestId, { behavior: 'allow' })).rejects.toMatchObject({ code: 'invalid_command' });
  await session.answer(request.requestId, { behavior: 'allow', updatedInput: { original: true } });
  expect(await result).toEqual({ behavior: 'allow', updatedInput: { original: true } });
  await session.stop();
});

test('stop withdraws pending native requests before exited, including late abort callbacks', async () => {
  const sdk = new FakeSdk(); const events: DriverEvent[] = [];
  const session = await sdkDriver(sdk).create({ cwd: tmpdir(), permissions: 'full', planMode: false }, e => events.push(e));
  const abort = new AbortController();
  const response = sdk.options!.canUseTool!('Unknown', {}, { signal: abort.signal, toolUseID: 'tool', requestId: 'native' });
  await session.stop();
  abort.abort();
  expect(events.at(-1)?.type).toBe('exited');
  expect(events.filter(e => e.type === 'request_cancelled')).toHaveLength(1);
  expect(await response).toMatchObject({ behavior: 'deny' });
});
