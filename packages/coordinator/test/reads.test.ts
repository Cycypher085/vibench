import { describe, expect, it } from '@vibench/test-kit';
import { scripted } from './support/world.ts';

// Step 12 of kb/plans/coordinator/coordinator-loop.md「实施步骤」(「给 host 的入口」): the reads, the change
// notice and recover(). On the scripted Router.

describe('the reads', () => {
  it("the coordinators, newest first; one of them whole, with its Router's state, why and since when", async () => {
    const w = await scripted();
    const a = w.create();
    w.clock.advance(1_000);
    const b = w.create();
    expect(w.coordinators.list().map((row) => row.id)).toEqual([b, a]);
    w.say(a, 'hello');
    await w.settle();
    w.router.play({ end: { failed: 'turn_error', sawTurnEnd: true, error: 'boom' } });
    await w.settle();
    expect(w.coordinators.get(a)).toMatchObject({
      id: a,
      routerState: 'stopped',
      routerReason: { code: 'turn_error', error: 'boom' },
      routerStateSince: w.clock.now().toISOString(),
    });
    expect(w.coordinators.get('crd_none')).toBeNull();
  });

  it('the Thread by seq, a page at a time either way, each entry with its batch', async () => {
    const w = await scripted();
    const id = w.create();
    w.say(id, 'one');
    await w.settle();
    for (const words of ['two', 'three', 'four', 'five']) w.say(id, words);
    await w.settle();
    const seqs = (page: { seq: number }[]) => page.map((entry) => entry.seq);
    expect(seqs(w.coordinators.thread(id))).toEqual([1, 2, 3, 4, 5]);
    expect(seqs(w.coordinators.thread(id, { after: 2, limit: 2 }))).toEqual([3, 4]);
    expect(seqs(w.coordinators.thread(id, { before: 5, limit: 2 }))).toEqual([3, 4]);
    expect(seqs(w.coordinators.thread(id, { limit: 2 }))).toEqual([4, 5]);
    expect(w.coordinators.thread(id).map((entry) => entry.inBatch)).toEqual([1, null, null, null, null]);
  });

  it('a batch with its attempts; the latest n batches, oldest first', async () => {
    const w = await scripted();
    const id = w.create();
    w.say(id, 'one');
    await w.settle();
    w.router.play({ end: { failed: 'turn_error', sawTurnEnd: true } });
    w.retry(id);
    await w.settle();
    w.router.play();
    w.say(id, 'two');
    await w.settle();
    expect(w.coordinators.batch(id, 1)).toMatchObject({
      batch: { n: 1, state: 'done' },
      attempts: [
        { n: 1, outcome: 'failed' },
        { n: 2, outcome: 'replied' },
      ],
    });
    expect(w.coordinators.batch(id, 9)).toBeNull();
    expect(w.coordinators.recentBatches(id, 1).map((one) => one.batch.n)).toEqual([2]);
    expect(w.coordinators.recentBatches(id, 5).map((one) => [one.batch.n, one.attempts.length])).toEqual([
      [1, 2],
      [2, 1],
    ]);
  });

  it('the Status and the Decisions', async () => {
    const w = await scripted();
    const id = w.create();
    expect(w.coordinators.status(id)).toEqual({
      title: null,
      titleSetBy: null,
      goal: null,
      summary: null,
      next: null,
      updatedAt: null,
    });
    w.say(id, 'hello');
    await w.settle();
    w.router.play({
      calls: [
        { tool: 'write_status', args: { goal: 'g', summary: 's', next: 'n', title: 't' } },
        { tool: 'record_decision', args: { chose: 'a', why: 'b' } },
        { tool: 'record_decision', args: { chose: 'c', why: 'd' } },
      ],
    });
    await w.settle();
    expect(w.coordinators.status(id)).toEqual({
      title: 't',
      titleSetBy: 'router',
      goal: 'g',
      summary: 's',
      next: 'n',
      updatedAt: w.clock.now().toISOString(),
    });
    expect(w.coordinators.decisions(id).map((decision) => [decision.n, decision.chose])).toEqual([
      [1, 'a'],
      [2, 'c'],
    ]);
    expect(w.coordinators.status('crd_none')).toBeNull();
  });
});

