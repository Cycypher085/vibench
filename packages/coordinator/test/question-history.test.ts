import { describe, expect, it } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import { crdEntries } from '../src/schema.ts';
import { currentSession } from '../src/workers/sessions.ts';
import { ScriptedRouter } from './support/scripted-router.ts';
import { seam } from './support/world.ts';

// Looking back at what the user was asked (kb/plans/2026-12-22-question-history/index.md): what work each
// Question was about as it stood then, and what is read of a group when it is opened.

const question = {
  question: 'Which?',
  impact: 'Work waits.',
  options: [{ name: 'a' }, { name: 'b' }],
  recommend: 'a',
};

async function start() {
  const router = new ScriptedRouter();
  const w = await seam({}, router);
  const id = w.create();
  w.say(id, 'go');
  await w.settle();
  const call = (tool: string, args: unknown) => {
    const result = w.call(id, tool, args, router.sent.at(-1)!.sessionId);
    expect(result).toMatchObject({ ok: true });
  };
  for (const title of ['First', 'Second', 'Third']) call('create_task', { title, content: title });
  const session = (name: string) => currentSession(w.db, id, name)!.sessionId;
  const open = async (name: string, task?: string) => {
    call('open_worker', { name, message: 'go', ...(task && { task }) });
    await w.settle();
    await w.started(id, { sessionId: session(name) });
  };
  const give = (name: string, task: string) => call('message_worker', { name, message: 'Next.', task });
  /** The Router ends its turn; what came meanwhile is its next batch. */
  const next = async () => {
    router.play();
    await w.settle();
  };
  const reply = (name: string, words = 'Done.') => w.turn(id, { sessionId: session(name), reply: words });
  const ask = (forWorker?: string, count = 1) => {
    call('ask_user', {
      questions: Array.from({ length: count }, () => question),
      ...(forWorker && { for_worker: forWorker }),
    });
    return w.coordinators.questions(id).at(-1)!;
  };
  const propose = (name: string, count = 1) =>
    expect(
      w.call(id, 'propose_questions', { questions: Array.from({ length: count }, () => question) }, session(name)).ok,
    ).toBe(true);
  const about = (n: number) => w.coordinators.questionReferences(id).get(n)!.about;
  const row = (n: number) => w.coordinators.question(id, n)!;
  const group = (n: number) => w.coordinators.questionGroup(id, row(n).askedEntry);
  const answer = (n: number, inputs: { n: number; option?: string; text?: string }[], note?: string) =>
    w.coordinators.answerGroup(id, row(n).askedEntry, inputs, 'alice', note);
  const at = (seq: number) => w.coordinators.entry(id, seq)!.at;
  return { w, id, call, open, give, next, reply, ask, propose, about, row, group, answer, at };
}

