import { describe, expect, it } from '@vibench/test-kit';
import type { WebEvent } from '../src/bus.ts';
import type { FakeDispatcher } from './support/fake-dispatcher.ts';
import {
  type TestServer,
  agentEnvOf,
  createIssue,
  createProject,
  getIssue,
  startSession,
  startTestServer,
} from './support/harness.ts';
import { emitQuestion, livePlanQuestion } from './support/questions.ts';

// Issue 评论（Issue #33）from the Web: a comment written while cancelling or shelving an issue is kept
// exactly as written, as a comment activity right after the operation's, in the same transaction.
// One that breaks the rules is refused before anything is stopped; a failed operation records none.

const MULTILINE = '  等 #50 合并后再回来\n\n第二段  \n';

function pushes(server: TestServer): WebEvent[] {
  const events: WebEvent[] = [];
  server.runtime.bus.subscribe((event) => events.push(event));
  return events;
}

function stopsSessions(dispatcher: FakeDispatcher): void {
  dispatcher.on('session.stop', (c) => {
    dispatcher.emit('event.session.ended.stopped', { sessionId: c.payload.sessionId });
    return { kind: 'result', name: c.name, ok: true, payload: {} };
  });
}

async function activities(server: TestServer, issueId: string): Promise<any[]> {
  return (await server.api.get(`/api/issues/${issueId}/activities`)).body.activities;
}

async function comments(server: TestServer, issueId: string): Promise<any[]> {
  return (await activities(server, issueId)).filter((activity) => activity.kind === 'comment');
}

/** The comment right after the operation, pointing at it; both pushed. */
async function expectFollowed(
  server: TestServer,
  issueId: string,
  kind: 'cancelled' | 'shelved',
  text: string,
  events: WebEvent[],
) {
  const all = await activities(server, issueId);
  const at = all.findIndex((activity) => activity.kind === 'comment');
  expect(at).toBeGreaterThan(0);
  const operation = all[at - 1];
  expect(operation.kind).toBe(kind);
  expect(all.filter((activity) => activity.kind === 'comment')).toHaveLength(1);
  expect(all[at]).toMatchObject({
    sessionId: null,
    sessionItemId: null,
    data: { text, author: { type: 'user' }, action: { activityId: operation.id, kind } },
  });
  const pushed = events.flatMap((event) => (event.type === 'issue.activity.updated' ? [event.activity.id] : []));
  expect(pushed).toContain(operation.id);
  expect(pushed).toContain(all[at].id);
}

/** A draft issue; a device is connected, as creating a project needs. */
async function draft() {
  const server = await startTestServer();
  await server.connectDispatcher();
  const project = await createProject(server);
  return { server, issue: await createIssue(server, project.id) };
}

/** A started issue whose agent asks a question: it waits for the user. */
async function waiting() {
  const server = await startTestServer();
  const { dispatcher, issue, sessionId } = await startSession(server, { planMode: true });
  emitQuestion(dispatcher, sessionId, livePlanQuestion());
  await dispatcher.waitForAck(sessionId, 2);
  return { server, dispatcher, issue, sessionId };
}

