import { describe, expect, it, vi } from '@vibench/test-kit';
import { scripted } from './support/world.ts';

// Step 3 of kb/plans/coordinator/coordinator-loop.md「实施步骤」: the look a write registers (K11,
// 「事务和「提交之后」」). It runs after the current synchronous code and decides from the database:
// a rolled back transaction leaves it nothing to act on; many registrations make one look; a look
// that throws is logged and does not crash anything; tick looks again where one was missed.

describe('the look after a write', () => {
  it('does not act on a rolled back write', async () => {
    const w = await scripted();
    const id = w.create();
    w.say(id, 'first');
    await w.settle();
    w.say(id, 'second');
    await w.settle();
    // The reply registers a look and is rolled back: the Router is still processing, so no batch for "second".
    w.router.play({ end: { replied: 'ok' }, rollback: true });
    await w.settle();
    expect(w.batches(id)).toHaveLength(1);
    expect(w.coordinator(id).routerState).toBe('processing');
    expect(w.thread(id).map((entry) => entry.seq)).toEqual([1, 2]);
    // Played again, for real: the reply is the next seq (none was used by the rolled back one), and "second" goes.
    w.router.play({ end: { replied: 'ok' } });
    await w.settle();
    expect(w.thread(id).map((entry) => [entry.seq, entry.kind])).toEqual([
      [1, 'user.message'],
      [2, 'user.message'],
      [3, 'router.turn_end'],
    ]);
    expect(w.batches(id)).toHaveLength(2);
  });

  it('looks once at a coordinator however many times it was registered', async () => {
    const w = await scripted();
    const id = w.create();
    const transactions = vi.spyOn(w.db, 'transaction');
    for (let at = 0; at < 5; at++) w.say(id, `words ${at}`);
    expect(transactions).toHaveBeenCalledTimes(5);
    await w.settle();
    // The five words, then one look.
    expect(transactions).toHaveBeenCalledTimes(6);
    expect(w.batches(id)).toHaveLength(1);
    expect(w.thread(id).filter((entry) => entry.inBatch === 1)).toHaveLength(5);
  });

  it('logs a look that throws, crashes nothing, and the next tick goes on', async () => {
    const w = await scripted();
    const id = w.create();
    const random = w.host.random;
    w.host.random = () => {
      throw new Error('the host broke');
    };
    w.say(id, 'hello');
    await w.settle();
    expect(w.batches(id)).toEqual([]);
    expect(w.logs).toContainEqual(
      expect.objectContaining({
        level: 'error',
        fields: expect.objectContaining({ coordinatorId: id, error: expect.stringContaining('the host broke') }),
      }),
    );
    w.host.random = random;
    await w.tick(5_000);
    expect(w.batches(id)).toHaveLength(1);
    expect(w.coordinator(id).routerState).toBe('processing');
  });

  it('is not run after close', async () => {
    const w = await scripted();
    const id = w.create();
    w.say(id, 'hello');
    w.coordinators.close();
    await w.settle();
    expect(w.batches(id)).toEqual([]);
  });
});

describe('tick', () => {
  it('looks at an open coordinator whose Router is idle and has words to take, and at no other', async () => {
    // The clocks of 10b run a transaction per coordinator and clock of their own (test/clocks.test.ts): none here.
    const w = await scripted({ clocks: [] });
    const waiting = w.create();
    const busy = w.create();
    const quiet = w.create();
    w.say(busy, 'busy');
    await w.settle();
    w.say(busy, 'more');
    // Words written with nobody looking (the look was lost): only tick finds them.
    w.coordinators.close();
    w.say(waiting, 'left');
    await w.settle();
    const fresh = w.reopen();
    const transactions = vi.spyOn(w.db, 'transaction');
    fresh.tick();
    await w.settle();
    // One look, at the one with words and an idle Router; and the Router's clock (10a) of the busy one,
    // whose Router is not idle, in a transaction of its own. Nothing for the quiet one.
    expect(transactions).toHaveBeenCalledTimes(2);
    expect(w.batches(waiting)).toHaveLength(1);
    expect(w.batches(busy)).toHaveLength(1);
    expect(w.batches(quiet)).toEqual([]);
  });
});
