import { fullOverview } from './support/overview.ts';
import type { CoordinatorBlockResponse, CoordinatorDetailVNext, CoordinatorThreadPageVNext } from '@vibench/http';
import { claude, type NativeEvent } from '@vibench/sessions/testing';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, onTestFinished } from '@vibench/test-kit';
import { coordinatorProject, hello, reportedHome, started } from './support/coordinator.ts';
import type { FakeDispatcher } from './support/fake-dispatcher.ts';
import { startFileTestServer, type TestServer } from './support/harness.ts';
import { quiet } from './support/quiet.ts';
import { waitFor } from './support/wait.ts';

// Criteria 2 and 3 of kb/plans/2026-12-07-runtime-layering (the Router's half; sessions-on-device.md「和
// rl-router-retry 的关系」), with the sessions on the fake Dispatcher's device and the server's proxy between
// (step 11): the device's start order puts the batch the Router was working on in the lost end's handed
// inputs, the proxy hands that end over, the Router stops and the Coordinator's tick retries the batch by
// itself in a new session (10a of kb/plans/coordinator/clocks-and-recovery.md: twice, then given up). The
// rules themselves are tested in packages/coordinator/test/router-clock.test.ts and retry.test.ts. The
// server's own timer is off here (tickMs 0): the tests call the Coordinator's tick.

const url = (id: string) => `/api/coordinators/${id}`;
const options = { agentSessions: { tickMs: 0 } };
const userText = 'Please write the status, then report';
const status = { title: 'Kept', goal: 'A project', summary: 'The status was written', next: 'Report' };

