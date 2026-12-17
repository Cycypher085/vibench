import { describe, expect, it } from '@vibench/test-kit';
import { RequestDeliveryUnresolved } from '../src/host.ts';
import { claude } from '../src/testing.ts';
import { DEVICE, inputItem, rig, sendInput } from './support/host.ts';
import { answer, ask, askSession, ofKind, reply, request, requestOf, toolError } from './support/requests.ts';

// Answering a request (issue-on-sessions.md 问题 2「回答」, I9): the device takes the native reply while the process
// holds the request, the message otherwise; the request follows what became of it.

const NATIVE = { behavior: 'allow', updatedInput: { answers: { 'Which colour?': 'Red' } } };

describe('answering a request', () => {
  it('natively: the reply goes to the process, the request is answered with what the user handed in, and its call settles', async () => {
    const r = await rig();
    const id = await askSession(r);
    ask(r, id, 'req-q', 'tu_q');
    await r.settle();
    const given = reply(NATIVE);
    expect(answer(r, id, 'req-q', given)).toBe(given.inputId);
    await r.settle();
    expect(r.runner.of('answer').map((command) => command.payload)).toEqual([
      { sessionId: id, requestId: 'req-q', response: NATIVE },
    ]);
    const item = requestOf(r, id, 'req-q');
    expect(item).toMatchObject({ state: 'answered', answer: given.submission });
    expect(item.submission).toBeUndefined();
    expect(item.answerDelivery).toBeUndefined();
    expect(ofKind(r.taken, 'request_closed')).toEqual([
      expect.objectContaining({ request: 'req-q', state: 'answered', reason: 'answered', input: given.inputId }),
    ]);
    // No message went.
    expect(r.runner.of('send')).toEqual([]);
    // The call's result came as an error (claude's answer tool): answered, it is done.
    r.runner.device(DEVICE).emit(id, toolError('tu_q', 'User answered'));
    await r.settle();
    const call = r.sessions.items(id).items.find((entry) => entry.kind === 'tool_call');
    expect(call).toMatchObject({ state: 'done' });
  });

  it('while the native reply is on its way the request says so (answerDelivery pending)', async () => {
    const r = await rig();
    const id = await askSession(r);
    ask(r, id, 'req-q');
    await r.settle();
    r.runner.hold('answer');
    answer(r, id, 'req-q', reply(NATIVE));
    await r.settle();
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'pending', answerDelivery: 'pending' });
    r.runner.pending('answer')[0]!.resolve();
    await r.settle();
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'answered' });
  });

  it('without a native reply the message goes as an input; delivered, the request is answered and the input told', async () => {
    const r = await rig();
    const id = await askSession(r);
    ask(r, id, 'req-q');
    await r.settle();
    r.runner.hold('send');
    const given = reply(null);
    answer(r, id, 'req-q', given);
    await r.settle();
    expect(r.runner.of('answer')).toEqual([]);
    expect(r.runner.of('send').map((command) => command.payload)).toEqual([
      { sessionId: id, text: 'Red', inputId: given.inputId },
    ]);
    expect(inputItem(r, id, given.inputId)).toMatchObject({
      text: 'Red',
      origin: 'question_answer',
      answerRequestId: 'req-q',
    });
    expect(requestOf(r, id, 'req-q')).toMatchObject({
      state: 'pending',
      answerDelivery: 'pending',
      submission: given.submission,
    });
    r.runner.pending('send')[0]!.resolve();
    await r.settle();
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'answered', answer: given.submission });
    expect(ofKind(r.taken, 'request_closed')).toEqual([
      expect.objectContaining({ request: 'req-q', input: given.inputId }),
    ]);
    expect(ofKind(r.taken, 'input_delivered')).toEqual([expect.objectContaining({ input: given.inputId })]);
  });

  it('a message that interrupts first: the interrupt goes before it', async () => {
    const r = await rig();
    const id = await askSession(r);
    // The question comes in a turn.
    const input = sendInput(r, id, 'pick a colour');
    await r.settle();
    r.runner.device(DEVICE).emitAll(id, claude.taken(r.runner.inputId(id, 'pick a colour'), 'pick a colour'));
    ask(r, id, 'req-q');
    await r.settle();
    answer(
      r,
      id,
      'req-q',
      reply(null, { message: { text: 'Something else', origin: 'question_answer', interrupt: true } }),
    );
    await r.settle();
    expect(input).toBeDefined();
    expect(r.runner.order(id).filter((name) => name !== 'start')).toEqual(['send:pick a colour', 'interrupt', 'send:Something else']);
  });

  it('the process says it no longer has the request: the message goes instead', async () => {
    const r = await rig();
    const id = await askSession(r);
    ask(r, id, 'req-q');
    await r.settle();
    r.runner.next('answer', { ok: false, error: { code: 'request_not_found', message: 'gone' } });
    const given = reply(NATIVE);
    answer(r, id, 'req-q', given);
    await r.settle();
    expect(r.runner.of('answer')).toHaveLength(1);
    expect(r.runner.of('send').map((command) => command.payload)).toEqual([
      { sessionId: id, text: 'Red', inputId: given.inputId },
    ]);
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'answered' });
  });

  it('the same answer twice changes nothing', async () => {
    const r = await rig();
    const id = await askSession(r);
    ask(r, id, 'req-q');
    await r.settle();
    r.runner.hold('send');
    const given = reply(null);
    answer(r, id, 'req-q', given);
    answer(r, id, 'req-q', given);
    await r.settle();
    expect(r.runner.of('send')).toHaveLength(1);
    // Native, on its way.
    ask(r, id, 'req-2');
    await r.settle();
    r.runner.hold('answer');
    const native = reply(NATIVE);
    answer(r, id, 'req-2', native);
    answer(r, id, 'req-2', native);
    await r.settle();
    expect(r.runner.of('answer')).toHaveLength(1);
  });

  it('another answer while one about it is on its way or unknown is refused (request_delivery_unresolved)', async () => {
    const r = await rig();
    const id = await askSession(r);
    ask(r, id, 'req-q');
    await r.settle();
    r.runner.next('send', { ok: false, error: { code: 'command_timeout', message: 'no answer' } });
    answer(r, id, 'req-q', reply(null));
    await r.settle();
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'pending', answerDelivery: 'unknown' });
    expect(() => answer(r, id, 'req-q', reply(NATIVE))).toThrow(RequestDeliveryUnresolved);
    expect(r.runner.of('answer')).toEqual([]);
  });

  it('a failed answer can be given again', async () => {
    const r = await rig();
    const id = await askSession(r);
    ask(r, id, 'req-q');
    await r.settle();
    r.runner.next('answer', { ok: false, error: { code: 'agent_error', message: 'no' } });
    answer(r, id, 'req-q', reply(NATIVE));
    await r.settle();
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'pending', answerDelivery: 'failed' });
    answer(r, id, 'req-q', reply(NATIVE));
    await r.settle();
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'answered' });
  });

  it('a request that no longer waits: nothing is done', async () => {
    const r = await rig();
    const id = await askSession(r);
    ask(r, id, 'req-q');
    await r.settle();
    answer(r, id, 'req-q', reply(NATIVE));
    await r.settle();
    const given = reply(null);
    expect(answer(r, id, 'req-q', given)).toBe(given.inputId);
    expect(answer(r, id, 'req-none', reply(null))).toBeDefined();
    await r.settle();
    expect(r.runner.of('answer')).toHaveLength(1);
    expect(r.runner.of('send')).toEqual([]);
    expect(ofKind(r.taken, 'request_closed')).toHaveLength(1);
  });

  it('native evidence: the call’s result arrives while the request waits, it is answered with nothing known of the answer', async () => {
    const r = await rig();
    const id = await askSession(r);
    ask(r, id, 'req-q', 'tu_q');
    await r.settle();
    r.runner.device(DEVICE).emit(id, toolError('tu_q', 'User answered'));
    await r.settle();
    const item = requestOf(r, id, 'req-q');
    expect(item).toMatchObject({ state: 'answered' });
    expect(item.answer).toBeUndefined();
    expect(ofKind(r.taken, 'request_closed')).toEqual([
      expect.objectContaining({ request: 'req-q', reason: 'answered', input: null }),
    ]);
  });
});