describe('what work a Question was about', () => {
  it('asked for a Worker: its Task then, whatever it was given and finished since', async () => {
    const t = await start();
    await t.open('maker', 'T1');
    t.ask('maker');
    expect(t.about(1)).toEqual({ worker: 'maker', task: 'T1' });
    // Several in hand: the one given last.
    t.w.clock.advance(1000);
    t.give('maker', 'T2');
    t.ask('maker');
    const seq = t.w.say(t.id, 'fine');
    await t.next();
    t.w.clock.advance(1000);
    t.call('set_task_status', { id: 'T2', status: 'done', approval_entry: 'E:' + seq });
    t.w.clock.advance(1000);
    // T1 is the one still in hand.
    t.ask('maker');
    t.give('maker', 'T3');
    expect([1, 2, 3].map(t.about)).toEqual([
      { worker: 'maker', task: 'T1' },
      { worker: 'maker', task: 'T2' },
      { worker: 'maker', task: 'T1' },
    ]);
  });

  it('proposed by a Worker: its Task as it proposed, not as the Coordinator sent it', async () => {
    const t = await start();
    await t.open('maker', 'T1');
    t.propose('maker');
    t.give('maker', 'T2');
    expect(t.about(1)).toEqual({ worker: 'maker', task: 'T1' });
    t.call('ask_user', { release: ['Q1'] });
    expect(t.row(1).askedEntry).not.toBe(t.row(1).proposedEntry);
    expect(t.about(1)).toEqual({ worker: 'maker', task: 'T1' });
  });

  it('never given a Task: the Worker alone', async () => {
    const t = await start();
    await t.open('maker');
    t.ask('maker');
    expect(t.about(1)).toEqual({ worker: 'maker', task: null });
    t.give('maker', 'T1');
    expect(t.about(1)).toEqual({ worker: 'maker', task: null });
  });

  it("the Coordinator's own: the one Worker whose reply it asked from, none of several, none without", async () => {
    const t = await start();
    await t.open('maker', 'T1');
    await t.open('tester', 'T2');
    // Asked from the user's words alone.
    t.ask();
    await t.next();
    await t.reply('maker');
    t.ask();
    await t.next();
    await Promise.all([t.reply('maker'), t.reply('tester')]);
    t.w.say(t.id, 'And?');
    await t.next();
    t.ask();
    expect([1, 2, 3].map(t.about)).toEqual([
      { worker: null, task: null },
      { worker: 'maker', task: 'T1' },
      { worker: null, task: null },
    ]);
  });

  it("the Coordinator's own after two replies of one Worker: still the one", async () => {
    const t = await start();
    await t.open('maker', 'T1');
    await t.reply('maker', 'Half.');
    t.give('maker', 'T1');
    await t.w.settle();
    await t.reply('maker', 'All.');
    await t.next();
    t.ask();
    expect(t.about(1)).toEqual({ worker: 'maker', task: 'T1' });
  });
});

describe('a group opened', () => {
  it('asked right away: when, and the submission with its note, whichever of its Questions were skipped', async () => {
    const t = await start();
    t.ask(undefined, 3);
    const { askedEntry } = t.row(1);
    expect(t.group(1)).toEqual({ askedAt: t.at(askedEntry), answer: null });
    t.call('cancel_question', { id: 'Q1', reason: 'Settled.' });
    t.w.clock.advance(60_000);
    const seq = t.answer(1, [{ n: 3, option: 'b' }], '  两题\n一起看  ');
    // Another group and its answer are not this one's.
    t.ask();
    t.answer(4, [{ n: 4, option: 'a' }], '别的');
    expect(t.group(1)).toEqual({ askedAt: t.at(askedEntry), answer: { seq, note: '  两题\n一起看  ' } });
  });

  it('proposed: no time until it is sent, then the time of that and not of the proposal', async () => {
    const t = await start();
    await t.open('maker');
    t.propose('maker', 2);
    expect(t.group(1)).toEqual({ askedAt: null, answer: null });
    t.w.clock.advance(60_000);
    t.call('ask_user', { release: ['Q1'] });
    expect(t.group(1)).toEqual({ askedAt: t.at(t.row(1).askedEntry), answer: null });
    expect(t.at(t.row(1).askedEntry)).not.toBe(t.row(1).createdAt);
    // What was not sent with it is a group of its own.
    expect(t.group(2)).toEqual({ askedAt: null, answer: null });
    t.call('cancel_question', { id: 'Q2', reason: 'No need.' });
    expect(t.group(2)).toEqual({ askedAt: null, answer: null });
  });

  it('every one cancelled, or answered without a note, or before there were groups', async () => {
    const t = await start();
    t.ask();
    t.call('cancel_question', { id: 'Q1', reason: 'Settled.' });
    expect(t.group(1)!.answer).toBeNull();
    t.ask();
    const seq = t.answer(2, [{ n: 2, text: 'mine' }]);
    expect(t.group(2)!.answer).toEqual({ seq, note: null });
    t.w.db
      .update(crdEntries)
      .set({ content: { option: 'a' } })
      .where(eq(crdEntries.seq, seq))
      .run();
    expect(t.group(2)!.answer).toEqual({ seq, note: null });
  });

  it('none for an entry that asked nothing', async () => {
    const t = await start();
    t.ask();
    expect(t.w.coordinators.questionGroup(t.id, 1)).toBeNull();
    expect(t.w.coordinators.questionGroup(t.id, 999)).toBeNull();
  });
});
