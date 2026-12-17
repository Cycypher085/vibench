import { afterAll, describe, expect, it } from '@vibench/test-kit';
import { claude } from '../src/testing.ts';
import { input, removeCopies, started, world, type World } from './support/device.ts';

// The steps of the package that run after the call that caused them (a runner's answer, a microtask, a
// listener, an event handler): when one throws, the store most likely failed. With the host's onFailure it goes
// there (on the device: only its half of the sessions goes down, D22, step 7 review B1); it is not thrown into
// the event loop, where it would take the whole Dispatcher with it, and not swallowed into a log line that
// carries the SQL's parameters.

afterAll(removeCopies);

async function failing(): Promise<World & { failures: unknown[] }> {
  const failures: unknown[] = [];
  const w = await world({ onFailure: (error) => void failures.push(error) });
  w.connect();
  await w.settle();
  return Object.assign(w, { failures });
}

const readOnly = (w: World) => w.store.client.exec('PRAGMA query_only = 1');

describe('a step after the call fails', () => {
  it('the answer to a send, written when it comes: onFailure has it', async () => {
    const w = await failing();
    await started(w, 'as_1');
    w.device.runner.hold('send');
    expect(input(w, 'as_1', w.uuid()).ok).toBe(true);
    await w.settle();
    readOnly(w);
    w.device.runner.pending('send')[0]!.resolve();
    await w.settle();
    expect(w.failures).toHaveLength(1);
    // drizzle's error, SQLite's under it.
    expect(String((w.failures[0] as Error).cause)).toContain('readonly');
  });

  it('git’s answer for a turn, written when it comes: onFailure has it', async () => {
    const w = await failing();
    await started(w, 'as_1', { options: { observeGit: true } });
    w.device.runner.hold('gitStatus');
    const id = w.uuid();
    input(w, 'as_1', id);
    await w.settle();
    w.emit('as_1', claude.turn({ inputs: [id], reply: 'done' }));
    await w.settle();
    expect(w.device.runner.pending('gitStatus').length).toBeGreaterThan(0);
    readOnly(w);
    for (const command of w.device.runner.pending('gitStatus')) command.resolve();
    await w.settle();
    expect(w.failures.length).toBeGreaterThan(0);
  });

  it('the tick the sync runs after sessions.synced: onFailure has it', async () => {
    const failures: unknown[] = [];
    const w = await world({ onFailure: (error) => void failures.push(error) });
    w.device.sessions.tick = () => {
      throw new Error('the store is gone');
    };
    w.connect();
    await w.settle();
    expect(failures.map(String)).toContain('Error: the store is gone');
  });

  it('an event handler that throws: onFailure has it, nothing is logged with it', async () => {
    const lines: string[] = [];
    const failures: unknown[] = [];
    const w = await world({
      onFailure: (error) => void failures.push(error),
      log: {
        info: () => {},
        warn: (message) => void lines.push(message),
        error: (message) => void lines.push(message),
      },
    });
    w.connect();
    await w.settle();
    w.device.sessions.onEvent('*', () => {
      throw new Error('the store is gone');
    });
    await started(w, 'as_1');
    expect(failures.map(String)).toContain('Error: the store is gone');
    expect(lines).not.toContain('a sessions event handler failed');
  });
});