// issue-on-sessions.md「实现时要逐条对的六张表」第 1 张: the two new writes that come after the call (the native answer's
// result, the device's allow of a permission) go to the host's onFailure when the store refuses them.
describe('the writes that come with a runner’s answer, when the store fails', () => {
  it('the native answer’s result: onFailure has it', async () => {
    const r = await rig();
    const failures: unknown[] = [];
    r.host.onFailure = (error) => void failures.push(error);
    const id = await askSession(r);
    ask(r, id, 'req-q');
    await r.settle();
    r.runner.hold('answer');
    answer(r, id, 'req-q', reply(NATIVE));
    await r.settle();
    r.client.exec('PRAGMA query_only = 1');
    r.runner.pending('answer')[0]!.resolve();
    await r.settle();
    expect(failures).toHaveLength(1);
    expect(String((failures[0] as Error).cause)).toContain('readonly');
  });

  it('the device’s allow of a permission: onFailure has it', async () => {
    const r = await rig();
    const failures: unknown[] = [];
    r.host.onFailure = (error) => void failures.push(error);
    const id = await askSession(r);
    r.runner.hold('answer');
    r.runner.device(DEVICE).emit(id, request('req-w', 'Write', { file_path: '/tmp/work/a' }, 'tu_w'));
    await r.settle();
    r.client.exec('PRAGMA query_only = 1');
    r.runner.pending('answer')[0]!.resolve();
    await r.settle();
    expect(failures).toHaveLength(1);
    expect(String((failures[0] as Error).cause)).toContain('readonly');
  });
});