describe('在 Issue 上直接写评论', () => {
  it('草稿、等待回答、已完成和已取消的 Issue 都能留言，只新增一条可推送、可由 CLI 读取的活动', async () => {
    const server = await startTestServer();
    const { dispatcher, issue, project, sessionId } = await startSession(server, { planMode: true });
    emitQuestion(dispatcher, sessionId, livePlanQuestion());
    await dispatcher.waitForAck(sessionId, 2);
    expect((await getIssue(server, issue.id)).run.attention).toMatchObject({ reason: 'question' });

    const draftIssue = await createIssue(server, project.id);
    const completed = await createIssue(server, project.id);
    const cancelled = await createIssue(server, project.id);
    expect((await server.api.post(`/api/issues/${completed.id}/accept`)).body.issue.run.status).toBe('done');
    expect((await server.api.post(`/api/issues/${cancelled.id}/cancel`)).body.issue.run.status).toBe('cancelled');
    const events = pushes(server);
    const env = agentEnvOf(server, sessionId);
    // The session's own words so far (the first one, on the device engine): a comment adds none.
    const sends = dispatcher.commandsNamed('session.send').length;

    for (const target of [draftIssue, issue, completed, cancelled]) {
      const before = await getIssue(server, target.id);
      const previousActivities = await activities(server, target.id);
      const response = await server.api.post(`/api/issues/${target.id}/comments`, { text: MULTILINE });
      expect(response.status).toBe(201);
      const { activity } = response.body;
      expect(activity).toMatchObject({
        issueId: target.id,
        kind: 'comment',
        sessionId: null,
        sessionItemId: null,
        attention: null,
      });
      expect(activity.data).toEqual({ text: MULTILINE, author: { type: 'user' } });
      expect(await activities(server, target.id)).toEqual([...previousActivities, activity]);
      expect(await getIssue(server, target.id)).toEqual(before);
      expect(events.splice(0)).toEqual([{ type: 'issue.activity.updated', issueId: target.id, activity }]);

      const cli = await fetch(`${server.url}/agent/v1/issues/${target.number}/comments`, {
        headers: { 'X-Vibench-Session': sessionId, Authorization: `Bearer ${env.VIBENCH_SESSION_AUTH}` },
      });
      expect(cli.status).toBe(200);
      expect(await cli.json()).toEqual({
        comments: [{ at: activity.createdAt, text: MULTILINE, author: { type: 'user' } }],
      });
    }
    expect(dispatcher.commandsNamed('session.send')).toHaveLength(sends);
  });

  it('拒绝未登录、不存在的 Issue 与非法正文，恰好 8192 个字符则原样保存', async () => {
    const { server, issue } = await draft();
    const events = pushes(server);
    const path = `/api/issues/${issue.id}/comments`;
    const anonymous = await server.anonymous().post(path, { text: MULTILINE });
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe('unauthorized');
    const missing = await server.api.post('/api/issues/missing/comments', { text: MULTILINE });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('issue_not_found');

    for (const input of [
      undefined,
      {},
      { text: 1 },
      { text: 'a', author: { type: 'user' } },
      { text: '' },
      { text: ' \n\t ' },
      { text: '字'.repeat(8193) },
    ]) {
      const response = await server.api.post(path, input);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('invalid_request');
    }
    expect(await comments(server, issue.id)).toEqual([]);
    expect(events).toEqual([]);

    const text = '字'.repeat(8192);
    expect((await server.api.post(path, { text })).status).toBe(201);
    expect((await comments(server, issue.id)).map((activity) => activity.data.text)).toEqual([text]);
  });
});

