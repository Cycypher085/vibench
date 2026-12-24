import { describe, expect, it } from '@vibench/test-kit';
import { crdAssignments } from '../src/schema.ts';
import { searchThread } from '../src/search.ts';
import { currentSession } from '../src/workers/sessions.ts';
import { directWorld, NAME } from './support/direct.ts';
import { seam } from './support/world.ts';

// One call to dispatch new work (kb/plans/2026-12-22-agent-speed.md「己」): open_worker creates the Task it assigns,
// and entries are passed on by their IDs. What is stored reads as if the Router had written it all out.

const ASK = '  登录页太慢了。\n\n先查原因，别急着改。 ';

async function world() {
  const w = await seam();
  const id = w.create();
  const asked = w.say(id, ASK);
  await w.settle();
  await w.started(id);
  const call = (tool: string, args: Record<string, unknown>) => w.call(id, tool, args);
  const last = () => w.thread(id).at(-1)!;
  /** What the Worker's current session was sent last. */
  const sent = async (name: string) => {
    const { sessionId } = currentSession(w.db, id, name)!;
    await w.settle();
    if (!w.inputs(id, sessionId).length) await w.started(id, { sessionId });
    return w.inputs(id, sessionId).at(-1)!.text;
  };
  return { w, id, asked: `E:${asked}`, call, last, sent };
}

const TASK = { title: '登录慢', content: '只查原因。' };

describe('open_worker with new_task', () => {
  it('creates the Task and gives it to the Worker, both named in the result and the links', async () => {
    const { w, id, call, last, sent } = await world();
    expect(call('create_task', { title: '先做的', content: '。' }).ok).toBe(true);
    const result = call('open_worker', {
      name: 'login-speed',
      message: '开始吧。',
      new_task: { ...TASK, parent: 'T1', depends_on: ['T1'] },
    });
    expect(result).toMatchObject({ ok: true, text: expect.stringMatching(/\bT2\b.*login-speed/) });
    expect(w.coordinators.tasks(id)[1]).toMatchObject({
      ...TASK,
      n: 2,
      parent: 1,
      dependsOn: [1],
      status: 'doing',
      createdBy: 'router',
      createdEntry: last().seq,
    });
    expect(w.db.select().from(crdAssignments).all()).toMatchObject([
      { task: 2, worker: 'login-speed', entry: last().seq },
    ]);
    expect(last()).toMatchObject({
      rejected: false,
      links: ['login-speed', 'T2'],
      content: {
        tool: 'open_worker',
        args: {
          name: 'login-speed',
          message: '开始吧。',
          task: 'T2',
          new_task: { ...TASK, parent: 'T1', depends_on: ['T1'] },
        },
      },
    });
    const first = await sent('login-speed');
    expect(first).toContain('Task T2: 登录慢\n只查原因。');
    expect(first).toContain('Router message:\n开始吧。');
  });

  it.each([
    ['a name that is taken', { name: 'taken' }, /permanent/],
    ['a role there is not', { role: 'wizard' }, /unknown_role/],
    ['a prerequisite there is not', { new_task: { ...TASK, depends_on: ['T9'] } }, /T9 is missing/],
    ['an entry there is not', { new_task: { ...TASK, quote: ['E:99'] } }, /E:99/],
    ['no message', { message: ' \n' }, /non-blank/],
    ['an existing Task as well', { task: 'T1' }, /not both/],
  ])('leaves neither with %s', async (_, args, reason) => {
    const { w, id, call, last } = await world();
    expect(call('create_task', { title: '先做的', content: '。' }).ok).toBe(true);
    expect(call('open_worker', { name: 'taken', message: 'go' }).ok).toBe(true);
    const given = { name: 'login-speed', message: '开始吧。', new_task: TASK, ...args };
    expect(call('open_worker', given)).toMatchObject({ ok: false, reason: expect.stringMatching(reason) });
    expect(w.coordinators.tasks(id).map((task) => [task.n, task.status])).toEqual([[1, 'todo']]);
    expect(w.coordinators.workers(id).map((worker) => worker.name)).toEqual(['taken']);
    expect(w.db.select().from(crdAssignments).all()).toEqual([]);
    expect(last()).toMatchObject({ rejected: true, links: [], content: { args: given } });
  });

  it('is found by the words of its Task', async () => {
    const { w, id, call, last } = await world();
    expect(call('open_worker', { name: 'login-speed', message: '开始吧。', new_task: TASK }).ok).toBe(true);
    for (const query of ['登录慢', '只查原因']) {
      const { hits } = searchThread(w.db, { coordinatorId: id, input: { query, scope: 'all' }, viewer: 'user' });
      expect(hits.map((hit) => hit.entry.seq)).toEqual([last().seq]);
    }
  });
});

