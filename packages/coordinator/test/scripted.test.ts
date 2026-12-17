import { describe, expect, it } from '@vibench/test-kit';
import { crdBatches } from '../src/schema.ts';
import { insertEntry } from '../src/store.ts';
import type { Expects } from '../src/types.ts';
import { type Scripted, scripted } from './support/world.ts';

// Step 10 of kb/plans/coordinator/coordinator-loop.md「实施步骤」: the control layer's own rules on the
// scripted Router (spec case 2, 3, 16, 17, 19; 18 is in kick.test.ts).

/** An entry another part of the package would write (phase 6 and on): to the Thread as it is. */
function entry(w: Scripted, id: string, expects: Expects, content: Record<string, unknown>, kind = 'system.event') {
  return insertEntry(w.db, id, {
    at: w.clock.now().toISOString(),
    kind: kind as 'system.event',
    from: 'system',
    to: null,
    expects,
    links: [],
    content,
    byBatch: null,
    byAttempt: null,
    sessionId: null,
    turn: null,
    source: null,
  });
}

const inBatches = (w: Scripted, id: string) =>
  w.batches(id).map((batch) =>
    w
      .thread(id)
      .filter((entry) => entry.inBatch === batch.n)
      .map((entry) => entry.seq),
  );
const processingBatches = (w: Scripted) =>
  w.db
    .select()
    .from(crdBatches)
    .all()
    .filter((batch) => batch.state === 'processing').length;

describe('words while the Router works (spec case 2)', () => {
  it('wait, then go together in one batch, in seq order', async () => {
    const w = await scripted();
    const id = w.create();
    w.say(id, 'one');
    await w.settle();
    for (const words of ['two', 'three', 'four']) w.say(id, words);
    await w.settle();
    expect(w.batches(id)).toHaveLength(1);
    w.router.play();
    await w.settle();
    expect(inBatches(w, id)).toEqual([[1], [2, 3, 4]]);
    expect(w.router.unplayed()[0]!.text.indexOf('two')).toBeLessThan(w.router.unplayed()[0]!.text.indexOf('three'));
  });

  it('however many looks are registered, one batch at a time', async () => {
    const w = await scripted();
    const id = w.create();
    for (let n = 0; n < 20; n++) {
      w.say(id, `words ${n}`);
      if (n % 3 === 0) await w.tick();
      if (n % 5 === 0 && w.router.unplayed().length) w.router.play();
      expect(processingBatches(w)).toBeLessThanOrEqual(1);
    }
    while (w.router.unplayed().length) {
      w.router.play();
      await w.settle();
      expect(processingBatches(w)).toBeLessThanOrEqual(1);
    }
    expect(w.thread(id).filter((row) => row.kind === 'user.message' && row.inBatch === null)).toEqual([]);
  });
});

describe('what wakes the Router (spec case 3)', () => {
  it('entries for reference only: no batch; with one to answer, they go together', async () => {
    const w = await scripted();
    const id = w.create();
    entry(w, id, 'info', { text: 'for reference' });
    entry(w, id, 'info', { text: 'also' });
    await w.tick();
    expect(w.batches(id)).toEqual([]);
    w.say(id, 'now answer');
    await w.settle();
    expect(inBatches(w, id)).toEqual([[1, 2, 3]]);
  });

  it('more than the limit: the earliest first, the rest in the next batch, the Router woken again', async () => {
    const w = await scripted({ batchLimit: 2 });
    const id = w.create();
    for (const text of ['a', 'b', 'c']) entry(w, id, 'info', { text });
    w.say(id, 'answer this');
    await w.settle();
    expect(inBatches(w, id)).toEqual([[1, 2]]);
    w.router.play();
    await w.settle();
    expect(inBatches(w, id)).toEqual([
      [1, 2],
      [3, 4],
    ]);
    w.router.play();
    await w.settle();
    expect(w.batches(id)).toHaveLength(2);
    expect(w.coordinator(id).routerState).toBe('idle');
  });
});

describe('calls and a retry (spec case 16)', () => {
  it('rejected calls and reads are not among what the retry says was done', async () => {
    const w = await scripted();
    const id = w.create();
    w.say(id, 'hello');
    await w.settle();
    w.router.play({
      calls: [
        { tool: 'record_decision', args: { chose: 'Stripe', why: 'they use it' } },
        { tool: 'record_decision', args: { chose: 42 } },
        { tool: 'write_status', args: { next: 'x' } },
        { tool: 'read_status' },
        { tool: 'list', args: { what: 'decisions' } },
      ],
      end: { failed: 'turn_error', sawTurnEnd: true },
    });
    w.retry(id);
    await w.settle();
    const [again] = w.router.unplayed();
    const done = again!.text.slice(w.batches(id)[0]!.text.length);
    expect(done.match(/record_decision/g)).toHaveLength(1);
    expect(done).toContain('D1');
    for (const absent of ['42', 'write_status', 'read_status', 'list']) expect(done).not.toContain(absent);
  });
});

describe('long contents (spec case 17)', () => {
  it("the user's words whole, on the Thread and in the batch; a long record cut in the batch, saying how much", async () => {
    const w = await scripted({ truncateLimit: 100 });
    const id = w.create();
    const record = { text: 'r'.repeat(400) };
    entry(w, id, 'info', record);
    const words = `${'w'.repeat(300)} the end`;
    w.say(id, words);
    await w.settle();
    expect(w.thread(id)[1]!.content).toEqual({ text: words });
    const text = w.batches(id)[0]!.text;
    expect(text).toContain(words);
    expect(text).not.toContain('r'.repeat(100));
    expect(text).toContain(String(JSON.stringify(record).length - 100));
  });
});

describe('without a sessions package (spec case 19)', () => {
  it('words, calls and a new session all go', async () => {
    const w = await scripted();
    expect(w.host.sessions).toBeUndefined();
    const id = w.create();
    w.say(id, 'hello');
    await w.settle();
    const first = w.router.play({
      calls: [{ tool: 'write_status', args: { goal: 'g', summary: 's', next: 'n', title: 't' } }],
    });
    await w.settle();
    w.router.unusable.add(first.sessionId);
    w.say(id, 'again');
    await w.settle();
    const second = w.router.play({ calls: [{ tool: 'record_decision', args: { chose: 'a', why: 'b' } }] });
    await w.settle();
    expect(second.via).toBe('replace');
    expect(second.sessionId).not.toBe(first.sessionId);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'idle', goal: 'g' });
    expect(w.thread(id).filter((row) => row.kind === 'router.call' && !row.rejected)).toHaveLength(2);
  });
});
