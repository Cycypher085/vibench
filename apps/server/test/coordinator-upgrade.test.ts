import { fullOverview } from './support/overview.ts';
import type { CoordinatorDetailVNext, CoordinatorThreadPageVNext } from '@vibench/http';
import { claude, type NativeEvent } from '@vibench/sessions/testing';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, it, onTestFinished } from '@vibench/test-kit';
import { coordinatorProject, hello, reportedHome, started } from './support/coordinator.ts';
import type { FakeDispatcher } from './support/fake-dispatcher.ts';
import { startFileTestServer, type TestServer } from './support/harness.ts';
import { quiet } from './support/quiet.ts';

// Phase 5 step 11 (sessions-on-device.md, question 10): a Coordinator still open on sessions from before the
// sessions ran on the devices is ended at the start, cause system_upgrade. Those sessions are on no device:
// nothing is sent for them, and the Coordinator can be reopened and go on in new ones. The second migration
// leaves the old sessions as this test does by hand: ended, dead, origin legacy (migration.test.ts).

const url = (id: string) => `/api/coordinators/${id}`;
const options = { agentSessions: { tickMs: 0 } };

async function emit(dispatcher: FakeDispatcher, sessionId: string, events: NativeEvent[]) {
  let last = 0;
  for (const event of events) {
    const fixture = event.name === 'session.message' ? 'event.session.message.assistant' : `event.${event.name}`;
    last = dispatcher.emit(fixture, { sessionId, name: event.name, payload: event.payload } as never).seq;
  }
  await dispatcher.waitForAck(sessionId, last);
}

function connect(server: TestServer) {
  return server.connectDispatcher({
    hello: { dispatcher: { ...hello.dispatcher, vibenchHome: reportedHome } },
    prepare: (d) => d.replyWith('repo.status', 'result.repo.status'),
    restarted: true,
  });
}

it('ends a Coordinator on sessions from before the upgrade, once; reopened it goes on in new sessions, nothing sent for the old', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-coordinator-upgrade-'));
  const servers: TestServer[] = [];
  onTestFinished(async () => {
    for (const server of servers) await server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const original = await startFileTestServer(join(dir, 'original.sqlite'), {}, undefined, options);
  servers.push(original);
  const { project, dispatcher } = await coordinatorProject(original);
  const created = await original.api.post<CoordinatorDetailVNext>('/api/coordinators', { projectId: project.id });
  const { id } = created.body.summary;
  await original.api.post(`${url(id)}/messages`, { text: 'Before the upgrade' });
  const router = (await dispatcher.waitForCommand('session.start')).payload.sessionId;
  await started(dispatcher, router);
  const mcp = original.anonymous();
  mcp.extraHeaders.Authorization = `Bearer ${original.runtime.agentSessions.sessions.credentialOf(router)}`;
  const opened = await mcp.post(`/mcp/${id}/router`, {
    id: 1,
    jsonrpc: '2.0',
    method: 'tools/call',
    params: { name: 'open_worker', arguments: { name: 'builder', message: 'Begin' } },
  });
  expect(opened.body.result).toMatchObject({ isError: false });
  const worker = (await dispatcher.waitForCommand('session.start', 1)).payload.sessionId;
  await started(dispatcher, worker);
  // An open Coordinator beside it on new sessions: left alone.
  const other = (await original.api.post<CoordinatorDetailVNext>('/api/coordinators', { projectId: project.id })).body
    .summary.id;

  // The database as the second migration leaves it: the Router's and the Worker's sessions are from before it.
  const upgraded = join(dir, 'upgraded.sqlite');
  original.runtime.db.$client.prepare('VACUUM INTO ?').run(upgraded);
  await original.close();
  {
    using client = new DatabaseSync(upgraded);
    for (const session of [router, worker]) {
      client
        .prepare("UPDATE as_replica_sync SET origin = 'legacy', dead = 1, lost = 0 WHERE session_id = ?")
        .run(session);
      client
        .prepare("UPDATE as_replica_sessions SET status = 'ended', end_reason = 'lost', dead = 1 WHERE id = ?")
        .run(session);
    }
    client.exec('DELETE FROM as_commands');
    client.exec('PRAGMA journal_mode = DELETE');
  }

  const server = await startFileTestServer(upgraded, {}, undefined, options);
  servers.push(server);
  const detail = async (coordinator = id) => (await fullOverview(server.api, url(coordinator))).body;
  const thread = async () =>
    (await server.api.get<CoordinatorThreadPageVNext>(`${url(id)}/thread?after=0&limit=200`)).body.entries;
  const commands = () => server.runtime.db.$client.prepare('SELECT * FROM as_commands').all();
  expect((await detail()).summary.state).toBe('ended');
  expect((await thread()).filter(({ kind }) => kind === 'system.event')).toMatchObject([
    { content: { event: 'coordinator_ended', cause: 'system_upgrade' } },
  ]);
  expect((await detail(other)).summary.state).toBe('open');
  expect(commands()).toEqual([]);

  const d = await connect(server);
  await quiet(d);
  expect(d.commands.filter((command) => command.name.startsWith('session.'))).toEqual([]);
  expect(commands()).toEqual([]);

  // Reopened, the batch the old Router never answered goes on in a new session; none is for the old one.
  expect((await server.api.post(`${url(id)}/reopen`, {})).status).toBe(200);
  expect((await detail()).summary.state).toBe('open');
  const start = (await d.waitForCommand('session.start')).payload;
  expect(start.sessionId).not.toBe(router);
  await started(d, start.sessionId);
  const input = (await d.waitForCommand('session.send')).payload;
  expect(input.text).toContain('Before the upgrade');
  await emit(d, start.sessionId, claude.turn({ inputs: [input.inputId!], reply: 'Back' }));
  expect((await thread()).at(-1)).toMatchObject({ kind: 'router.turn_end', content: { reply: 'Back' } });
  expect((await detail()).router.state).toBe('idle');
  expect(d.commandsNamed('session.start').map((command) => command.payload.sessionId)).toEqual([start.sessionId]);
  expect(commands().map((row) => (row as { session_id: string }).session_id)).not.toContain(router);
  expect(commands().map((row) => (row as { session_id: string }).session_id)).not.toContain(worker);
  expect(commands().length).toBeGreaterThan(0);

  // The next start does not end it again.
  const again = join(dir, 'again.sqlite');
  server.runtime.db.$client.prepare('VACUUM INTO ?').run(again);
  const next = await startFileTestServer(again, {}, undefined, options);
  servers.push(next);
  expect((await fullOverview(next.api, url(id))).body.summary.state).toBe('open');
  expect(
    (await next.api.get<CoordinatorThreadPageVNext>(`${url(id)}/thread?after=0&limit=200`)).body.entries.filter(
      ({ kind, content }) => kind === 'system.event' && (content as { event?: string }).event === 'coordinator_ended',
    ),
  ).toHaveLength(1);
});