describe('取消时写评论', () => {
  it('Agent 在工作时带 interrupt 取消：cancelled 之后紧跟一条原样的 comment，指向它，两条都推送', async () => {
    const server = await startTestServer();
    const { dispatcher, issue } = await startSession(server);
    stopsSessions(dispatcher);
    const events = pushes(server);
    const response = await server.api.post(`/api/issues/${issue.id}/cancel`, { interrupt: true, comment: MULTILINE });
    expect(response.status).toBe(200);
    expect(response.body.issue.run.status).toBe('cancelled');
    await expectFollowed(server, issue.id, 'cancelled', MULTILINE, events);
  });

  it('草稿取消带评论：同样记在 cancelled 之后', async () => {
    const { server, issue } = await draft();
    const events = pushes(server);
    expect((await server.api.post(`/api/issues/${issue.id}/cancel`, { comment: '不做了' })).status).toBe(200);
    await expectFollowed(server, issue.id, 'cancelled', '不做了', events);
  });

  it('不带评论：和以前一样，没有 comment', async () => {
    const { server, issue } = await draft();
    expect((await server.api.post(`/api/issues/${issue.id}/cancel`, {})).status).toBe(200);
    expect((await activities(server, issue.id)).map((activity) => activity.kind)).toEqual(['created', 'cancelled']);
  });

  it('只有空白、超过 8192 个字符：400，状态不变，没有新活动；正好 8192 个可以', async () => {
    const { server, issue } = await draft();
    for (const comment of [' \n\t ', '', 'x'.repeat(8193)]) {
      const response = await server.api.post(`/api/issues/${issue.id}/cancel`, { comment });
      expect(response.status, JSON.stringify(comment.slice(0, 5))).toBe(400);
      expect(response.body.error.code).toBe('invalid_request');
    }
    expect((await getIssue(server, issue.id)).run.status).toBe('draft');
    expect((await activities(server, issue.id)).map((activity) => activity.kind)).toEqual(['created']);
    expect((await server.api.post(`/api/issues/${issue.id}/cancel`, { comment: 'x'.repeat(8192) })).status).toBe(200);
  });

  it('Agent 在工作时带 interrupt 和空白评论取消：400，没有停任何会话', async () => {
    const server = await startTestServer();
    const { dispatcher, issue, sessionId } = await startSession(server);
    stopsSessions(dispatcher);
    const response = await server.api.post(`/api/issues/${issue.id}/cancel`, { interrupt: true, comment: '   ' });
    expect(response.status).toBe(400);
    expect(dispatcher.commandsNamed('session.stop')).toHaveLength(0);
    expect((await getIssue(server, issue.id)).run).toMatchObject({
      status: 'running',
      session: { id: sessionId, status: 'running' },
    });
  });

  it('失败不记：Agent 在工作时回 issue_busy，带 interrupt 重发后只有一条评论', async () => {
    const server = await startTestServer();
    const { dispatcher, issue } = await startSession(server);
    stopsSessions(dispatcher);
    const busy = await server.api.post(`/api/issues/${issue.id}/cancel`, { comment: '先停下' });
    expect(busy.body.error.code).toBe('issue_busy');
    expect(await comments(server, issue.id)).toHaveLength(0);
    expect(
      (await server.api.post(`/api/issues/${issue.id}/cancel`, { interrupt: true, comment: '先停下' })).status,
    ).toBe(200);
    expect((await comments(server, issue.id)).map((comment) => comment.data.text)).toEqual(['先停下']);
  });

  it('严格：accept 不收 comment', async () => {
    const { server, issue } = await draft();
    const response = await server.api.post(`/api/issues/${issue.id}/accept`, { comment: '好' });
    expect(response.status).toBe(400);
    expect((await getIssue(server, issue.id)).run.status).toBe('draft');
  });
});

describe('搁置时写评论', () => {
  it('搁置带评论：shelf 标签和关注照旧，shelved 之后紧跟原样的 comment', async () => {
    const { server, issue } = await waiting();
    const before = await getIssue(server, issue.id);
    const events = pushes(server);
    const response = await server.api.post(`/api/issues/${issue.id}/shelve`, { comment: MULTILINE });
    expect(response.body.issue).toMatchObject({
      board: { categoryId: before.board.categoryId },
      run: { status: before.run.status, attention: null, shelf: { reason: 'question' } },
    });
    await expectFollowed(server, issue.id, 'shelved', MULTILINE, events);
  });

  it('不带正文、带空对象：照旧搁置，没有 comment', async () => {
    for (const body of [undefined, {}]) {
      const { server, issue } = await waiting();
      expect((await server.api.post(`/api/issues/${issue.id}/shelve`, body)).body.issue.run.shelf).toMatchObject({
        reason: 'question',
      });
      expect(await comments(server, issue.id)).toHaveLength(0);
    }
  });

  it('只有空白、超长：400，关注还在，没有新活动', async () => {
    const { server, issue } = await waiting();
    const count = (await activities(server, issue.id)).length;
    for (const comment of ['\n \n', 'x'.repeat(8193)]) {
      const response = await server.api.post(`/api/issues/${issue.id}/shelve`, { comment });
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('invalid_request');
    }
    expect((await getIssue(server, issue.id)).run.attention).toMatchObject({ reason: 'question' });
    expect(await activities(server, issue.id)).toHaveLength(count);
  });

  it('失败不记：没有关注时回 issue_not_waiting，没有评论', async () => {
    const { server, issue } = await draft();
    const response = await server.api.post(`/api/issues/${issue.id}/shelve`, { comment: '先放着' });
    expect(response.body.error.code).toBe('issue_not_waiting');
    expect(await comments(server, issue.id)).toHaveLength(0);
  });

  it('严格：未知字段 400', async () => {
    const { server, issue } = await waiting();
    expect((await server.api.post(`/api/issues/${issue.id}/shelve`, { note: '先放着' })).status).toBe(400);
    expect((await getIssue(server, issue.id)).run.attention).toMatchObject({ reason: 'question' });
  });
});