describe('onChange', () => {
  it('after the commit, never inside it: a listener reading at once sees the change', async () => {
    const w = await scripted();
    const seen: unknown[] = [];
    w.coordinators.onChange((id) => seen.push([id, w.coordinators.thread(id).length]));
    const id = w.create();
    expect(seen).toEqual([]);
    await w.settle();
    expect(seen).toEqual([[id, 0]]);
    w.say(id, 'hello');
    expect(seen).toHaveLength(1);
    await w.settle();
    expect(seen.at(-1)).toEqual([id, 1]);
  });

  it("words that start a batch: told once, after the look's own writes (the Router processing)", async () => {
    const w = await scripted();
    const id = w.create();
    await w.settle();
    const seen: unknown[] = [];
    w.coordinators.onChange((changed) => seen.push([changed, w.coordinator(changed).routerState]));
    w.say(id, 'hello');
    await w.settle();
    expect(w.batches(id)).toHaveLength(1);
    expect(seen).toEqual([[id, 'processing']]);
  });

  it('once per coordinator however many writes, and for changes with no entry (a new reason, resumed)', async () => {
    const w = await scripted();
    const id = w.create();
    w.say(id, 'hello');
    await w.settle();
    const sent = w.router.unplayed()[0]!;
    w.router.waiting(sent, 'device_offline', 1);
    await w.settle();
    const seen: string[] = [];
    w.coordinators.onChange((changed) => seen.push(changed));
    w.say(id, 'two');
    w.say(id, 'three');
    await w.settle();
    expect(seen).toEqual([id]);
    w.router.waiting(sent, 'claude_halted', 2);
    await w.settle();
    expect(w.thread(id)).toHaveLength(4);
    expect(seen).toEqual([id, id]);
    w.router.resumed(sent, 2);
    await w.settle();
    expect(w.coordinator(id).routerState).toBe('processing');
    expect(w.thread(id)).toHaveLength(4);
    expect(seen).toEqual([id, id, id]);
  });

  it('a listener that throws is logged, the others still told; one that stopped listening is not; none after close', async () => {
    const w = await scripted();
    const told: string[] = [];
    w.coordinators.onChange(() => {
      throw new Error('a broken screen');
    });
    const stop = w.coordinators.onChange(() => told.push('stopped'));
    w.coordinators.onChange((id) => told.push(id));
    stop();
    const id = w.create();
    await w.settle();
    expect(told).toEqual([id]);
    expect(w.logs).toContainEqual(expect.objectContaining({ level: 'error', message: 'a change listener failed' }));
    w.coordinators.close();
    w.say(id, 'hello');
    await w.settle();
    expect(told).toEqual([id]);
  });
});

describe('recover', () => {
  it('looks at every open coordinator once: words left unsent by a stop go now; an ended one is not looked at', async () => {
    const w = await scripted();
    const id = w.create();
    const ended = w.create();
    w.coordinators.close();
    w.say(id, 'said just before the stop');
    w.say(ended, 'also');
    w.client.prepare("UPDATE crd_coordinators SET status = 'ended' WHERE id = ?").run(ended);
    const again = w.reopen();
    await w.settle();
    expect(w.batches(id)).toEqual([]);
    const told = new Set<string>();
    again.onChange((changed) => told.add(changed));
    again.recover();
    await w.settle();
    expect([...told]).toEqual([id]);
    expect(w.batches(id)).toHaveLength(1);
    expect(w.coordinator(id).routerState).toBe('processing');
    expect(w.batches(ended)).toEqual([]);
  });

  it('a coordinator still processing is left as it is', async () => {
    const w = await scripted();
    const id = w.create();
    w.say(id, 'hello');
    await w.settle();
    const again = w.reopen();
    again.recover();
    await w.settle();
    expect(w.attempts(id)).toHaveLength(1);
    expect(w.coordinator(id).routerState).toBe('processing');
  });
});