describe('answers at the edges (review rl-p6-rev1)', () => {
  it('B2: a permission decided while the device was away and detached since is not sent as a message', async () => {
    const r = await rig();
    const id = await askSession(r);
    r.runner.next('answer', { ok: false, error: { code: 'agent_error', message: 'no' } });
    r.runner.device(DEVICE).emit(id, request('req-w', 'Write', { file_path: '/tmp/a' }, 'tu_w'));
    await r.settle();
    r.runner.device(DEVICE).disconnect();
    answer(r, id, 'req-w', reply({ behavior: 'allow', updatedInput: {} }, { submission: { allow: true } }));
    await r.settle();
    r.runner.device(DEVICE).connect(r.sessions);
    r.runner.device(DEVICE).emit(id, claude.ended('lost'));
    await r.settle();
    expect(r.runner.of('send')).toEqual([]);
    expect(r.runner.of('start')).toHaveLength(1);
    expect(requestOf(r, id, 'req-w')).toMatchObject({ state: 'pending', detached: true });
    expect(requestOf(r, id, 'req-w').answerDelivery).not.toBe('pending');
  });

  it('B2: a permission whose process exited is not answered as a message', async () => {
    const r = await rig();
    const id = await askSession(r);
    r.runner.next('answer', { ok: false, error: { code: 'agent_error', message: 'no' } });
    r.runner.device(DEVICE).emit(id, request('req-w', 'Write', { file_path: '/tmp/a' }, 'tu_w'));
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.ended('exited', { exitCode: 0 }));
    await r.settle();
    answer(r, id, 'req-w', reply(null));
    await r.settle();
    expect(r.runner.of('send')).toEqual([]);
    expect(r.runner.of('start')).toHaveLength(1);
  });

  it('B3: an answer whose transaction rolled back goes when the same answer is given again', async () => {
    const r = await rig();
    const id = await askSession(r);
    ask(r, id, 'req-q');
    await r.settle();
    const given = reply(NATIVE);
    expect(() =>
      r.db.transaction((tx) => {
        r.sessions.answer(tx, id, 'req-q', given);
        throw new Error('rolled back');
      }),
    ).toThrow('rolled back');
    answer(r, id, 'req-q', given);
    await r.settle();
    expect(r.runner.of('answer')).toHaveLength(1);
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'answered' });
  });

  it('B3: the call\'s result after a rolled back answer: the answer got there, unseen', async () => {
    const r = await rig();
    const id = await askSession(r);
    ask(r, id, 'req-q');
    await r.settle();
    expect(() =>
      r.db.transaction((tx) => {
        r.sessions.answer(tx, id, 'req-q', reply(NATIVE));
        throw new Error('rolled back');
      }),
    ).toThrow('rolled back');
    r.runner.device(DEVICE).emit(id, claude.toolResult('tu_req-q', 'Red'));
    await r.settle();
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'answered' });
  });

  it('S5: a plan answered before its user stopped the session is not sent as a message after the stop', async () => {
    const r = await rig();
    const id = await askSession(r);
    r.runner.device(DEVICE).emit(id, request('req-p', 'ExitPlanMode', { plan: '# Plan' }, 'tu_p'));
    await r.settle();
    r.runner.device(DEVICE).disconnect();
    answer(r, id, 'req-p', reply({ behavior: 'allow', updatedInput: {} }));
    r.db.transaction((tx) => r.sessions.stop(tx, id));
    await r.settle();
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.settle();
    expect(r.runner.of('send')).toEqual([]);
    expect(r.runner.of('start')).toHaveLength(1);
    expect(requestOf(r, id, 'req-p')).toMatchObject({ state: 'pending', detached: true, answerDelivery: 'failed' });
  });

  it('S1: answered natively after it settled, the session is at work again', async () => {
    const r = await rig();
    const id = await askSession(r);
    ask(r, id, 'req-q');
    await r.settle();
    await r.tick(15_000);
    expect(r.sessions.get(id)?.working).toBe(false);
    answer(r, id, 'req-q', reply(NATIVE));
    await r.settle();
    expect(r.sessions.get(id)?.working).toBe(true);
  });

  it('S1: a permission the device could not allow waits for the user, and the session settles', async () => {
    const r = await rig();
    const id = await askSession(r);
    sendInput(r, id, 'go');
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.toolCall('tu_w', 'Write', { file_path: '/tmp/a' }));
    r.runner.next('answer', { ok: false, error: { code: 'agent_error', message: 'no' } });
    r.runner.device(DEVICE).emit(id, request('req-w', 'Write', { file_path: '/tmp/a' }, 'tu_w'));
    await r.settle();
    expect(r.sessions.get(id)?.asking).toBe(1);
    await r.tick(15_000);
    expect(ofKind(r.taken, 'settled')).toHaveLength(1);
    expect(r.sessions.get(id)?.working).toBe(false);
  });

  it('S2: a native answer on its way at a restart is unknown, though an earlier message answering it failed', async () => {
    const r = await rig();
    const id = await askSession(r);
    ask(r, id, 'req-q');
    await r.settle();
    r.runner.next('send', { ok: false, error: { code: 'agent_error', message: 'fail' } });
    answer(r, id, 'req-q', reply(null));
    await r.settle();
    expect(requestOf(r, id, 'req-q').answerDelivery).toBe('failed');
    r.runner.hold('answer');
    answer(r, id, 'req-q', reply(NATIVE));
    await r.settle();
    r.restart();
    await r.settle();
    expect(requestOf(r, id, 'req-q').answerDelivery).toBe('unknown');
  });

  it('S5: a session its user is stopping sends no answer that waited for the device, nor its message', async () => {
    const r = await rig();
    const id = await askSession(r);
    ask(r, id, 'req-q');
    await r.settle();
    r.runner.device(DEVICE).disconnect();
    answer(r, id, 'req-q', reply(NATIVE));
    r.db.transaction((tx) => r.sessions.stop(tx, id));
    await r.settle();
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    expect(r.runner.of('answer')).toEqual([]);
    expect(r.runner.of('stop')).toHaveLength(1);
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.settle();
    expect(r.runner.of('send')).toEqual([]);
    expect(r.runner.of('start')).toHaveLength(1);
  });
});
