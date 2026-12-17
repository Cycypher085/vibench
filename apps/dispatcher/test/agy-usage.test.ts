import { expect, it } from 'bun:test';
import { Usage } from '../src/agents/agy/usage.ts';
it('shares the interval, including failed attempts and slow commands', async () => {
  let now = 0,
    calls = 0;
  const first = Promise.withResolvers<unknown[]>();
  const usage = new Usage(() => now);
  const run = async () => {
    calls++;
    if (calls === 1) return first.promise;
    throw Error('offline');
  };
  const pending = usage.read(run);
  now = 300000;
  expect(await usage.read(run)).toBeUndefined();
  first.resolve([]);
  await pending;
  await expect(usage.read(run)).rejects.toThrow('offline');
  now += 299999;
  expect(await usage.read(run)).toBeUndefined();
  expect(calls).toBe(2);
});
