import { and, asc, eq, inArray } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { questionNextAt } from '../src/clocks/questions.ts';
import { MAX_SPAN_MS } from '../src/context.ts';
import { crdNotices, crdQuestions } from '../src/schema.ts';
import { recordNotice } from '../src/store.ts';
import { scripted } from './support/world.ts';

// Initial notices belong to groups. The reminder clock and backoff belong to the Coordinator.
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
          inArray(crdNotices.event, ['question', 'question_reminder']),
          ref ? eq(crdNotices.ref, ref) : undefined,
        ),
      )
      .orderBy(asc(crdNotices.id))
      .all();
  const quiet = () => ({
    thread: w.thread(id).at(-1)?.seq,
    batches: w.batches(id).length,
    unplayed: w.router.unplayed().length,
  });
  return { w, id, sent, ask, notices, quiet };
}

describe('when the next notice is due', () => {
  const limits = { questionRemindMs: REMIND, backoffCapMs: CAP };
  it('after k reminders: the time limit times two to the k, from the base; never past the cap', () => {
    expect(questionNextAt(T0, 0, null, limits)).toBe(at(REMIND));
    expect(questionNextAt(T0, 1, null, limits)).toBe(at(2 * REMIND));
    expect(questionNextAt(T0, 2, null, limits)).toBe(at(4 * REMIND));
    expect(questionNextAt(T0, 11, null, limits)).toBe(at(CAP));
  });

  it('not before a time limit after a reopen', () => {
    expect(questionNextAt(T0, 2, at(60 * MIN), limits)).toBe(at(70 * MIN));
    expect(questionNextAt(T0, 2, at(10 * MIN), limits)).toBe(at(4 * REMIND));
  });
});

