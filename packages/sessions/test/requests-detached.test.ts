import { describe, expect, it } from '@vibench/test-kit';
import { claude } from '../src/testing.ts';
import { AUTO, DEVICE, openSession, rig, sendInput } from './support/host.ts';
import { answer, ask, askSession, cancelled, ofKind, reply, request, requestOf } from './support/requests.ts';

// When the process that asked goes away (issue-on-sessions.md 问题 2「请求」): what still waits is detached and can
// be answered as a message, except a permission; a session its user stopped cancels its questions and permissions
// and keeps its plans. As the server's old detachPendingRequests, detachPendingPlans and withdrawPending.

const PLAN = { plan: '# Plan\n1. do it' };

async function waiting(r: Awaited<ReturnType<typeof rig>>) {
  const id = await askSession(r);
  ask(r, id, 'req-q');
  r.runner.device(DEVICE).emit(id, request('req-p', 'ExitPlanMode', PLAN, 'tu_p'));
  // A permission the device could not allow: it waits for the user.
  r.runner.next('answer', { ok: false, error: { code: 'agent_error', message: 'no' } });
  r.runner.device(DEVICE).emit(id, request('req-w', 'Write', { file_path: '/tmp/work/a' }, 'tu_w'));
  await r.settle();
  return id;
}

describe('requests whose process went away', () => {
  it('lost with its device: everything waiting waits on, detached; a question is answered as a message that brings the session back', async () => {
    const r = await rig();
    const id = await waiting(r);
    r.runner.device(DEVICE).emit(id, claude.ended('lost'));
    await r.settle();
    for (const requestId of ['req-q', 'req-p', 'req-w'])
      expect(requestOf(r, id, requestId)).toMatchObject({ state: 'pending', detached: true });
    expect(ofKind(r.taken, 'request_closed')).toEqual([]);
    const given = reply({ behavior: 'allow', updatedInput: {} });
    answer(r, id, 'req-q', given);
    await r.settle();
    // No native reply to a process that is gone: the message, with a new start.
    expect(
      r.runner.of('answer').filter((command) => (command.payload as { requestId: string }).requestId === 'req-q'),
    ).toEqual([]);
    expect(r.runner.of('start')).toHaveLength(2);
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    expect(r.runner.of('send').map((command) => (command.payload as { inputId: string }).inputId)).toEqual([
      given.inputId,
    ]);
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'answered' });
  });

  it('a detached permission cannot be decided any more', async () => {
    const r = await rig();
    const id = await waiting(r);
    r.runner.device(DEVICE).emit(id, claude.ended('lost'));
    await r.settle();
    const answers = r.runner.of('answer').length;
    answer(r, id, 'req-w', reply({ behavior: 'allow', updatedInput: {} }, { submission: { allow: true } }));
    await r.settle();
    expect(requestOf(r, id, 'req-w')).toMatchObject({ state: 'pending', detached: true });
    expect(requestOf(r, id, 'req-w').answerDelivery).toBeUndefined();
    expect(r.runner.of('answer')).toHaveLength(answers);
    expect(r.runner.of('send')).toEqual([]);
    expect(r.runner.of('start')).toHaveLength(1);
  });

  it('stopped by its user: the question and the permission are cancelled, the plan waits on, detached', async () => {
    const r = await rig();
    const id = await waiting(r);
    r.db.transaction((tx) => r.sessions.stop(tx, id));
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.settle();
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'cancelled' });
    expect(requestOf(r, id, 'req-w')).toMatchObject({ state: 'cancelled' });
    expect(requestOf(r, id, 'req-p')).toMatchObject({ state: 'pending', detached: true });
    expect(ofKind(r.taken, 'request_closed')).toEqual([
      expect.objectContaining({ request: 'req-q', state: 'cancelled', reason: 'ended', input: null }),
    ]);
  });

  it('a session already ended and then stopped cancels its detached questions too', async () => {
    const r = await rig();
    const id = await waiting(r);
    r.runner.device(DEVICE).emit(id, claude.ended('lost'));
    await r.settle();
    r.db.transaction((tx) => r.sessions.stop(tx, id));
    await r.settle();
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'cancelled' });
    expect(requestOf(r, id, 'req-p')).toMatchObject({ state: 'pending', detached: true });
  });

  it('configure requests withdraw (the Issue went to To Merge): what still waits is withdrawn as at a stop by its user', async () => {
    const r = await rig();
    const id = await waiting(r);
    r.runner.device(DEVICE).emit(id, claude.ended('lost'));
    await r.settle();
    r.db.transaction((tx) => r.sessions.configure(tx, id, { requests: 'withdraw' }));
    await r.settle();
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'cancelled' });
    expect(requestOf(r, id, 'req-w')).toMatchObject({ state: 'cancelled' });
    expect(requestOf(r, id, 'req-p')).toMatchObject({ state: 'pending', detached: true });
    // Nothing starts again for it.
    expect(r.runner.of('start')).toHaveLength(1);
  });

  it('it exited on its own: only the plan is detached', async () => {
    const r = await rig();
    const id = await waiting(r);
    r.runner.device(DEVICE).emit(id, claude.ended('exited', { exitCode: 0 }));
    await r.settle();
    expect(requestOf(r, id, 'req-p')).toMatchObject({ state: 'pending', detached: true });
    expect(requestOf(r, id, 'req-q').detached).toBeUndefined();
  });

  it('the Agent withdraws a plan: it waits on, detached; a question it withdraws is cancelled and told', async () => {
    const r = await rig();
    const id = await waiting(r);
    r.runner.device(DEVICE).emit(id, cancelled('req-p', 'interrupted'));
    r.runner.device(DEVICE).emit(id, cancelled('req-q', 'interrupted'));
    await r.settle();
    expect(requestOf(r, id, 'req-p')).toMatchObject({ state: 'pending', detached: true });
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'cancelled' });
    expect(ofKind(r.taken, 'request_closed')).toEqual([
      expect.objectContaining({ request: 'req-q', state: 'cancelled', reason: 'agent' }),
    ]);
  });

  it('a question the Agent drops while its answer is on its way waits on, detached, for that answer', async () => {
    const r = await rig();
    const id = await askSession(r);
    ask(r, id, 'req-q');
    await r.settle();
    r.runner.hold('send');
    answer(r, id, 'req-q', reply(null, { message: { text: 'Other', origin: 'question_answer', interrupt: true } }));
    r.runner.device(DEVICE).emit(id, cancelled('req-q', 'interrupted'));
    await r.settle();
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'pending', detached: true, answerDelivery: 'pending' });
    r.runner.pending('send').at(-1)!.resolve();
    await r.settle();
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'answered' });
  });
});

