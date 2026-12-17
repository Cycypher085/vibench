import { eq } from 'drizzle-orm';
import { expect, it } from '@vibench/test-kit';
import { sessionItems, sessions } from '../src/db/schema.ts';
import { insertItem, requireSession, sessionView } from '../src/domain/queries.ts';
import { byEngine } from './support/differences.ts';
import { runEngine, startedBy } from './support/engine.ts';
import { getIssue, getItems, startSession, startTestServer, waitFor } from './support/harness.ts';
import { emitQuestion, livePlanQuestion, REQUEST_ID } from './support/questions.ts';
import { planVersionPath } from './support/plans.ts';
import { restartDispatcher } from './support/restart.ts';
import { openStream } from './support/stream.ts';

async function setup(codex = false, stopWaitMs?: number) {
  const server = await startTestServer({ autoResume: false }, undefined, stopWaitMs === undefined ? {} : { issueSessions: { stopWaitMs } });
  // Codex: the old way's row is changed to Codex after the start; on the device engine a session reads its messages as
  // the Agent it was opened with, so it starts as Codex.
  const as = { agent: 'codex', model: 'gpt-6.1-sol', effort: 'low' } as const;
  const running = await startSession(server, { planMode: true, ...(codex ? as : {}) });
  const read = async (waitingForUser: string | null, repair = true) => {
    const detail = await getIssue(server, running.issue.id);
    const list = (await server.api.get(`/api/projects/${running.project.id}/issues`)).body.issues;
    const session = repair ? (await server.api.get(`/api/sessions/${running.sessionId}`)).body.session
      : sessionView(server.runtime.db, requireSession(server.runtime.db, running.sessionId));
    for (const view of [detail.run.session, detail.run.sessions.at(-1), list[0].run.session, session]) {
      expect(view.waitingForUser).toBe(waitingForUser);
    }
    return session;
  };
  const question = async (withCall = false) => {
    // As claude does it: the call, then the request that waits on it (the request's native result is seen through its call).
    if (withCall)
      running.dispatcher.emitMessage(running.sessionId, {
        type: 'assistant',
        parent_tool_use_id: null,
        message: { content: [{ type: 'tool_use', id: livePlanQuestion().toolUseId, name: 'AskUserQuestion', input: livePlanQuestion().input }] },
      });
    emitQuestion(running.dispatcher, running.sessionId, livePlanQuestion());
    await running.dispatcher.waitForAck(running.sessionId, withCall ? 3 : 2);
  };
  return { server, ...running, read, question };
}

it.each(['answer', 'cancel', 'unseen-result', 'missing-request'] as const)('busy 不变：首次提问及 %s 都向未订阅时间线的 SSE 推摘要', async action => {
  const { server, dispatcher, sessionId, read, question } = await setup();
  server.clock.freeze();
  const before = await read(null);
  expect(before.busy).toBe(true);
  const stream = await openStream(server);
  try {
    await question(action === 'unseen-result');
    const waiting = await read('question');
    expect(waiting.busy).toBe(true);
    expect(waiting.updatedAt > before.updatedAt).toBe(true);
    expect((await stream.waitForEvent('session.updated', e => e.session.waitingForUser === 'question')).session).toEqual(waiting);
    if (action === 'answer' || action === 'missing-request') {
      if (action === 'missing-request') dispatcher.on('session.answer', () => ({ kind: 'result', name: 'session.answer', ok: false, error: { code: 'request_not_found', message: 'gone' } }));
      await server.api.post(`/api/sessions/${sessionId}/requests/${REQUEST_ID}/answer`, { answers: [], comment: '继续' });
    } else if (action === 'cancel') {
      const e = dispatcher.emit('event.session.request_cancelled', { sessionId, payload: { requestId: REQUEST_ID, reason: 'withdrawn' } });
      await dispatcher.waitForAck(sessionId, e.seq);
    } else {
      const e = dispatcher.emitMessage(sessionId, { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: livePlanQuestion().toolUseId, content: 'answered' }] } });
      await dispatcher.waitForAck(sessionId, e.seq);
    }
    const after = await read(null);
    expect(after.busy).toBe(true);
    expect(after.updatedAt > waiting.updatedAt).toBe(true);
    expect((await stream.waitForEvent('session.updated', e => e.session.updatedAt > waiting.updatedAt && e.session.waitingForUser === null)).session).toEqual(after);
    expect(stream.events.some(e => e.type.startsWith('session.item.'))).toBe(false);
  } finally { await stream.close(); }
});

