import { and, asc, eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { questionNextAt } from '../src/clocks/questions.ts';
import { MAX_SPAN_MS } from '../src/context.ts';
import { crdNotices, crdQuestions } from '../src/schema.ts';
import { scripted } from './support/world.ts';

// Questions waiting (kb/plans/coordinator/clocks-and-recovery.md「时钟」「Question」, B4; criterion 14): a
// group with a Question still open, past questionRemindMs since it was asked or last noted, gets one more
// notice in crd_notices (a person is to be told again; delivering it is 11b's). The count and when come from
// the notices themselves. The Router is not woken; nothing goes in the Thread.

const MIN = 60_000;
const REMIND = 10 * MIN;
const CAP = 24 * 60 * MIN;
const T0 = '2026-12-01T10:00:00.000Z';
const at = (ms: number) => new Date(Date.parse(T0) + ms).toISOString();

const question = (n: number) => ({
  question: `Question ${n}?`,
  impact: 'The work waits.',
  options: [{ name: 'a' }, { name: 'b' }],
  recommend: 'a',
});

/** A coordinator whose Router asked a group of `size` Questions at T0 (the Router's batch still open). */
async function asked(size = 2, options: { backoffCapMs?: number; questionRemindMs?: number } = {}) {
  const w = await scripted({ clockEveryMs: 0, questionRemindMs: REMIND, quietMs: 1_000 * 60 * MIN, ...options });
  const id = w.create();
  w.say(id, 'Start');
  await w.settle();
  const sent = w.router.unplayed()[0]!;
  const ask = (n: number[]) => w.call(sent, 'ask_user', { questions: n.map(question) });
  expect(ask(Array.from({ length: size }, (_, i) => i + 1)).ok).toBe(true);
  w.router.play({}, sent);
  await w.settle();
  const notices = (ref?: string) =>
    w.db
      .select()
      .from(crdNotices)
      .where(
        and(
          eq(crdNotices.coordinatorId, id),
          eq(crdNotices.event, 'question'),
          ref ? eq(crdNotices.ref, ref) : undefined,
        ),
      )
      .orderBy(asc(crdNotices.id))
      .all();
  const quiet = () => ({
    thread: w.thread(id).length,
    batches: w.batches(id).length,
    unplayed: w.router.unplayed().length,
  });
  return { w, id, sent, ask, notices, quiet };
}

describe('when the next notice is due', () => {
  const limits = { questionRemindMs: REMIND, backoffCapMs: CAP };
  it('after the n-th: the time limit times two to the n less one, from the last; never past the cap', () => {
    expect(questionNextAt(1, T0, null, limits)).toBe(at(REMIND));
    expect(questionNextAt(2, T0, null, limits)).toBe(at(2 * REMIND));
    expect(questionNextAt(3, T0, null, limits)).toBe(at(4 * REMIND));
    expect(questionNextAt(12, T0, null, limits)).toBe(at(CAP));
  });

  it('not before a time limit after a reopen', () => {
    expect(questionNextAt(3, T0, at(60 * MIN), limits)).toBe(at(70 * MIN));
    expect(questionNextAt(3, T0, at(10 * MIN), limits)).toBe(at(4 * REMIND));
  });
});

describe('the Question clock', () => {
  it('a group of two open past the time limit: one notice more, its first Question, how long, how many; nothing else', async () => {
    const { w, notices, quiet } = await asked();
    expect(notices()).toMatchObject([{ ref: 'Q1', occurrence: 1 }]);
    const before = quiet();
    await w.tick(REMIND - 1);
    expect(notices()).toHaveLength(1);
    await w.tick(1);
    expect(notices()).toMatchObject([
      { ref: 'Q1', occurrence: 1 },
      {
        ref: 'Q1',
        occurrence: 2,
        createdAt: at(REMIND),
        payload: { question: 'Question 1?', forWorker: null, count: 2, waitedMs: REMIND },
      },
    ]);
    expect(quiet()).toEqual(before);
  });

  it('still not answered: the next after twice the span, then four times', async () => {
    const { w, notices } = await asked();
    await w.tick(REMIND);
    await w.tick(2 * REMIND - 1);
    expect(notices()).toHaveLength(2);
    await w.tick(1);
    expect(notices().at(-1)).toMatchObject({
      occurrence: 3,
      createdAt: at(3 * REMIND),
      payload: { waitedMs: 3 * REMIND },
    });
    await w.tick(4 * REMIND - 1);
    expect(notices()).toHaveLength(3);
    await w.tick(1);
    expect(notices().map((n) => [n.occurrence, n.createdAt])).toEqual([
      [1, T0],
      [2, at(REMIND)],
      [3, at(3 * REMIND)],
      [4, at(7 * REMIND)],
    ]);
  });

  it('the first Question of the group cancelled, the second open: the same ref, the open one asked about', async () => {
    const { w, sent, notices } = await asked();
    expect(w.call(sent, 'cancel_question', { id: 'Q1', reason: 'Settled elsewhere' }).ok).toBe(true);
    await w.tick(REMIND);
    expect(notices().at(-1)).toMatchObject({
      ref: 'Q1',
      occurrence: 2,
      payload: { question: 'Question 2?', count: 1 },
    });
  });

  it('answered: no notice any more (all cancelled: see the last)', async () => {
    const { w, id, notices } = await asked();
    await w.tick(REMIND);
    const askedEntry = w.coordinators.questions(id)[0]!.askedEntry;
    w.coordinators.answerGroup(
      id,
      askedEntry,
      [
        { n: 1, option: 'a' },
        { n: 2, option: 'b' },
      ],
      'alice',
    );
    await w.settle();
    for (let hour = 0; hour < 10; hour++) await w.tick(60 * MIN);
    expect(notices()).toHaveLength(2);
  });

  it('two groups count each its own', async () => {
    const { w, ask, notices } = await asked();
    await w.tick(5 * MIN);
    expect(ask([3]).ok).toBe(true);
    await w.tick(5 * MIN);
    expect(notices().map((n) => [n.ref, n.occurrence])).toEqual([
      ['Q1', 1],
      ['Q3', 1],
      ['Q1', 2],
    ]);
    await w.tick(5 * MIN);
    expect(notices().map((n) => [n.ref, n.occurrence])).toEqual([
      ['Q1', 1],
      ['Q3', 1],
      ['Q1', 2],
      ['Q3', 2],
    ]);
  });

  it('a group asked long before this step, never noted again: one notice at the first tick, then doubling', async () => {
    const { w, notices } = await asked();
    await w.tick(3 * 24 * 60 * MIN);
    for (let i = 0; i < 10; i++) await w.tick(MIN);
    expect(notices().map((n) => n.occurrence)).toEqual([1, 2]);
    expect(notices()[1]!.createdAt).toBe(at(3 * 24 * 60 * MIN));
    await w.tick(2 * REMIND - 10 * MIN);
    expect(notices().map((n) => n.occurrence)).toEqual([1, 2, 3]);
  });

  it('after a reopen: not before a time limit from it', async () => {
    const { w, id, notices } = await asked();
    w.coordinators.end(id);
    await w.tick(2 * 24 * 60 * MIN);
    w.coordinators.reopen(id);
    await w.settle();
    await w.tick(REMIND - 1);
    expect(notices()).toHaveLength(1);
    await w.tick(1);
    expect(notices().map((n) => n.occurrence)).toEqual([1, 2]);
  });

  it('the longest accepted time limit and cap, after a reopen: nothing thrown, no notice', async () => {
    const { w, id, notices } = await asked(1, { questionRemindMs: MAX_SPAN_MS, backoffCapMs: MAX_SPAN_MS });
    w.coordinators.end(id);
    w.coordinators.reopen(id);
    await w.settle();
    await w.tick(5_000);
    await w.tick(5_000);
    expect(w.logs.filter((line) => line.level === 'error')).toEqual([]);
    expect(notices()).toHaveLength(1);
  });

  it('a group with no notice row at all (it should have one): counted as noted once when asked, nothing thrown', async () => {
    const { w, id, notices } = await asked();
    w.db.delete(crdNotices).where(eq(crdNotices.coordinatorId, id)).run();
    await w.tick(REMIND);
    expect(notices().map((n) => [n.ref, n.occurrence])).toEqual([['Q1', 2]]);
    expect(w.logs.filter((line) => line.level === 'error')).toEqual([]);
  });

  it('the span never past backoffCapMs', async () => {
    const { w, notices } = await asked(1, { backoffCapMs: 15 * MIN });
    await w.tick(REMIND);
    await w.tick(15 * MIN);
    await w.tick(15 * MIN);
    expect(notices().map((n) => n.createdAt)).toEqual([T0, at(REMIND), at(REMIND + 15 * MIN), at(REMIND + 30 * MIN)]);
  });

  it('only the open ones count: a group whose Questions are all cancelled is left alone', async () => {
    const { w, sent, notices } = await asked();
    for (const q of ['Q1', 'Q2'])
      expect(w.call(sent, 'cancel_question', { id: q, reason: 'No longer needed' }).ok).toBe(true);
    await w.tick(10 * REMIND);
    expect(notices()).toHaveLength(1);
    expect(
      w.db
        .select()
        .from(crdQuestions)
        .all()
        .map((q) => q.status),
    ).toEqual(['cancelled', 'cancelled']);
  });
});
