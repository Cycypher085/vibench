import { startedBy } from './support/engine.ts';
import { createHmac } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import type { WebEvent } from '../src/bus.ts';
import { sessions } from '../src/db/schema.ts';
import type { FakeDispatcher } from './support/fake-dispatcher.ts';
import { SECRET, type TestServer, createIssue, createProject, getIssue, startTestServer } from './support/harness.ts';

// Issue 评论（Issue #33）from the command line: a coding session of issue A leaves a comment on issue B
// of the same project (`vibench comment --issue N`), and any session reads an issue's comments
// (`vibench comments`). The author is a snapshot of the session that wrote it; nothing else about the
// issue changes, and nobody is notified.

function credential(sessionId: string): string {
  return createHmac('sha256', SECRET).update(`vibench-cli:${sessionId}`).digest('base64url');
}

async function agent(
  server: TestServer,
  sessionId: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {
    'X-Vibench-Session': sessionId,
    Authorization: `Bearer ${credential(sessionId)}`,
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${server.url}/agent/v1${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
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

/** Issue A, started, with its session; issue B, a draft, in the same project. */
async function twoIssues() {
  const server = await startTestServer();
  const dispatcher = await server.connectDispatcher();
  stopsSessions(dispatcher);
  const project = await createProject(server);
  const b = await createIssue(server, project.id, { title: '读取配置文件' });
  const a = await startedBy(server, createIssue(server, project.id, { title: '决定配置文件名', start: true }));
  const sessionId: string = a.run.session.id;
  return { server, dispatcher, project, a, b, sessionId, sessionName: a.run.session.name as string };
}

describe('Agent 写评论', () => {
  it('A 的会话给 B 写评论：B 的动态多一条原样的 comment，作者是 A 的那条会话的快照，并推送', async () => {
    const { server, a, b, sessionId, sessionName } = await twoIssues();
    const events: WebEvent[] = [];
    server.runtime.bus.subscribe((event) => events.push(event));
    const text = '  配置文件名定成 vibench.toml 了\n这里的读取要跟着改\n';
    const response = await agent(server, sessionId, `/issues/${b.number}/comments`, { text });
    expect(response.status).toBe(200);
    expect(response.body.comment).toEqual({
      at: expect.any(String),
      text,
      author: { type: 'agent', issueNumber: a.number, sessionName, sessionIndex: 1 },
    });
    const comment = (await activities(server, b.id)).at(-1);
    expect(comment).toMatchObject({
      kind: 'comment',
      sessionId: null,
      sessionItemId: null,
      attention: null,
      data: { text, author: { type: 'agent', issueId: a.id, issueNumber: a.number, sessionId, sessionName } },
    });
    expect(comment.data.action).toBeUndefined();
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'issue.activity.updated',
        issueId: b.id,
        activity: expect.objectContaining({ id: comment.id }),
      }),
    );
    expect(await activities(server, a.id)).not.toContainEqual(expect.objectContaining({ kind: 'comment' }));
  });

  it('给自己的 Issue（不带序号的路径也行）、草稿、已结束的 Issue 写都可以，状态、类别和关注都不变', async () => {
    const { server, project, a, b, sessionId } = await twoIssues();
    const ended = await createIssue(server, project.id, { title: '旧的' });
    await server.api.post(`/api/issues/${ended.id}/cancel`);
    for (const [issue, path] of [
      [a, '/comments'],
      [a, `/issues/${a.number}/comments`],
      [b, `/issues/${b.number}/comments`],
      [ended, `/issues/${ended.number}/comments`],
    ] as const) {
      const before = await getIssue(server, issue.id);
      expect((await agent(server, sessionId, path, { text: '记一下' })).status, path).toBe(200);
      const after = await getIssue(server, issue.id);
      expect(after).toMatchObject({
        board: { categoryId: before.board.categoryId },
        run: { status: before.run.status, attention: before.run.attention, shelf: before.run.shelf },
      });
    }
    expect((await getIssue(server, ended.id)).run.status).toBe('cancelled');
  });

  it('只能写本项目的 Issue：别的项目才有的序号回 404', async () => {
    const { server, sessionId } = await twoIssues();
    const other = await createProject(server, '/Users/me/Code/other');
    for (let i = 0; i < 3; i++) await createIssue(server, other.id);
    const response = await agent(server, sessionId, '/issues/3/comments', { text: '记一下' });
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('issue_not_found');
  });

  it('只有做事的会话能写：Reporter 等 side 会话回 403 comment_not_allowed', async () => {
    const { server, b, sessionId } = await twoIssues();
    server.runtime.db.update(sessions).set({ role: 'side' }).where(eq(sessions.id, sessionId)).run();
    const response = await agent(server, sessionId, `/issues/${b.number}/comments`, { text: '记一下' });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('comment_not_allowed');
    expect((await activities(server, b.id)).map((activity) => activity.kind)).toEqual(['created']);
    // Reading is for every session.
    expect((await agent(server, sessionId, `/issues/${b.number}/comments`)).status).toBe(200);
  });

  it('只有空白、超长、形状不对：400，什么都不写', async () => {
    const { server, b, sessionId } = await twoIssues();
    for (const body of [{ text: '  \n ' }, { text: 'x'.repeat(8193) }, {}, { text: 1 }, { text: 'a', extra: true }]) {
      const response = await agent(server, sessionId, `/issues/${b.number}/comments`, body);
      expect(response.status, JSON.stringify(body).slice(0, 30)).toBe(400);
      expect(response.body.error.code).toBe('invalid_request');
    }
    expect((await activities(server, b.id)).map((activity) => activity.kind)).toEqual(['created']);
  });
});

describe('Agent 读评论', () => {
  it('旧到新：Agent 写的带作者的会话序号，取消时写的带 action；issue 带条数', async () => {
    const { server, a, b, sessionId, sessionName } = await twoIssues();
    expect((await agent(server, sessionId, `/issues/${b.number}/comments`)).body).toEqual({ comments: [] });
    expect((await agent(server, sessionId, `/issues/${b.number}`)).body.issue.comments).toBe(0);
    await agent(server, sessionId, `/issues/${b.number}/comments`, { text: '文件名是 vibench.toml' });
    server.clock.advance(60_000);
    expect((await server.api.post(`/api/issues/${b.id}/cancel`, { comment: '先不做\n' })).status).toBe(200);
    const read = await agent(server, sessionId, `/issues/${b.number}/comments`);
    expect(read.status).toBe(200);
    expect(read.body.comments).toEqual([
      {
        at: expect.any(String),
        text: '文件名是 vibench.toml',
        author: { type: 'agent', issueNumber: a.number, sessionName, sessionIndex: 1 },
      },
      { at: expect.any(String), text: '先不做\n', author: { type: 'user' }, action: 'cancelled' },
    ]);
    expect(read.body.comments[0].at < read.body.comments[1].at).toBe(true);
    expect((await agent(server, sessionId, `/issues/${b.number}`)).body.issue.comments).toBe(2);
    expect((await agent(server, sessionId, '/issue')).body.issue.comments).toBe(0);
    expect((await agent(server, sessionId, '/comments')).body).toEqual({ comments: [] });
  });
});