/** A Coordinator whose Router took the user's batch and wrote the status: it is at work on it. */
async function working(routerMode: 'isolated' | 'in-project' = 'isolated') {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-router-retry-'));
  const original = await startFileTestServer(join(dir, 'original.sqlite'), {}, undefined, options);
  let current = original;
  onTestFinished(async () => {
    await current.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const { project, dispatcher } = await coordinatorProject(original);
  const created = await original.api.post<CoordinatorDetailVNext>('/api/coordinators', {
    projectId: project.id,
    routerMode,
  });
  const { id } = created.body.summary;
  expect((await original.api.post(`${url(id)}/messages`, { text: userText })).status).toBe(201);
  const router = (await dispatcher.waitForCommand('session.start')).payload.sessionId;
  await started(dispatcher, router);
  const input = (await dispatcher.waitForCommand('session.send')).payload;
  await emit(dispatcher, router, claude.taken(input.inputId!, input.text));
  expect(await call(original, id, router, 'write_status', status)).toMatchObject({ isError: false });

  /** The server stops; what happens meanwhile happens; a new server starts on its database. */
  async function away(meanwhile: () => void) {
    const path = join(dir, 'restart.sqlite');
    original.runtime.db.$client.prepare('VACUUM INTO ?').run(path);
    await original.close();
    meanwhile();
    current = await startFileTestServer(path, {}, undefined, options);
    return current;
  }
  return { server: original, dispatcher, id, router, away };
}

function connect(server: TestServer, restarted = false) {
  return server.connectDispatcher({
    hello: { dispatcher: { ...hello.dispatcher, vibenchHome: reportedHome } },
    prepare: (d) => d.replyWith('repo.status', 'result.repo.status'),
    restarted,
  });
}

async function emit(dispatcher: FakeDispatcher, sessionId: string, events: NativeEvent[]) {
  let last = 0;
  for (const event of events) {
    const fixture = event.name === 'session.message' ? 'event.session.message.assistant' : `event.${event.name}`;
    last = dispatcher.emit(fixture, { sessionId, name: event.name, payload: event.payload } as never).seq;
  }
  await dispatcher.waitForAck(sessionId, last);
}

async function call(server: TestServer, id: string, sid: string, tool: string, args: Record<string, unknown>) {
  const api = server.anonymous();
  api.extraHeaders.Authorization = `Bearer ${server.runtime.agentSessions.sessions.credentialOf(sid)}`;
  const response = await api.post(`/mcp/${id}/router`, {
    id: 1,
    jsonrpc: '2.0',
    method: 'tools/call',
    params: { name: tool, arguments: args },
  });
  expect(response.status).toBe(200);
  return response.body.result;
}

const detail = async (server: TestServer, id: string) => (await fullOverview(server.api, url(id))).body;
const block = async (server: TestServer, id: string) =>
  (await server.api.get<CoordinatorBlockResponse>(`${url(id)}/blocks/1`)).body;
const entries = async (server: TestServer, id: string) =>
  (await server.api.get<CoordinatorThreadPageVNext>(`${url(id)}/thread?after=0&limit=200`)).body.entries;
const count = (text: string, part: string) => text.split(part).length - 1;

/** The Router stopped (the lost end handed over); then one tick of the Coordinator, as the server's timer makes. */
async function stoppedThenTick(server: TestServer, id: string) {
  await waitFor(async () => (await detail(server, id)).router.state === 'stopped', 'the Router stopped');
  server.runtime.coordinator.coordinators.tick();
}

/** The batch goes on in a new Router session by itself, with what was done, and the reply ends it. */
async function retriedOnce(server: TestServer, d: FakeDispatcher, id: string, router: string): Promise<string> {
  await stoppedThenTick(server, id);
  const replacement = (await d.waitForCommand('session.start')).payload.sessionId;
  expect(replacement).not.toBe(router);
  expect((await detail(server, id)).router.session?.contextSwitch).toEqual({
    tokens: 300_000,
    defaultTokens: 300_000,
    overrideTokens: null,
    measured: false,
  });
  await started(d, replacement);
  const sent = (await d.waitForCommand('session.send')).payload;
  expect(sent.sessionId).toBe(replacement);
  expect(sent.text).toContain(userText);
  // What was done goes with it, once; the status is not written again.
  expect(count(sent.text, 'write_status')).toBe(1);
  await emit(d, replacement, claude.turn({ inputs: [sent.inputId!], reply: 'Carried on' }));
  const thread = await entries(server, id);
  expect(thread.filter(({ kind }) => kind === 'router.call')).toHaveLength(1);
  // The stop, then the new session's reply: no other entry says it was retried.
  expect(thread.filter(({ kind }) => kind === 'system.event')).toMatchObject([
    { content: { event: 'router_stopped', reason: { code: 'session_lost' } } },
  ]);
  expect(thread.at(-1)).toMatchObject({
    kind: 'router.turn_end',
    session: { who: 'router', n: 2, id: replacement },
    placement: expect.objectContaining({ byBatch: 1, byAttempt: 2 }),
    content: { reply: 'Carried on' },
  });
  expect(await block(server, id)).toMatchObject({
    block: { state: 'done' },
    attempts: [
      { outcome: 'failed', reason: 'session_lost' },
      { via: 'replace', outcome: 'replied' },
    ],
  });
  expect(await detail(server, id)).toMatchObject({ meta: { title: 'Kept' }, router: { state: 'idle' } });
  expect(d.commandsNamed('session.start')).toHaveLength(1);
  return replacement;
}

it('criterion 2: the Dispatcher restarts while the Router works on a batch: the batch goes on in a new session by itself, once', async () => {
  const { server, id, router } = await working();
  const d = await connect(server, true);
  await retriedOnce(server, d, id, router);
});

it('criterion 3: the Dispatcher restarts while the server is down: nothing starts or fails meanwhile; the server back, the batch goes on in a new session', async () => {
  const { dispatcher, id, router, away } = await working();
  const machine = dispatcher.machine!;
  const server = await away(() => {
    // A new Dispatcher process with no server to talk to: the Router's process went with the old one.
    machine.restart();
    expect(machine.device.sessions.get(router)).toMatchObject({ status: 'ended', endReason: 'lost' });
    expect(machine.device.sessions.get(router)?.recoveryFailed).toBeNull();
    expect(dispatcher.commandsNamed('session.start')).toHaveLength(1);
  });
  // The new server knows the Router at work still: the end is on the device until it connects.
  expect(await detail(server, id)).toMatchObject({ router: { state: 'processing' } });
  const d = await connect(server);
  await retriedOnce(server, d, id, router);
});

it('lost after each retry by itself: a second retry in a new session, then given up for a person, no fourth attempt', async () => {
  const { server, id, router } = await working('in-project');
  let d = await connect(server, true);
  const sessions = [router];
  for (let retries = 1; retries <= 2; retries++) {
    await stoppedThenTick(server, id);
    const replacement = (await d.waitForCommand('session.start')).payload.sessionId;
    expect(sessions).not.toContain(replacement);
    sessions.push(replacement);
    await started(d, replacement);
    const sent = (await d.waitForCommand('session.send')).payload;
    await emit(d, replacement, claude.taken(sent.inputId!, sent.text));
    d = await connect(server, true);
  }
  await waitFor(async () => (await detail(server, id)).router.state === 'stopped', 'the Router stopped');
  expect(await detail(server, id)).toMatchObject({
    router: { state: 'stopped', reason: { code: 'session_lost', final: true } },
  });
  server.runtime.coordinator.coordinators.tick();
  await quiet(d);
  expect(d.commandsNamed('session.start')).toEqual([]);
  expect((await block(server, id)).attempts).toMatchObject([
    { outcome: 'failed', reason: 'session_lost' },
    { via: 'replace', outcome: 'failed', reason: 'session_lost' },
    { via: 'replace', outcome: 'failed', reason: 'session_lost' },
  ]);

  const switched = await server.api.post(`${url(id)}/router/switch-session`);
  expect(switched).toMatchObject({
    status: 200,
    body: {
      switched: 'now',
      summary: { attention: [] },
      router: { needsUser: false, autoRetries: 0, switchRequested: false },
    },
  });
  const replacement = (await d.waitForCommand('session.start')).payload;
  expect(sessions).not.toContain(replacement.sessionId);
  await started(d, replacement.sessionId);
  expect(await detail(server, id)).toMatchObject({
    router: { session: { id: replacement.sessionId, mode: 'in-project' } },
  });
});