describe('quote', () => {
  it('adds the entries as written, each with its ID and who said it; the text before them may be empty', async () => {
    const t = await directWorld();
    const { w, id } = t;
    const said = w.say(id, ASK);
    await w.settle();
    const question = {
      question: '先修哪个？',
      impact: '等你定。',
      options: [{ name: '登录' }, { name: '导出' }],
      recommend: '登录',
    };
    expect(w.call(id, 'ask_user', { questions: [question] }).ok).toBe(true);
    const { askedEntry } = w.coordinators.question(id, 1)!;
    w.coordinators.answerGroup(id, askedEntry, [{ n: 1, option: '登录', text: ' 越快越好\n' }], 'alice', '别动样式');
    const answered = t.thread().findLast((e) => e.kind === 'user.answer')!.seq;
    const replied = t.turnEnds().at(-1)!.seq;
    const quote = [`E:${said}`, `E:${answered}`, `E:${replied}`];
    const quoted = [
      `User (E:${said}): ${ASK}`,
      `User (E:${answered}): Q1 · 先修哪个？\nOption: 登录\n 越快越好\n\n\nGroup note:\n别动样式`,
      `Worker ${NAME} (E:${replied}): Read it.`,
    ].join('\n\n');

    expect(w.call(id, 'message_worker', { name: NAME, message: '', quote }).ok).toBe(true);
    await w.settle();
    expect(t.lastInput().text).toBe(quoted);
    expect(t.thread().at(-1)!.content.args).toEqual({ name: NAME, message: quoted });

    expect(w.call(id, 'message_worker', { name: NAME, message: '看这几条。', quote }).ok).toBe(true);
    expect(t.thread().at(-1)!.content.args).toEqual({ name: NAME, message: `看这几条。\n\n${quoted}` });

    expect(w.call(id, 'create_task', { title: '登录', content: '', quote }).ok).toBe(true);
    expect(w.coordinators.tasks(id)[0]!.content).toBe(quoted);
    expect(t.thread().at(-1)!.content.args).toEqual({ title: '登录', content: quoted });

    const opened = w.call(id, 'open_worker', {
      name: 'login-speed',
      message: '',
      quote: [quote[0]],
      new_task: { ...TASK, quote: [quote[1]] },
    });
    expect(opened.ok).toBe(true);
    expect(t.thread().at(-1)!.content.args).toEqual({
      name: 'login-speed',
      message: `User (E:${said}): ${ASK}`,
      task: 'T2',
      new_task: {
        ...TASK,
        content: `只查原因。\n\n${quoted.split('\n\nWorker')[0]!.slice(quoted.indexOf(`User (E:${answered}`))}`,
      },
    });
  });

  it('is refused for what is not there, and for what nobody but the Router or the system said', async () => {
    const { w, id, asked, call } = await world();
    const other = w.create();
    w.say(other, 'one');
    w.say(other, 'two');
    w.say(other, 'three');
    expect(call('open_worker', { name: 'guide', message: 'go' }).ok).toBe(true);
    const mine = `E:${w.thread(id).at(-1)!.seq}`;
    await w.turn(id, { reply: 'Opened it.' });
    const reply = `E:${w.thread(id).findLast((e) => e.kind === 'router.turn_end')!.seq}`;
    // As many entries as the other one has more: numbers there, not here.
    const beyond = `E:${w.thread(id).length + 5}`;
    const send = (quote: string[]) => call('message_worker', { name: 'guide', message: 'Look.', quote });
    expect(send([asked, beyond])).toMatchObject({ ok: false, reason: expect.stringContaining(beyond) });
    for (const id of [mine, reply])
      expect(send([asked, id])).toMatchObject({ ok: false, reason: expect.stringContaining(`${id} cannot be quoted`) });
    expect(call('create_task', { ...TASK, quote: [mine] }).ok).toBe(false);
    expect(w.coordinators.tasks(id)).toEqual([]);
    expect(send(['T1'])).toMatchObject({ ok: false, reason: expect.stringContaining('quote.0') });
    expect(send([asked]).ok).toBe(true);
  });

  it('is there for the Router alone', async () => {
    const { w, id, call } = await world();
    expect(call('open_worker', { name: 'guide', role: 'plan', message: 'go' }).ok).toBe(true);
    const { sessionId } = currentSession(w.db, id, 'guide')!;
    const given = (caller: string) =>
      w.coordinators
        .toolsFor({ coordinatorId: id, sessionId: caller })
        .filter((tool) => JSON.stringify(tool).includes('"quote"'))
        .map((tool) => tool.name);
    expect(given(w.current(id))).toEqual(['open_worker', 'message_worker', 'create_task']);
    expect(given(sessionId)).toEqual([]);
  });
});
