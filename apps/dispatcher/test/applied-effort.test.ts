// session.started.effort: what claude says it runs at, asked before the start is reported. Never a reason to fail it.
import { describe, expect, test } from 'bun:test';
import { tmpdir } from 'node:os';
import { appliedEffort } from '../src/agents/claude/applied-effort.ts';
import { SdkDriver } from '../src/agents/claude/sdk-driver.ts';
import type { DriverEvent, OpenOptions } from '../src/agents/interface.ts';
import { createLogger } from '../src/log.ts';
import { FakeSdk } from './support/fake-sdk.ts';

const options: OpenOptions = { permissions: 'full', cwd: tmpdir(), planMode: false };

/** Opens a session whose claude answers getSettings() with this (undefined: it has no such method). */
async function started(getSettings?: () => Promise<unknown>, rest: Partial<OpenOptions> = {}) {
  const sdk = new FakeSdk();
  sdk.getSettings = getSettings;
  // The limit is over at once: an answer that is there still wins, one that never comes does not hold the start.
  const clock = { now: () => 0, sleep: () => new Promise<void>((resolve) => setImmediate(resolve)) };
  const events: DriverEvent[] = [];
  const driver = new SdkDriver(
    () => process.execPath,
    createLogger('error'),
    'test/1',
    sdk.factory,
    undefined,
    'none',
    undefined,
    clock,
  );
  const session = await driver.create({ ...options, ...rest }, (event) => events.push(event));
  await session.stop();
  return events.find((event) => event.type === 'started');
}

describe('claude', () => {
  test('the start says the effort claude applied, with none asked for', async () => {
    const event = await started(async () => ({ applied: { model: 'claude-sonnet-5-5', effort: 'medium' } }));
    expect(event).toMatchObject({ type: 'started', effort: 'medium' });
  });

  test('what claude applied wins over what was asked for', async () => {
    const event = await started(async () => ({ applied: { effort: 'high' } }), { effort: 'max' });
    expect(event).toMatchObject({ effort: 'high' });
  });

  test.each([
    ['no such method', undefined],
    ['an error', async () => Promise.reject(new Error('unknown request subtype'))],
    ['no answer', () => new Promise<never>(() => {})],
    ['no effort for the model', async () => ({ applied: { effort: null } })],
    ['another shape', async () => ({ effective: {}, sources: [] })],
    ['nothing', async () => undefined],
    ['not a level', async () => ({ applied: { effort: 'sk-ant-1234' } })],
  ])('%s: the session starts, the effort is not known', async (_name, getSettings) => {
    const event = await started(getSettings);
    expect(event).toMatchObject({ type: 'started' });
    expect(event && 'effort' in event).toBe(false);
  });

  test('asks on the query itself', async () => {
    const query = {
      effort: 'low',
      async getSettings() {
        return { applied: { effort: this.effort } };
      },
    };
    expect(await appliedEffort(query, { now: Date.now, sleep: () => new Promise(() => {}) })).toBe('low');
  });
});