it('Codex idle Plan 等审阅；停止执行失败恢复 pending 时摘要及推送恢复', async () => {
  // A stop that does not end is waited for the time of stopWaitMs on the device engine (stop-waits-for-end).
  const { server, dispatcher, sessionId, issue, read } = await setup(true, 300);
  for (const message of [
    { method: 'turn/started', params: { turn: { id: 't' } } },
    { method: 'item/completed', params: { turnId: 't', item: { id: 'p', type: 'plan', text: '# Plan' } } },
    { method: 'turn/completed', params: { turn: { id: 't', status: 'completed' } } },
  ]) { const e = dispatcher.emitMessage(sessionId, message); await dispatcher.waitForAck(sessionId, e.seq); }
  expect(await read('plan')).toMatchObject({ busy: false });
  const stream = await openStream(server);
  try {
    dispatcher.timeOut('session.stop');
    const path = await planVersionPath(server, issue.id);
    expect((await server.api.post(`${path}/execute`)).status).toBeGreaterThanOrEqual(400);
    await read('plan');
    await stream.waitForEvent('session.updated', e => e.session.waitingForUser === null);
    await stream.waitForEvent('session.updated', e => e.session.waitingForUser === 'plan');
  } finally { await stream.close(); }
});

it('多请求按 question > plan > other；取消一个不抹掉另一个，plan 被撤回仍等审阅', async () => {
  const { server, dispatcher, sessionId, read, question } = await setup();
  await question();
  const p = dispatcher.emit('event.session.request.exit-plan', { sessionId });
  await dispatcher.waitForAck(sessionId, p.seq);
  await read('question');
  const q = dispatcher.emit('event.session.request_cancelled', { sessionId, payload: { requestId: REQUEST_ID, reason: 'withdrawn' } });
  await dispatcher.waitForAck(sessionId, q.seq);
  await read('plan');
  // The plan is the issue's (kb/plans/2026-11-11-plan-as-issue-data.md): withdrawn, it is detached.
  const cancel = dispatcher.emit('event.session.request_cancelled', { sessionId, payload: { requestId: 'req_02', reason: 'withdrawn' } });
  await dispatcher.waitForAck(sessionId, cancel.seq);
  await read('plan');
  expect((await getItems(server, sessionId)).find((i: any) => i.requestId === 'req_02')).toMatchObject({ state: 'pending', detached: true });
});


it('Dispatcher hello 丢失进程：推送摘要在 detach 之后投影，随后恢复不清除', async () => {
  const { server, dispatcher, sessionId, read, question } = await setup();
  await question();
  const stream = await openStream(server);
  try {
    const reconnected = await restartDispatcher(server, dispatcher);
    const pushed = await stream.waitForEvent('session.updated', e => e.session.status === 'interrupted');
    expect(pushed.session).toEqual(await read('question'));
    // With words on the device engine (resume-without-text); its answer waits for the device's started (I17).
    await startedBy(server, server.api.post(`/api/sessions/${sessionId}/resume`, byEngine('resume-without-text', { legacy: {}, device: { text: '继续' } })), reconnected);
    await waitFor(
      async () => (await getItems(server, sessionId)).some(item => item.kind === 'user_message' && item.text === '继续' && item.delivery === 'delivered'),
      'resume delivered',
    );
    expect(await read('question')).toMatchObject({ status: 'running', waitingRequestId: REQUEST_ID });
  } finally { await stream.close(); }
});