describe('the Question clock', () => {
  it('a group of two open past the time limit: one notice more, its first Question, how long, how many; nothing else', async () => {
    const { w, notices, quiet } = await asked();
    expect(notices()).toMatchObject([{ event: 'question', ref: 'Q1', occurrence: 1 }]);
    const before = quiet();
    await w.tick(REMIND - 1);
    expect(notices()).toHaveLength(1);
    await w.tick(1);
    expect(notices()).toMatchObject([
      { event: 'question', ref: 'Q1', occurrence: 1 },
      {
        ref: 'Q1',
        event: 'question_reminder',
        occurrence: 1,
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
      event: 'question_reminder',
      occurrence: 2,
      createdAt: at(3 * REMIND),
      payload: { waitedMs: 3 * REMIND },
    });
    await w.tick(4 * REMIND - 1);
    expect(notices()).toHaveLength(3);
    await w.tick(1);
    expect(notices().map((n) => [n.event, n.occurrence, n.createdAt])).toEqual([
      ['question', 1, T0],
      ['question_reminder', 1, at(REMIND)],
      ['question_reminder', 2, at(3 * REMIND)],
      ['question_reminder', 3, at(7 * REMIND)],
    ]);
  });

  it('the first Question of the group cancelled, the second open: the same ref, the open one asked about', async () => {
    const { w, sent, notices } = await asked();
    expect(w.call(sent, 'cancel_question', { id: 'Q1', reason: 'Settled elsewhere' }).ok).toBe(true);
    await w.tick(REMIND);
    expect(notices().at(-1)).toMatchObject({
      ref: 'Q1',
      event: 'question_reminder',
      occurrence: 1,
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

  it('three groups share the latest schedule and show the oldest wait, without a turn', async () => {
    const { w, ask, notices, quiet } = await asked();
    await w.tick(MIN);
    expect(ask([3]).ok).toBe(true);
    await w.tick(MIN);
    expect(ask([4, 5]).ok).toBe(true);
    expect(notices().map((n) => [n.event, n.ref, n.occurrence])).toEqual([
      ['question', 'Q1', 1],
      ['question', 'Q3', 1],
      ['question', 'Q4', 1],
    ]);
    const before = quiet();
    for (const [k, elapsed] of [10, 30, 70].entries()) {
      await w.tick(REMIND * 2 ** k - 1);
      expect(notices()).toHaveLength(3 + k);
      await w.tick(1);
      expect(notices()).toHaveLength(4 + k);
      expect(notices().at(-1)).toMatchObject({
        event: 'question_reminder',
        ref: 'Q1',
        occurrence: k + 1,
        createdAt: at((elapsed + 2) * MIN),
        payload: { count: 5, question: 'Question 1?', waitedMs: (elapsed + 2) * MIN },
      });
      expect(quiet()).toEqual(before);
    }
  });

  it('a fresh group resets the interval even if cancelled, but not the occurrence', async () => {
    const { w, ask, sent, notices, quiet } = await asked();
    await w.tick(REMIND);
    await w.tick(2 * REMIND);
    await w.tick(MIN);
    expect(ask([3]).ok).toBe(true);
    expect(w.call(sent, 'cancel_question', { id: 'Q3', reason: 'Resolved' }).ok).toBe(true);
    const before = quiet();
    for (const [i, span] of [REMIND, 2 * REMIND].entries()) {
      await w.tick(span - 1);
      expect(notices()).toHaveLength(4 + i);
      await w.tick(1);
      expect(notices().at(-1)).toMatchObject({ event: 'question_reminder', occurrence: 3 + i, ref: 'Q1' });
      expect(quiet()).toEqual(before);
    }
  });

  it('a seen new group still resets backoff and waits from the last input', async () => {
    const { w, id, ask, notices } = await asked(1);
    w.coordinators.markRead(id, 'alice', 1);
    await w.tick(REMIND);
    await w.tick(MIN);
    expect(ask([2]).ok).toBe(true);
    const q = notices().at(-1)!;
    await w.tick(1000);
    w.coordinators.markActive(id, 'alice', w.clock.now().toISOString());
    expect(w.coordinators.notices.check(id, q.id, w.clock.now())).toBe('seen');
    expect(w.coordinators.notices.settle(id, q.id, 'seen', w.clock.now())).toBe(true);
    await w.tick(REMIND - 1);
    expect(notices()).toHaveLength(3);
    await w.tick(1);
    expect(notices().at(-1)).toMatchObject({ event: 'question_reminder', createdAt: at(2 * REMIND + MIN + 1000) });
  });

  it.each(['say', 'answerGroup', 'markRead', 'markActive'])(
    '%s postpones by the full current interval',
    async (action) => {
      const { w, id, ask, notices, quiet } = await asked(1);
      if (action === 'markActive') w.coordinators.markRead(id, 'alice', 1);
      await w.tick(MIN);
      expect(ask([2]).ok).toBe(true);
      await w.tick(REMIND);
      await w.tick(2 * REMIND);
      await w.tick(MIN);
      if (action === 'say') w.say(id, 'Still deciding.');
      if (action === 'answerGroup')
        w.coordinators.answerGroup(id, w.coordinators.questions(id)[0]!.askedEntry, [{ n: 1, option: 'a' }], 'alice');
      if (action === 'markRead') w.coordinators.markRead(id, 'alice', 1);
      if (action === 'markActive') w.coordinators.markActive(id, 'alice', w.clock.now().toISOString());
      await w.settle();
      // Finish the turn caused by the user's words before measuring what the clock does.
      for (const turn of w.router.unplayed()) w.router.play({}, turn);
      await w.settle();
      const before = quiet();
      await w.tick(4 * REMIND - 1);
      expect(notices()).toHaveLength(4);
      await w.tick(1);
      expect(notices()).toHaveLength(5);
      expect(notices().at(-1)).toMatchObject({
        event: 'question_reminder',
        occurrence: 3,
        ref: action === 'answerGroup' ? 'Q2' : 'Q1',
        payload: action === 'answerGroup' ? { count: 1, waitedMs: 71 * MIN } : { count: 2, waitedMs: 72 * MIN },
      });
      expect(quiet()).toEqual(before);
    },
  );

  it('a cancelled message does not postpone the reminder', async () => {
    const { w, id, notices } = await asked();
    await w.tick(MIN);
    w.coordinators.cancelMessage(id, w.say(id, 'Never mind'));
    await w.tick(REMIND - MIN);
    expect(notices().at(-1)).toMatchObject({ event: 'question_reminder', createdAt: at(REMIND) });
  });

  it('skipping the remaining Question stops reminders', async () => {
    const { w, id, notices } = await asked();
    await w.tick(REMIND);
    w.coordinators.answerGroup(id, w.coordinators.questions(id)[0]!.askedEntry, [{ n: 1, option: 'a' }], 'alice');
    await w.tick(CAP);
    expect(notices().map((n) => n.event)).toEqual(['question', 'question_reminder']);
  });

  it('legacy occurrences do not count toward the new backoff or collide with the first reminder', async () => {
    const { w, id, notices } = await asked();
    const initial = notices()[0]!;
    for (const occurrence of [2, 3]) {
      w.db.transaction((tx) =>
        recordNotice(tx, {
          coordinatorId: id,
          event: 'question',
          ref: initial.ref,
          occurrence,
          payload: initial.payload,
          at: at(occurrence * MIN),
        }),
      );
    }
    await w.tick(REMIND);
    expect(notices()).toHaveLength(4);
    expect(notices().at(-1)).toMatchObject({ event: 'question_reminder', occurrence: 1, ref: 'Q1' });
    expect(w.logs.filter((line) => line.level === 'error')).toEqual([]);
  });

  it('a group asked long before this step, never noted again: one notice at the first tick, then doubling', async () => {
    const { w, notices } = await asked();
    await w.tick(3 * 24 * 60 * MIN);
    for (let i = 0; i < 10; i++) await w.tick(MIN);
    expect(notices().map((n) => [n.event, n.occurrence])).toEqual([
      ['question', 1],
      ['question_reminder', 1],
    ]);
    expect(notices()[1]!.createdAt).toBe(at(3 * 24 * 60 * MIN));
    await w.tick(2 * REMIND - 10 * MIN);
    expect(notices().map((n) => [n.event, n.occurrence])).toEqual([
      ['question', 1],
      ['question_reminder', 1],
      ['question_reminder', 2],
    ]);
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
    expect(notices().map((n) => [n.event, n.occurrence])).toEqual([
      ['question', 1],
      ['question_reminder', 1],
    ]);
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
    expect(notices().map((n) => [n.event, n.ref, n.occurrence])).toEqual([['question_reminder', 'Q1', 1]]);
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
