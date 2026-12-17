import { describe, expect, it } from '@vibench/test-kit';
import { heldByProcess } from '../src/requests.ts';
import type { RequestData } from '../src/items.ts';
import { claude } from '../src/testing.ts';
import { DEVICE, kinds, openSession, rig } from './support/host.ts';
import { QUESTION_INPUT, answer, ask, askSession, ofKind, reply, request, requestOf } from './support/requests.ts';

// A session that asks about its requests (launch.requests 'ask', issue-on-sessions.md 问题 2「请求」): questions and
// plans wait for its user and are told with a request event; permissions are allowed on the device; what nobody can
// answer is declined, as in every session. One that declines them (the default) is as before.

describe('a session that asks about its requests', () => {
  it('a question waits for the user: not declined, told with a request event, and the session is not at work', async () => {
    const r = await rig();
    const id = await askSession(r);
    ask(r, id, 'req-q');
    await r.settle();
    expect(r.declined).toEqual([]);
    expect(r.runner.of('answer')).toEqual([]);
    const item = requestOf(r, id, 'req-q');
    expect(item).toMatchObject({ state: 'pending', request: { kind: 'question', native: true } });
    expect(ofKind(r.taken, 'request')).toEqual([
      expect.objectContaining({ request: 'req-q', item: item.id, requestKind: 'question', native: true, turn: 1 }),
    ]);
    expect(r.sessions.get(id)).toMatchObject({ asking: 1 });
    // Waiting for its user it is not at work: the stretch settles.
    await r.tick(5_000);
    expect(kinds(r.taken)).toContain('settled');
    expect(r.sessions.get(id)?.working).toBe(false);
  });

  it('a plan waits for the user the same way', async () => {
    const r = await rig();
    const id = await askSession(r);
    r.runner.device(DEVICE).emit(id, request('req-p', 'ExitPlanMode', { plan: '# Plan\n1. do it' }, 'tu_p'));
    await r.settle();
    expect(r.runner.of('answer')).toEqual([]);
    expect(requestOf(r, id, 'req-p')).toMatchObject({ state: 'pending', request: { kind: 'plan', native: true } });
    expect(ofKind(r.taken, 'request')).toEqual([
      expect.objectContaining({ request: 'req-p', requestKind: 'plan', native: true }),
    ]);
    expect(r.sessions.get(id)?.asking).toBe(1);
  });

  it('a permission is allowed by the device, with the input claude gave, and written down as an automatic decision', async () => {
    const r = await rig();
    const id = await askSession(r);
    r.runner.device(DEVICE).emit(id, request('req-w', 'Write', { file_path: '/tmp/work/a.txt', content: 'x' }, 'tu_w'));
    await r.settle();
    expect(r.runner.of('answer').map((command) => command.payload)).toEqual([
      {
        sessionId: id,
        requestId: 'req-w',
        response: { behavior: 'allow', updatedInput: { file_path: '/tmp/work/a.txt', content: 'x' } },
      },
    ]);
    expect(r.declined).toEqual([]);
    const item = requestOf(r, id, 'req-w');
    expect(item).toMatchObject({ state: 'answered', decision: { allow: true, auto: true } });
    expect(ofKind(r.taken, 'request')).toEqual([]);
    expect(ofKind(r.taken, 'request_closed')).toEqual([]);
    expect(r.sessions.get(id)?.asking).toBe(0);
  });

  it('a permission the device could not allow waits for the user, who may decide it', async () => {
    const r = await rig();
    const id = await askSession(r);
    r.runner.next('answer', { ok: false, error: { code: 'agent_error', message: 'no' } });
    r.runner.device(DEVICE).emit(id, request('req-w', 'Write', { file_path: '/tmp/work/a.txt' }, 'tu_w'));
    await r.settle();
    expect(requestOf(r, id, 'req-w')).toMatchObject({ state: 'pending' });
    expect(requestOf(r, id, 'req-w').decision).toBeUndefined();
    expect(r.sessions.get(id)?.asking).toBe(1);
    const decision = { allow: true };
    answer(r, id, 'req-w', reply({ behavior: 'allow', updatedInput: {} }, { submission: decision }));
    await r.settle();
    expect(requestOf(r, id, 'req-w')).toMatchObject({ state: 'answered', decision });
  });

  it('an allow that got no answer (timed out) waits for the user too, and is not sent again: the session asks', async () => {
    const r = await rig();
    const id = await askSession(r);
    r.runner.next('answer', { ok: false, error: { code: 'command_timeout', message: 'no answer' } });
    r.runner.device(DEVICE).emit(id, request('req-w', 'Write', { file_path: '/tmp/work/a.txt' }, 'tu_w'));
    await r.settle();
    await r.tick();
    await r.settle();
    expect(requestOf(r, id, 'req-w')).toMatchObject({ state: 'pending' });
    expect(r.sessions.get(id)?.asking).toBe(1);
    expect(r.sessions.get(id)?.working).toBe(false);
    expect(r.runner.of('answer')).toHaveLength(1);
  });

  it('a request nobody can answer is declined as in every session', async () => {
    const r = await rig();
    const id = await askSession(r, {}, 'codex');
    r.runner.device(DEVICE).emit(id, request('req-x', 'item/commandExecution/requestApproval', { command: 'ls' }));
    await r.settle();
    expect(r.declined).toEqual([{ agent: 'codex', requestId: 'req-x' }]);
    expect(requestOf(r, id, 'req-x')).toMatchObject({ state: 'cancelled' });
    expect(ofKind(r.taken, 'request')).toEqual([]);
  });

  it('a session that declines its requests (the default) declines a question as before, and tells nothing new', async () => {
    const r = await rig();
    const id = openSession(r);
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.started());
    r.runner.device(DEVICE).emit(id, request('req-q', 'AskUserQuestion', QUESTION_INPUT, 'tu_q'));
    await r.settle();
    expect(r.declined).toEqual([{ agent: 'claude', requestId: 'req-q' }]);
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'cancelled' });
    expect(kinds(r.taken).filter((kind) => kind.startsWith('request') || kind === 'input_delivered')).toEqual([]);
    expect(r.sessions.get(id)?.asking).toBe(0);
  });
});

