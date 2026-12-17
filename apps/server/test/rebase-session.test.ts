import { eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import type { SessionEvent } from '@vibench/sessions';
import { sessions } from '../src/db/schema.ts';
import { type IssueFacts, composeLaunch, composePlacementNote, systemAppend } from '@vibench/prompts';
import type { FakeDispatcher } from './support/fake-dispatcher.ts';
import { loadFixture } from './support/fixtures.ts';
import { type TestServer, createProject, getItems, startTestServer } from './support/harness.ts';
import { stopsSessions as stopsLikeDispatcher } from './support/queue.ts';
import { makesWorktrees, worktreePath } from './support/worktrees.ts';
import { settles, startPayloadOf, startedBy } from './support/engine.ts';

// Rebasing a worktree issue (Issue #77, kb/docs/server-api.md「Rebase」): a rebase session appended to
// the issue with the rebase prompt as its first message. It only works in the worktree, so it neither
// holds nor waits for the project directory.

const STARTED = loadFixture<SessionEvent & { payload: Record<string, unknown> }>('event.session.started');
const TRANSCRIPT = STARTED.payload.transcriptPath as string;
const SELECTION = { agent: 'claude', model: 'claude-opus-5-5' };

/** The default rebase prompt (@vibench/prompts) for the issue's worktree at workdir on branch, onto main. */
function rebaseText(
  issue: IssueFacts,
  worktree: { path: string; branch: string },
  projectPath: string,
  previousTranscript: string | null,
): string {
  return composeLaunch({
    message: { kind: 'rebase', issue, worktree: { ...worktree, target: 'main' }, projectPath, previousTranscript },
  }).text;
}

/** A worktree issue whose first session has started; its first turn is still going. */
async function setup(input: Record<string, unknown> = {}) {
  const server = await startTestServer();
  const dispatcher = await server.connectDispatcher();
  makesWorktrees(dispatcher);
  stopsLikeDispatcher(dispatcher);
  const project = await createProject(server);
  const created = await startedBy(
    server,
    server.api.post(`/api/projects/${project.id}/issues`, {
      title: '登录接口',
      description: '给项目加上登录接口',
      workspace: 'worktree',
      start: true,
      ...input,
    }),
    dispatcher,
    STARTED.payload,
  );
  expect(created.body.startError).toBeNull();
  const issue = created.body.issue;
  const sessionId: string = issue.run.session.id;
  return { server, dispatcher, project, issue, sessionId, db: server.runtime.db, branch: issue.run.taskBranch as string };
}

/** The same, with the first turn over: the session is there and idle. */
async function idle(input: Record<string, unknown> = {}) {
  const context = await setup(input);
  await finishTurn(context.server, context.dispatcher, context.sessionId);
  await expect.poll(() => context.dispatcher.commandsNamed('worktree.status').length).toBe(2);
  return context;
}

/** The turn ends and the session settles: what follows a quiet session (the look at the worktree) is sent. */
async function finishTurn(server: TestServer, dispatcher: FakeDispatcher, sessionId: string): Promise<void> {
  const end = dispatcher.emit('event.session.message.result', { sessionId });
  await dispatcher.waitForAck(sessionId, end.seq);
  settles(server, dispatcher);
}

function rebase(server: TestServer, issueId: string, body: Record<string, unknown> = SELECTION) {
  return startedBy(server, server.api.post(`/api/issues/${issueId}/rebase`, body), server.dispatchers.at(-1), STARTED.payload);
}

async function preview(server: TestServer, issueId: string) {
  const response = await server.api.get(`/api/issues/${issueId}/rebase/preview`);
  expect(response.status).toBe(200);
  return response.body as { text: string; target: string; selection: Record<string, unknown> };
}

async function activities(server: TestServer, issueId: string): Promise<any[]> {
  return (await server.api.get(`/api/issues/${issueId}/activities`)).body.activities;
}

describe('Rebase 会话', () => {
  it('停掉当前会话，在 worktree 里新开一条名为 rebase 的会话（source、origin 都是 rebase），第一条消息与预览一字不差', async () => {
    const { server, dispatcher, project, issue, sessionId, branch, db } = await idle();
    const shown = await preview(server, issue.id);
    expect(shown.target).toBe('main');
    expect(shown.text).toBe(
      rebaseText(
        {
          id: issue.id,
          number: issue.number,
          title: '登录接口',
          description: '给项目加上登录接口',
          extraRequirements: null,
        },
        { path: worktreePath(branch), branch },
        project.path,
        TRANSCRIPT,
      ),
    );

    const result = await rebase(server, issue.id);
    expect(result.status).toBe(200);
    expect(result.body.startError).toBeNull();

    const names = dispatcher.commands.map((c) => c.name);
    expect(dispatcher.commandsNamed('session.stop').map((c) => c.payload.sessionId)).toEqual([sessionId]);
    expect(names.lastIndexOf('session.stop')).toBeLessThan(names.lastIndexOf('session.start'));
    const start = { payload: startPayloadOf(dispatcher) };
    expect(start.payload).toMatchObject({
      agent: 'claude',
      model: 'claude-opus-5-5',
      cwd: worktreePath(branch),
      systemAppend: systemAppend({
        placement: composePlacementNote({
          kind: 'worktree',
          path: worktreePath(branch),
          branch,
          target: 'main',
          projectPath: project.path,
        }),
        note: result.body.issue.run.session.sessionNote,
      }),
      prompt: shown.text,
      planMode: false,
    });
    expect(start.payload).not.toHaveProperty('resume');

    const rebased = result.body.issue;
    expect(rebased.run.status).toBe('running');
    expect(rebased.run.sessions.map((s: any) => s.name)).toEqual(['planning', 'rebase']);
    expect(rebased.run.session).toMatchObject({
      id: start.payload.sessionId,
      name: 'rebase',
      source: 'rebase',
      title: `Rebase ${branch} 到 main`,
      previousSessionId: sessionId,
      planMode: false,
      writesCode: true,
    });
    expect(db.select().from(sessions).where(eq(sessions.id, rebased.run.session.id)).get()).toMatchObject({
      source: 'rebase',
      prompt: shown.text,
    });
    const [first] = await getItems(server, rebased.run.session.id);
    expect(first).toMatchObject({ kind: 'user_message', text: shown.text, origin: 'rebase', delivery: 'delivered' });
    const startedActivities = (await activities(server, issue.id)).filter((a) => a.kind === 'session_started');
    expect(startedActivities.at(-1)).toMatchObject({
      sessionId: rebased.run.session.id,
      data: { name: 'rebase', trigger: 'start' },
    });
  });
});
