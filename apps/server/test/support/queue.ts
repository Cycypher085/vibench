import { createHash } from 'node:crypto';
import { expect } from '@vibench/test-kit';
import type { WebEvent } from '../../src/bus.ts';
import { appliedReport } from './applied-report.ts';
import { runEngine, startedBy } from './engine.ts';
import type { FakeDispatcher } from './fake-dispatcher.ts';
import { type TestServer, createProject, getIssue, startTestServer, waitFor } from './harness.ts';
import { emitPlan, planVersionPath } from './plans.ts';
import { makesWorktrees } from './worktrees.ts';

// The main branch held by issues and the queue for it (kb/plans/2026-11-09-auto-queue.md).

export const SELECTION = { agent: 'claude', model: 'claude-opus-5-5' } as const;
export const PROJECT_PATH = '/Users/me/Code/demo';

export interface Bench {
  server: TestServer;
  dispatcher: FakeDispatcher;
  project: any;
  db: TestServer['runtime']['db'];
  pushes: WebEvent[];
}

/** A server, its dispatcher (stopping and making worktrees like the real one) and a project. */
export async function bench(options: Parameters<typeof startTestServer>[2] = {}): Promise<Bench> {
  const server = await startTestServer({}, undefined, options);
  const dispatcher = await server.connectDispatcher();
  stopsSessions(dispatcher);
  makesWorktrees(dispatcher);
  const project = await createProject(server, PROJECT_PATH);
  const pushes: WebEvent[] = [];
  server.runtime.bus.subscribe((event) => pushes.push(event));
  return { server, dispatcher, project, db: server.runtime.db, pushes };
}

/** session.stop as the real dispatcher does it: the requests its process waits on are cancelled, then it ends. */
export function stopsSessions(dispatcher: FakeDispatcher): void {
  dispatcher.on('session.stop', (c) => {
    const { sessionId } = c.payload;
    for (const requestId of dispatcher.pendingRequests(sessionId))
      dispatcher.emit('event.session.request_cancelled', { sessionId, payload: { requestId, reason: 'stopped' } } as never);
    dispatcher.emit('event.session.ended.stopped', { sessionId });
    return { kind: 'result', name: c.name, ok: true, payload: {} };
  });
}

export async function started(dispatcher: FakeDispatcher, sessionId: string): Promise<void> {
  const event = dispatcher.emit('event.session.started', { sessionId });
  await dispatcher.waitForAck(sessionId, event.seq);
  // On the device engine the device hands claude the words it holds once claude runs: what claude says next comes
  // after them, as on a real device.
  const of = (name: 'sessions.send' | 'session.send') =>
    dispatcher.commandsNamed(name).some((c) => c.payload.sessionId === sessionId);
  if (dispatcher.machine?.hosts(sessionId) && of('sessions.send'))
    await waitFor(() => of('session.send') || undefined, 'the first words handed to claude');
}

/**
 * The session a case started says started: on the old way the case says it; on the device engine startedBy had the
 * device take the first words and say it, so that the events a case sends next come after them, as claude's do.
 */
async function startedHere(b: Bench, sessionId: string): Promise<void> {
  if (runEngine() === 'legacy') await started(b.dispatcher, sessionId);
  else await b.dispatcher.waitForAck(sessionId, 1);
}

export async function turnEnds(dispatcher: FakeDispatcher, sessionId: string): Promise<void> {
  const event = dispatcher.emit('event.session.message.result', { sessionId });
  await dispatcher.waitForAck(sessionId, event.seq);
}

/** Creates an issue of the project; start: true starts it. Answers what the server answered. */
export async function create(b: Bench, input: Record<string, unknown> = {}) {
  return b.server.api.post(`/api/projects/${b.project.id}/issues`, {
    title: '登录接口', description: '给项目加上登录接口', workspace: 'main', initialKind: 'default', planMode: false, ...input,
  });
}

/** A main-branch issue started straight on its work (直接执行) whose session has started: it holds the project directory. */
export async function holding(b: Bench, input: Record<string, unknown> = {}) {
  const created = await startedBy(b.server, create(b, { title: '持有者', start: true, ...input }), b.dispatcher);
  expect(created.status).toBe(201);
  const issue = created.body.issue;
  expect(issue.run.status).toBe('running');
  await startedHere(b, issue.run.session.id);
  return getIssue(b.server, issue.id);
}

/** A main-branch issue in plan mode whose first plan waits for review; path: where that version is. */
export async function planned(b: Bench, input: Record<string, unknown> = {}) {
  const created = await startedBy(b.server, create(b, { title: '规划', initialKind: 'planning', planMode: true, start: true, ...input }), b.dispatcher);
  const issue = created.body.issue;
  await startedHere(b, issue.run.session.id);
  emitPlan(b.dispatcher, issue.run.session.id);
  await b.dispatcher.waitForAck(issue.run.session.id, 2);
  return { issue: await getIssue(b.server, issue.id), path: await planVersionPath(b.server, issue.id) };
}

/** An Agent verification verdict applied to the issue's main session (Reporter's report). */
export function verdict(b: Bench, sessionId: string, cwd: string, value: 'pass' | 'fail' | 'needs_user') {
  const bytes = Buffer.from('# 验证报告\n');
  return appliedReport(b.server, sessionId, {
    development: 'done', verification: 'done', verdict: value, conclusion: '验证结论', confirmItems: value === 'needs_user' ? ['人工确认'] : [],
    report: { path: `${cwd}/report.md`, name: 'report.md', size: bytes.length, bytes, sha256: createHash('sha256').update(bytes).digest('hex'), modifiedAt: null },
  });
}

export async function activityKinds(b: Bench, issueId: string): Promise<{ kind: string; data: any; sessionId: string | null }[]> {
  return (await b.server.api.get(`/api/issues/${issueId}/activities`)).body.activities;
}

export const holderOf = (issue: any) => ({ id: issue.id, number: issue.number, title: issue.title });