describe('what counts as waiting for the user (I32)', () => {
  const question = (extra: Partial<RequestData> = {}): RequestData => ({
    kind: 'request',
    requestId: 'r',
    toolName: 'AskUserQuestion',
    input: {},
    request: { kind: 'question', native: true },
    state: 'pending',
    ...extra,
  });

  it('only what the process holds: a pending, native, attached request', () => {
    expect(heldByProcess(question())).toBe(true);
    expect(heldByProcess(question({ state: 'answered' }))).toBe(false);
  });

  it('not a detached one', () => {
    expect(heldByProcess(question({ detached: true }))).toBe(false);
  });

  it('not a plan nobody’s process waits on (the Reporter’s, Codex’s)', () => {
    expect(
      heldByProcess(question({ toolName: 'Plan', request: { kind: 'plan', native: false, plan: { plan: 'p' } } })),
    ).toBe(false);
    expect(
      heldByProcess(
        question({ toolName: 'ExitPlanMode', request: { kind: 'plan', native: true, plan: { plan: 'p' } } }),
      ),
    ).toBe(true);
  });

  it('a detached question does not keep the session asking', async () => {
    const r = await rig();
    const id = await askSession(r);
    ask(r, id, 'req-q');
    await r.settle();
    expect(r.sessions.get(id)?.asking).toBe(1);
    r.runner.device(DEVICE).emit(id, claude.ended('lost'));
    await r.settle();
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'pending', detached: true });
    expect(r.sessions.get(id)?.asking).toBe(0);
  });
});
