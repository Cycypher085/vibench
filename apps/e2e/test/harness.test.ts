import { expect, it, vi } from 'vitest';
import { Harness, MAIN_DISPATCHER } from '../src/harness.ts';
import type { Child } from '../src/run.ts';

it('waits for the old Dispatcher to go offline before replacing it, then waits for the new connection', async () => {
  const offline = Promise.withResolvers<void>();
  const online = Promise.withResolvers<void>();
  const old = { stop: vi.fn(async () => undefined) };
  const fresh = {} as Child;
  const waitForDevice = vi.fn((_id: string, state: boolean) => state ? online.promise : offline.promise);
  const startDispatcher = vi.fn(() => fresh);
  const h = Object.assign(Object.create(Harness.prototype) as Harness, {
    dispatcher: old, api: { waitForDevice }, proxy: { url: 'ws://isolated' }, startDispatcher,
  });
  let ready = false;
  const restarted = h.restartMainDispatcher({ signal: 'SIGKILL', env: { CODEX_HOME: '/isolated' } }).then(child => { ready = true; return child; });
  await vi.waitFor(() => expect(waitForDevice).toHaveBeenCalledWith(MAIN_DISPATCHER, false));
  expect(old.stop).toHaveBeenCalledWith('SIGKILL');
  expect(startDispatcher).not.toHaveBeenCalled();
  offline.resolve();
  await vi.waitFor(() => expect(waitForDevice).toHaveBeenCalledWith(MAIN_DISPATCHER, true));
  expect(startDispatcher).toHaveBeenCalledWith(MAIN_DISPATCHER, { serverUrl: 'ws://isolated', env: { CODEX_HOME: '/isolated' } });
  expect(ready).toBe(false);
  online.resolve();
  expect(await restarted).toBe(fresh);
  expect(h.dispatcher).toBe(fresh);
});
