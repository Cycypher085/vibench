import { asc, eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { claude } from '@vibench/sessions/testing';
import { crdNotices } from '../src/schema.ts';
import { recordNotice, updateCoordinator } from '../src/store.ts';
import { directWorld, SETTLE } from './support/direct.ts';
import { ScriptedRouter } from './support/scripted-router.ts';
import { type Scripted, type Seam, scripted, seam } from './support/world.ts';

// 11b of kb/plans/coordinator/http-and-push.md「通知」: the two kinds of notice this phase records (reply,
// flag) with each of their conditions; whether a notice still holds (check), settling and purging. The
// delivery is the Server's (apps/server/test/coordinator-notices.test.ts).

const MIN = 60_000;
const HOUR = 60 * MIN;
const FAR = 1_000 * MIN;
const question = {
  question: 'Which database?',
  impact: 'The schema waits.',
  options: [{ name: 'sqlite' }, { name: 'postgres' }],
  recommend: 'sqlite',
};

const notices = (w: Seam | Scripted, id: string) =>
  w.db
    .select()
    .from(crdNotices)
    .where(eq(crdNotices.coordinatorId, id))
    .orderBy(asc(crdNotices.id))
    .all()
    .map(({ event, ref, occurrence, payload }) => ({ event, ref, occurrence, payload }));

const last = (w: Seam | Scripted, id: string) => w.thread(id).at(-1)!;
const at = (w: Seam | Scripted, ms = 0) => new Date(w.clock.now().getTime() + ms);

async function talking() {
  const w = await scripted();
  const id = w.create();
  w.say(id, 'Start');
  await w.settle();
  const caller = () => w.router.unplayed()[0]!;
  const call = (tool: string, args: unknown) => w.coordinators.callTool(caller(), tool, args);
  return { w, id, call };
}

/** A Worker that did its first turn; the Router has the turn to read (not played). Other clocks far away. */
async function withWorker(tasks: string[] = []) {
  const router = new ScriptedRouter();
  const w = await seam(
    { clockEveryMs: 0, idleRemindMs: FAR, stallSilentMs: FAR, stallTurnMs: FAR, quietMs: FAR, questionRemindMs: FAR },
    router,
  );
  const id = w.create();
  w.say(id, 'Start');
  await w.settle();
  for (const title of tasks) expect(w.call(id, 'create_task', { title, content: title }).ok).toBe(true);
  expect(
    w.call(id, 'open_worker', { name: 'builder', message: 'Build it.', ...(tasks.length ? { task: 'T1' } : {}) }).ok,
  ).toBe(true);
  for (const sent of router.unplayed()) router.play({ end: { replied: 'Opened builder.' } }, sent);
  await w.settle();
  const sessionId = w.coordinators.worker(id, 'builder')!.sessions[0]!.sessionId;
  await w.started(id, { sessionId });
  const input = w.inputs(id, sessionId)[0]!.inputId;
  const finish = async () => {
    w.device.emitAll(sessionId, claude.turn({ inputs: [input], reply: 'Done.' }));
    await w.settle();
    await w.tick(SETTLE);
  };
  return { w, id, router, finish };
}

describe('activity on this Coordinator', () => {
  it.each(['answer', 'worker', 'settled', 'question'] as const)(
    '%s waits for recent activity, never mistaking read progress for input',
    async (why) => {
      const { w, id, call } = await talking();
      w.clock.advance(MIN + 1);
      if (why === 'question') expect(call('ask_user', { questions: [question] }).ok).toBe(true);
      else
        recordNotice(w.db, {
          coordinatorId: id,
          event: 'reply',
          ref: 'E:1',
          occurrence: 1,
          payload: { why, worker: why === 'worker' ? 'w' : null, text: 'Done.' },
          at: at(w).toISOString(),
        });
      const n = w.coordinators.notices.open()[0]!.id;
      const t = at(w).getTime();
      const check = (ms: number) => w.coordinators.notices.check(id, n, new Date(t + ms));
      const checks = () => [4000, 5000, 59000, 60000].map(check);
      expect(checks()).toEqual(['hold', 'live', 'live', 'live']);
      w.clock.advance(1);
      w.coordinators.markRead(id, 'u', 1);
      const other = w.create();
      w.say(other, 'Elsewhere');
      expect(check(5000)).toBe('live');
      w.coordinators.markActive(id, 'u', new Date(t - MIN).toISOString());
      expect(checks()).toEqual(['hold', 'hold', 'hold', 'live']);
      w.coordinators.markActive(id, 'u', new Date(t).toISOString());
      expect(check(5000)).toBe('hold');
      w.coordinators.markActive(id, 'u', at(w).toISOString());
      expect(checks()).toEqual(['seen', 'seen', 'seen', 'seen']);
      expect(check(25 * HOUR)).toBe('expired');
      w.coordinators.end(id);
      expect(check(5000)).toBe('obsolete');
    },
  );

  it('distinguishes the initial message, cancelled words, a new message and an answer during the wait', async () => {
    for (const action of ['answer', 'say']) {
      const { w, id, call } = await talking();
      for (const text of ['First?', 'Second?'])
        expect(call('ask_user', { questions: [{ ...question, question: text }] }).ok).toBe(true);
      const [first, second] = w.coordinators.notices.open();
      const check = (n: number) => w.coordinators.notices.check(id, n, at(w));
      w.clock.advance(5000);
      expect(check(first!.id)).toBe('hold');
      w.coordinators.cancelMessage(id, w.say(id, 'Cancelled'));
      expect(check(first!.id)).toBe('hold');
      if (action === 'answer') {
        w.coordinators.answerGroup(id, w.coordinators.questions(id)[0]!.askedEntry, [{ n: 1, option: 'sqlite' }], 'u');
        expect(check(first!.id)).toBe('obsolete');
      } else w.say(id, 'New words');
      expect(check(second!.id)).toBe('seen');
    }
  });
});

describe('reply notices', () => {
  it('the Router answers the user: one reply notice on the reply, why answer, with its words', async () => {
    const { w, id } = await talking();
    const before = notices(w, id).length;
    w.router.play({ end: { replied: 'Here is the plan.\nStep one.' } });
    await w.settle();
    const reply = last(w, id);
    expect(notices(w, id).slice(before)).toEqual([
      {
        event: 'reply',
        ref: 'E:' + reply.seq,
        occurrence: 1,
        payload: { why: 'answer', worker: null, text: 'Here is the plan.\nStep one.' },
      },
    ]);
  });

  it('a user.answer in the batch is the user talking to the Router too', async () => {
    const { w, id, call } = await talking();
    expect(call('ask_user', { questions: [question] }).ok).toBe(true);
    w.router.play({ end: { replied: 'Asked.' } });
    await w.settle();
    const before = notices(w, id).length;
    w.coordinators.answerGroup(id, w.coordinators.questions(id)[0]!.askedEntry, [{ n: 1, option: 'sqlite' }], 'user-1');
    await w.settle();
    w.router.play({ end: { replied: 'Sqlite it is.' } });
    await w.settle();
    expect(notices(w, id).slice(before)).toMatchObject([
      { event: 'reply', ref: 'E:' + last(w, id).seq, payload: { why: 'answer' } },
    ]);
  });

  it('none for a blank reply, a failed attempt or a reply that comes after it failed', async () => {
    const { w, id } = await talking();
    w.router.play({ end: { replied: '  \n' } });
    await w.settle();
    w.say(id, 'Again');
    await w.settle();
    const failed = w.router.play({ end: { failed: 'turn_error', sawTurnEnd: true } });
    w.router.play({ end: { replied: 'too late' } }, failed);
    await w.settle();
    expect(notices(w, id).filter((n) => n.event === 'reply')).toEqual([]);
  });

  it('a Worker’s turn with Tasks still to do: the Router’s reply is not told', async () => {
    const { w, id, router, finish } = await withWorker(['Build']);
    const before = notices(w, id).length;
    await finish();
    router.play({ end: { replied: 'Builder is done with a part.' } });
    await w.settle();
    expect(notices(w, id).slice(before)).toEqual([]);
  });

  it('everything stopped after it (D245): the reply to the Worker’s turn is told, why settled', async () => {
    const { w, id, router, finish } = await withWorker();
    const before = notices(w, id).length;
    await finish();
    router.play({ end: { replied: 'All done.' } });
    await w.settle();
    expect(notices(w, id).slice(before)).toEqual([
      {
        event: 'reply',
        ref: 'E:' + last(w, id).seq,
        occurrence: 1,
        payload: { why: 'settled', worker: null, text: 'All done.' },
      },
    ]);
  });

  it('the user’s words and the Worker’s turn in one batch, settled after: one notice, why answer', async () => {
    const { w, id, router, finish } = await withWorker();
    w.say(id, 'Status?');
    await w.settle();
    w.say(id, 'And the tests?');
    await finish();
    router.play({ end: { replied: 'Working on it.' } });
    await w.settle();
    const before = notices(w, id).length;
    expect(router.unplayed()).toHaveLength(1);
    router.play({ end: { replied: 'Finished, nothing left.' } });
    await w.settle();
    expect(notices(w, id).slice(before)).toEqual([
      {
        event: 'reply',
        ref: 'E:' + last(w, id).seq,
        occurrence: 1,
        payload: { why: 'answer', worker: null, text: 'Finished, nothing left.' },
      },
    ]);
  });

  it.each([true, false])('notifies the user on a session reply, takeover %s', async (taken) => {
    const t = await directWorld();
    const before = { notices: notices(t.w, t.id).length, attempts: t.attempts() };
    if (taken) t.take();
    t.speak('What did you find?');
    await t.reply('Two typos.');
    const turnEnd = t.turnEnds().at(-1)!;
    expect(notices(t.w, t.id).slice(before.notices)).toEqual([
      {
        event: 'reply',
        ref: 'E:' + turnEnd.seq,
        occurrence: 1,
        payload: { why: 'worker', worker: 'notes', text: 'Two typos.' },
      },
    ]);
    expect(t.attempts()).toBe(before.attempts + Number(!taken));
  });

  it('a Worker’s turn in its session that was interrupted: no notice', async () => {
    const t = await directWorld();
    await t.answer();
    const before = notices(t.w, t.id).length;
    const input = t.sent(t.sayIn('Stop and tell me'));
    t.w.device.emitAll(t.session(), claude.taken(input));
    await t.w.settle();
    expect(t.w.db.transaction((tx) => t.w.sessions.interrupt(tx, t.session()))).toBe('turn');
    await t.w.settle();
    t.w.device.emit(t.session(), claude.text('half'));
    t.w.device.emit(t.session(), claude.result({ inputs: [input], end: 'interrupted' }));
    await t.w.settle();
    expect(t.turnEnds().at(-1)).toMatchObject({ expects: null, content: { outcome: 'interrupted' } });
    expect(notices(t.w, t.id).slice(before)).toEqual([]);
  });
});

// The user's call of 2026-12-14: a turn that asked the user Questions has its Question notice; the Router's
// reply ending that turn is not told as well (it mostly says it asked). The same turn: the attempt that
// replied. A failed attempt's turn has ended (turn_error is a turn's end), its retry is a new input and a
// new turn of the same batch (coordinator-loop.md「Router 的运行」): what it asked is not the retry's.
describe('a reply in a turn that asked Questions', () => {
  const second = { ...question, question: 'Which cache?' };
  const events = (w: Seam | Scripted, id: string, from = 0) =>
    notices(w, id)
      .slice(from)
      .map((n) => n.event);

  it('the Router asks and replies in the same batch: only the Question is told', async () => {
    const { w, id, call } = await talking();
    const before = notices(w, id).length;
    expect(call('ask_user', { questions: [question, second] }).ok).toBe(true);
    w.router.play({ end: { replied: 'I have asked you two questions.' } });
    await w.settle();
    expect(events(w, id, before)).toEqual(['question']);
  });

  it('the reply announcing the Questions before they are asked: the same, a call commits before its turn ends', async () => {
    const { w, id } = await talking();
    const before = notices(w, id).length;
    w.router.play({
      calls: [{ tool: 'ask_user', args: { questions: [question] } }],
      end: { replied: 'Two things first, I will ask you below.\n\n(asked)' },
    });
    await w.settle();
    expect(events(w, id, before)).toEqual(['question']);
  });

  it('asked for a Worker, the user’s words in the batch: only the Question is told', async () => {
    const { w, id, router } = await withWorker(['Build']);
    w.say(id, 'How is builder doing?');
    await w.settle();
    const before = notices(w, id).length;
    const [sent] = router.unplayed();
    router.play(
      {
        calls: [{ tool: 'ask_user', args: { questions: [question], for_worker: 'builder' } }],
        end: { replied: 'Builder needs your call on the database.' },
      },
      sent,
    );
    await w.settle();
    expect(notices(w, id).slice(before)).toMatchObject([{ event: 'question', payload: { forWorker: 'builder' } }]);
  });

  it('asked in an attempt that failed, the retry only replies: the Question and the reply are both told', async () => {
    const { w, id, call } = await talking();
    const before = notices(w, id).length;
    expect(call('ask_user', { questions: [question] }).ok).toBe(true);
    w.router.play({ end: { failed: 'turn_error', sawTurnEnd: true } });
    await w.settle();
    w.retry(id);
    await w.settle();
    w.router.play({ end: { replied: 'Here is the plan.' } });
    await w.settle();
    expect(
      notices(w, id)
        .slice(before)
        .map(({ event, ref }) => ({ event, ref })),
    ).toEqual([
      { event: 'question', ref: 'Q1' },
      { event: 'reply', ref: 'E:' + last(w, id).seq },
    ]);
  });

  it('asked in an attempt that failed, the retry asks again and replies: only the Questions are told', async () => {
    const { w, id, call } = await talking();
    const before = notices(w, id).length;
    expect(call('ask_user', { questions: [question] }).ok).toBe(true);
    w.router.play({ end: { failed: 'turn_error', sawTurnEnd: true } });
    await w.settle();
    w.retry(id);
    await w.settle();
    expect(call('ask_user', { questions: [second] }).ok).toBe(true);
    w.router.play({ end: { replied: 'I have asked you about the cache.' } });
    await w.settle();
    expect(
      notices(w, id)
        .slice(before)
        .map(({ event, ref }) => ({ event, ref })),
    ).toEqual([
      { event: 'question', ref: 'Q1' },
      { event: 'question', ref: 'Q2' },
    ]);
  });

  it('a retry with no Question in the batch replies as before: told', async () => {
    const { w, id } = await talking();
    const before = notices(w, id).length;
    w.router.play({ end: { failed: 'turn_error', sawTurnEnd: true } });
    await w.settle();
    w.retry(id);
    await w.settle();
    w.router.play({ end: { replied: 'Here is the plan.' } });
    await w.settle();
    expect(events(w, id, before)).toEqual(['reply']);
  });

  it('each batch on its own: a reply, then a batch that asks, then the reply to the answer', async () => {
    const { w, id, call } = await talking();
    const before = notices(w, id).length;
    w.router.play({ end: { replied: 'Looking.' } });
    await w.settle();
    const first = last(w, id).seq;
    w.say(id, 'Go on');
    await w.settle();
    expect(call('ask_user', { questions: [question] }).ok).toBe(true);
    w.router.play({ end: { replied: 'Asked you one thing.' } });
    await w.settle();
    w.coordinators.answerGroup(id, w.coordinators.questions(id)[0]!.askedEntry, [{ n: 1, option: 'sqlite' }], 'user-1');
    await w.settle();
    w.router.play({ end: { replied: 'Sqlite it is.' } });
    await w.settle();
    expect(
      notices(w, id)
        .slice(before)
        .map(({ event, ref }) => ({ event, ref })),
    ).toEqual([
      { event: 'reply', ref: 'E:' + first },
      { event: 'question', ref: 'Q1' },
      { event: 'reply', ref: 'E:' + last(w, id).seq },
    ]);
  });

  it('an ask_user that was rejected asked nothing: the reply is told', async () => {
    const { w, id, call } = await talking();
    const before = notices(w, id).length;
    expect(call('ask_user', { questions: [{ ...question, options: [{ name: 'sqlite' }] }] }).ok).toBe(false);
    w.router.play({ end: { replied: 'Which database do you want?' } });
    await w.settle();
    expect(events(w, id, before)).toEqual(['reply']);
  });

  it('asked and cancelled in the same batch: still asked, no reply notice', async () => {
    const { w, id, call } = await talking();
    const before = notices(w, id).length;
    expect(call('ask_user', { questions: [question] }).ok).toBe(true);
    expect(call('cancel_question', { id: 'Q1', reason: 'Found it in the repo' }).ok).toBe(true);
    w.router.play({ end: { replied: 'Never mind, it is sqlite.' } });
    await w.settle();
    expect(events(w, id, before)).toEqual(['question']);
  });

  it('a blocking Flag in the same batch is still told', async () => {
    const { w, id, call } = await talking();
    const before = notices(w, id).length;
    expect(call('ask_user', { questions: [question] }).ok).toBe(true);
    expect(call('create_task', { title: 'Pay', content: 'Pay.' }).ok).toBe(true);
    expect(call('open_flag', { title: 'Card data', impact: 'PCI', blocking: true, links: ['T1'] }).ok).toBe(true);
    w.router.play({ end: { replied: 'Asked, and flagged the card data.' } });
    await w.settle();
    expect(events(w, id, before)).toEqual(['question', 'flag']);
  });
});

describe('flag notices', () => {
  it('blocking when opened, not again for an edit, again after it stopped blocking and blocks once more', async () => {
    const { w, id, call } = await talking();
    expect(call('create_task', { title: 'Pay', content: 'Pay.' }).ok).toBe(true);
    expect(call('open_flag', { title: 'Card data must not touch our server', impact: 'PCI', blocking: true, links: ['T1'] }).ok).toBe(
      true,
    );
    const opened = last(w, id).seq;
    expect(call('update_flag', { id: 'F1', impact: 'PCI scope grows' }).ok).toBe(true);
    expect(call('update_flag', { id: 'F1', blocking: false }).ok).toBe(true);
    expect(call('update_flag', { id: 'F1', blocking: true }).ok).toBe(true);
    const blockedAgain = last(w, id).seq;
    expect(call('open_flag', { title: 'A risk', impact: 'Small', blocking: false }).ok).toBe(true);
    expect(notices(w, id).filter((n) => n.event === 'flag')).toEqual([
      { event: 'flag', ref: 'F1', occurrence: opened, payload: { title: 'Card data must not touch our server' } },
      { event: 'flag', ref: 'F1', occurrence: blockedAgain, payload: { title: 'Card data must not touch our server' } },
    ]);
  });

  it('a non-blocking Flag made blocking: one notice; closing it records none', async () => {
    const { w, id, call } = await talking();
    expect(call('create_task', { title: 'Pay', content: 'Pay.' }).ok).toBe(true);
    expect(call('open_flag', { title: 'A risk', impact: 'Small', blocking: false, links: ['T1'] }).ok).toBe(true);
    expect(call('update_flag', { id: 'F1', blocking: true }).ok).toBe(true);
    const blocked = last(w, id).seq;
    expect(call('update_flag', { id: 'F1', status: 'closed' }).ok).toBe(true);
    expect(notices(w, id).filter((n) => n.event === 'flag')).toEqual([
      { event: 'flag', ref: 'F1', occurrence: blocked, payload: { title: 'A risk' } },
    ]);
  });
});

describe('whether a notice still holds', () => {
  const idOf = (w: Seam | Scripted, id: string, event: string, occurrence?: number) =>
    w.db
      .select()
      .from(crdNotices)
      .where(eq(crdNotices.coordinatorId, id))
      .all()
      .filter((n) => n.event === event && (occurrence === undefined || n.occurrence === occurrence))
      .at(-1)!.id;

  it('a reminder lasts while any group is open, until a newer reminder, expiry or end', async () => {
    const { w, id, call } = await talking();
    for (const q of [question, { ...question, question: 'Which cache?' }])
      expect(call('ask_user', { questions: [q] }).ok).toBe(true);
    const initial = idOf(w, id, 'question');
    const remind = (occurrence: number) => {
      const q = w.coordinators.questions(id)[occurrence - 1]!;
      w.db.transaction((tx) =>
        recordNotice(tx, {
          coordinatorId: id,
          event: 'question_reminder',
          ref: 'Q' + q.n,
          occurrence,
          payload: {
            question: q.question,
            forWorker: null,
            askedEntry: q.askedEntry,
            count: 3 - occurrence,
            waitedMs: HOUR,
          },
          at: at(w).toISOString(),
        }),
      );
      return idOf(w, id, 'question_reminder', occurrence);
    };
    const first = remind(1);
    const check = (n: number) => w.coordinators.notices.check(id, n, at(w));
    expect(check(first)).toBe('live');
    expect(w.coordinators.notices.check(id, first, at(w, 24 * HOUR + 1))).toBe('expired');
    expect(call('cancel_question', { id: 'Q1', reason: 'Resolved' }).ok).toBe(true);
    expect(check(first)).toBe('live');
    const second = remind(2);
    expect(check(first)).toBe('obsolete');
    expect(check(second)).toBe('live');
    expect(w.coordinators.notices.check(id, initial, at(w, MIN))).toBe('live');
    expect(call('cancel_question', { id: 'Q2', reason: 'Resolved' }).ok).toBe(true);
    expect(check(second)).toBe('obsolete');
    expect(call('ask_user', { questions: [question] }).ok).toBe(true);
    expect(check(second)).toBe('live');
    w.coordinators.end(id);
    expect(check(second)).toBe('obsolete');
  });

  it('a question: while one of its group is open and it is the latest; not once answered; not past 24 hours', async () => {
    const { w, id, call } = await talking();
    expect(call('ask_user', { questions: [question, { ...question, question: 'And the cache?' }] }).ok).toBe(true);
    const n = idOf(w, id, 'question');
    expect(w.coordinators.notices.check(id, n, at(w, MIN))).toBe('live');
    expect(w.coordinators.notices.check(id, n, at(w, 24 * HOUR + 1))).toBe('expired');
    w.db.transaction((tx) =>
      recordNotice(tx, {
        coordinatorId: id,
        event: 'question',
        ref: 'Q1',
        occurrence: 2,
        payload: { question: question.question, forWorker: null, askedEntry: 1, count: 2, waitedMs: HOUR },
        at: at(w).toISOString(),
      }),
    );
    expect(w.coordinators.notices.check(id, n, at(w))).toBe('obsolete');
    const again = idOf(w, id, 'question', 2);
    expect(w.coordinators.notices.check(id, again, at(w, MIN))).toBe('live');
    expect(call('cancel_question', { id: 'Q1', reason: 'Settled elsewhere' }).ok).toBe(true);
    expect(w.coordinators.notices.check(id, again, at(w, MIN))).toBe('live');
    w.coordinators.answerGroup(id, w.coordinators.questions(id)[0]!.askedEntry, [{ n: 2, option: 'sqlite' }], 'user-1');
    expect(w.coordinators.notices.check(id, again, at(w))).toBe('obsolete');
  });

  it('a flag: while it blocks and no later block of it was told', async () => {
    const { w, id, call } = await talking();
    expect(call('create_task', { title: 'Pay', content: 'Pay.' }).ok).toBe(true);
    expect(call('open_flag', { title: 'Risk', impact: 'Big', blocking: true, links: ['T1'] }).ok).toBe(true);
    const first = idOf(w, id, 'flag');
    expect(w.coordinators.notices.check(id, first, at(w))).toBe('live');
    expect(call('update_flag', { id: 'F1', blocking: false }).ok).toBe(true);
    expect(w.coordinators.notices.check(id, first, at(w))).toBe('obsolete');
    expect(call('update_flag', { id: 'F1', blocking: true }).ok).toBe(true);
    // Blocking again: the first is not the latest block, the second is told on its own.
    expect(w.coordinators.notices.check(id, first, at(w))).toBe('obsolete');
    const rows = w.db.select().from(crdNotices).where(eq(crdNotices.event, 'flag')).all();
    expect(w.coordinators.notices.check(id, rows.at(-1)!.id, at(w))).toBe('live');
  });

  it('router_stopped: while the Router needs a person for that same stop', async () => {
    const { w, id } = await talking();
    w.router.play({ end: { failed: 'turn_error', sawTurnEnd: true } });
    await w.settle();
    const stop = last(w, id).seq;
    w.db.transaction((tx) => {
      updateCoordinator(tx, id, { routerReason: { ...w.coordinator(id).routerReason!, final: true } });
      recordNotice(tx, {
        coordinatorId: id,
        event: 'router_stopped',
        ref: 'E:' + stop,
        occurrence: 1,
        payload: { code: 'turn_error', batch: 1, attempt: 1 },
        at: at(w).toISOString(),
      });
    });
    const n = idOf(w, id, 'router_stopped');
    expect(w.coordinators.notices.check(id, n, at(w, HOUR + 1))).toBe('live');
    expect(w.coordinators.notices.check(id, n, at(w, 24 * HOUR + 1))).toBe('expired');
    w.retry(id);
    expect(w.coordinators.notices.check(id, n, at(w))).toBe('obsolete');
  });

  it('a reply: an hour; one told as settled no more once a batch follows it', async () => {
    const { w, id, router, finish } = await withWorker();
    await finish();
    router.play({ end: { replied: 'All done.' } });
    await w.settle();
    const n = idOf(w, id, 'reply');
    expect(w.coordinators.notices.check(id, n, at(w, HOUR))).toBe('live');
    expect(w.coordinators.notices.check(id, n, at(w, HOUR + 1))).toBe('expired');
    w.say(id, 'One more thing');
    await w.settle();
    expect(w.coordinators.notices.check(id, n, at(w))).toBe('obsolete');
  });

  it('none of the four once the Coordinator is ended; an unknown notice is obsolete', async () => {
    const { w, id, call } = await talking();
    w.router.play({ end: { replied: 'Looking.' } });
    await w.settle();
    w.say(id, 'Go on');
    await w.settle();
    expect(call('ask_user', { questions: [question] }).ok).toBe(true);
    expect(call('create_task', { title: 'Pay', content: 'Pay.' }).ok).toBe(true);
    expect(call('open_flag', { title: 'Risk', impact: 'Big', blocking: true, links: ['T1'] }).ok).toBe(true);
    w.router.play({ end: { replied: 'Asked and flagged.' } });
    await w.settle();
    // The fourth: a stop that needs a person, as the router_stopped case above makes it.
    w.say(id, 'And then?');
    await w.settle();
    w.router.play({ end: { failed: 'turn_error', sawTurnEnd: true } });
    await w.settle();
    const stop = last(w, id).seq;
    w.db.transaction((tx) => {
      updateCoordinator(tx, id, { routerReason: { ...w.coordinator(id).routerReason!, final: true } });
      recordNotice(tx, {
        coordinatorId: id,
        event: 'router_stopped',
        ref: 'E:' + stop,
        occurrence: 1,
        payload: { code: 'turn_error', batch: 3, attempt: 1 },
        at: at(w).toISOString(),
      });
    });
    const rows = w.db.select().from(crdNotices).where(eq(crdNotices.coordinatorId, id)).all();
    expect(rows.map((r) => r.event).sort()).toEqual(['flag', 'question', 'reply', 'router_stopped']);
    for (const row of rows) expect(w.coordinators.notices.check(id, row.id, at(w, MIN))).toBe('live');
    w.coordinators.end(id);
    for (const row of rows) expect(w.coordinators.notices.check(id, row.id, at(w))).toBe('obsolete');
    expect(w.coordinators.notices.check(id, 999, at(w))).toBe('obsolete');
  });
});

describe('settling and purging', () => {
  it('open() lists those not settled, oldest first; settle once; purge only the settled before the cutoff', async () => {
    const { w, id, call } = await talking();
    expect(call('ask_user', { questions: [question] }).ok).toBe(true);
    expect(call('create_task', { title: 'Pay', content: 'Pay.' }).ok).toBe(true);
    expect(call('open_flag', { title: 'Risk', impact: 'Big', blocking: true, links: ['T1'] }).ok).toBe(true);
    const open = w.coordinators.notices.open();
    expect(open.map((n) => [n.coordinatorId, n.event])).toEqual([
      [id, 'question'],
      [id, 'flag'],
    ]);
    const [q, f] = open;
    const settledAt = at(w);
    expect(w.coordinators.notices.settle(id, q!.id, 'delivered', settledAt)).toBe(true);
    expect(w.coordinators.notices.settle(id, q!.id, 'obsolete', settledAt)).toBe(false);
    expect(w.coordinators.notices.open().map((n) => n.id)).toEqual([f!.id]);
    expect(w.db.select().from(crdNotices).where(eq(crdNotices.id, q!.id)).get()).toMatchObject({
      settledAs: 'delivered',
      settledAt: settledAt.toISOString(),
    });
    expect(w.coordinators.notices.purge(settledAt)).toEqual([]);
    expect(w.coordinators.notices.purge(at(w, 1))).toEqual([{ coordinatorId: id, id: q!.id }]);
    expect(
      w.db
        .select()
        .from(crdNotices)
        .where(eq(crdNotices.coordinatorId, id))
        .all()
        .map((n) => n.id),
    ).toEqual([f!.id]);
  });

  it("a Coordinator's latest notice stays when all are settled, so the next takes a new number", async () => {
    const { w, id, call } = await talking();
    expect(call('ask_user', { questions: [question] }).ok).toBe(true);
    expect(call('create_task', { title: 'Pay', content: 'Pay.' }).ok).toBe(true);
    expect(call('open_flag', { title: 'Risk', impact: 'Big', blocking: true, links: ['T1'] }).ok).toBe(true);
    const [q, f] = w.coordinators.notices.open();
    for (const n of [q!, f!]) w.coordinators.notices.settle(id, n.id, 'delivered', at(w));
    expect(w.coordinators.notices.purge(at(w, 1))).toEqual([{ coordinatorId: id, id: q!.id }]);
    expect(w.coordinators.notices.purge(at(w, 1))).toEqual([]);
    expect(call('ask_user', { questions: [{ ...question, question: 'And the cache?' }] }).ok).toBe(true);
    expect(w.coordinators.notices.open().map((n) => n.id)).toEqual([f!.id + 1]);
  });

  it('what the host deletes with them is in the same transaction: it failing keeps the notices', async () => {
    const { w, id, call } = await talking();
    expect(call('ask_user', { questions: [question] }).ok).toBe(true);
    expect(call('create_task', { title: 'Pay', content: 'Pay.' }).ok).toBe(true);
    expect(call('open_flag', { title: 'Risk', impact: 'Big', blocking: true, links: ['T1'] }).ok).toBe(true);
    const [q, f] = w.coordinators.notices.open();
    for (const n of [q!, f!]) w.coordinators.notices.settle(id, n.id, 'delivered', at(w));
    const seen: unknown[] = [];
    expect(() =>
      w.coordinators.notices.purge(at(w, 1), (_tx, gone) => {
        seen.push(gone);
        throw new Error('down');
      }),
    ).toThrow('down');
    expect(seen).toEqual([[{ coordinatorId: id, id: q!.id }]]);
    expect(w.db.select().from(crdNotices).where(eq(crdNotices.coordinatorId, id)).all()).toHaveLength(2);
  });
});