describe('the Dispatcher leaves while the session waits for its user (review rl-p6-rev1 B1)', () => {
  // The real Dispatcher cancels what its process held (detached) before it reports the end: the session waited for
  // its user all the same, it was not at work, and it is not brought back on its own.
  for (const reason of ['shutdown', 'halted'] as const)
    it(`${reason}: the end says it was not at work; it stays paused, the question waits on`, async () => {
      const r = await rig();
      const id = openSession(r, { launch: { requests: 'ask' }, autoInput: AUTO });
      await r.settle();
      r.runner.device(DEVICE).emit(id, claude.started({ agentSessionId: 'c1' }));
      sendInput(r, id, 'do work');
      await r.settle();
      ask(r, id, 'req-q');
      await r.settle();
      r.runner.device(DEVICE).emit(id, cancelled('req-q', reason));
      r.runner.device(DEVICE).emit(id, claude.ended(reason));
      await r.settle();
      expect(ofKind(r.taken, 'ended').at(-1)?.lastEnd.wasWorking).toBe(false);
      expect(r.sessions.get(id)?.recovering).toBe(false);
      r.runner.device(DEVICE).unhalt();
      r.runner.device(DEVICE).connect(r.sessions);
      await r.settle();
      expect(r.runner.of('start')).toHaveLength(1);
      expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'pending', detached: true });
    });
});
