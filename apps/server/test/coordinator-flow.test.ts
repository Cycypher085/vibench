import { fullOverview } from './support/overview.ts';
import { crdBatchAttempts } from '@vibench/coordinator';
import type { CoordinatorBlockResponse, CoordinatorDetailVNext, CoordinatorThreadPageVNext } from '@vibench/http';
import { asReplicaItems, asReplicaSessions } from '@vibench/sessions';
import { claude, type NativeEvent } from '@vibench/sessions/testing';
import { and, eq, inArray } from 'drizzle-orm';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, onTestFinished } from '@vibench/test-kit';
import { coordinatorProject, hello, reportedHome, started } from './support/coordinator.ts';
import { type FakeDispatcher, timedOut } from './support/fake-dispatcher.ts';
import { agentEnvOf, SECRET, startFileTestServer, type TestServer } from './support/harness.ts';
import { authenticateAgentSession } from '../src/domain/agent-access.ts';
import { waitFor } from './support/wait.ts';

const url = (id: string) => `/api/coordinators/${id}`;
const options = { agentSessions: { tickMs: 0 } };
const userText = 'Please open a Worker, and report its reply';

async function scenario({ hold = false, start = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-coordinator-flow-'));
  const original = await startFileTestServer(join(dir, 'original.sqlite'), {}, undefined, options);
  let restarted: TestServer | undefined;
  onTestFinished(async () => {
    await (restarted ?? original).close();
    rmSync(dir, { recursive: true, force: true });
  });
  const { project, dispatcher } = await coordinatorProject(original);
  const release = hold ? dispatcher.hold('session.send') : undefined;
  const response = await original.api.post<CoordinatorDetailVNext>('/api/coordinators', { projectId: project.id });
  expect(response.status).toBe(201);
  const { id } = response.body.summary;
  expect((await original.api.post(`${url(id)}/messages`, { text: userText })).status).toBe(201);
  const command = await dispatcher.waitForCommand('session.start');
  const { sessionId: router } = command.payload;
  if (start) await started(dispatcher, router);

  async function restart() {
    const path = join(dir, 'restart.sqlite');
    original.runtime.db.$client.prepare('VACUUM INTO ?').run(path);
    await original.close();
    restarted = await startFileTestServer(path, {}, undefined, options);
    return restarted;
  }
  return { original, dispatcher, id, router, restart, release };
}

async function reconnect(server: TestServer) {
  return server.connectDispatcher({
    hello: { dispatcher: { ...hello.dispatcher, vibenchHome: reportedHome } },
    prepare: (d) => d.replyWith('repo.status', 'result.repo.status'),
  });
}

async function emit(dispatcher: FakeDispatcher, sessionId: string, events: NativeEvent[], first?: number) {
  let seq = first;
  let last = 0;
  for (const event of events) {
    const fixture = event.name === 'session.message' ? 'event.session.message.assistant' : `event.${event.name}`;
    last = dispatcher.emit(fixture, { sessionId, seq, name: event.name, payload: event.payload } as never).seq;
    seq = last + 1;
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
const block = async (server: TestServer, id: string, n = 1) =>
  (await server.api.get<CoordinatorBlockResponse>(`${url(id)}/blocks/${n}`)).body;
const entries = async (server: TestServer, id: string) =>
  (await server.api.get<CoordinatorThreadPageVNext>(`${url(id)}/thread?after=0&limit=200`)).body.entries;

async function oneInputPerAttempt(server: TestServer, id: string, ...routerSessions: string[]) {
  const thread = await entries(server, id);
  expect(thread.map(({ seq }) => seq)).toEqual(thread.map((_, index) => index + 1));
  const attempts = server.runtime.db
    .select()
    .from(crdBatchAttempts)
    .where(eq(crdBatchAttempts.coordinatorId, id))
    .all();
  // The batches' inputs by their ids (D10), as the attempts keep them; the server's copy of the device's items.
  const sent = server.runtime.db
    .select({ inputId: asReplicaItems.inputUuid })
    .from(asReplicaItems)
    .where(
      and(
        inArray(asReplicaItems.sessionId, routerSessions),
        eq(asReplicaItems.kind, 'user_message'),
        eq(asReplicaItems.origin, 'coordinator_batch'),
      ),
    )
    .all()
    .map(({ inputId }) => inputId);
  expect(new Set(attempts.map(({ inputId }) => inputId)).size).toBe(attempts.length);
  expect(sent.sort()).toEqual(attempts.map(({ inputId }) => inputId).sort());
}

it('gives only the Worker a CLI credential and keeps it out of Issue commands', async () => {
  const { original: server, dispatcher, id, router } = await scenario();
  expect(await call(server, id, router, 'open_worker', { name: 'builder', message: 'Begin' })).toMatchObject({
    isError: false,
  });
  const { sessionId: worker, env } = (await dispatcher.waitForCommand('session.start', 1)).payload;
  const { db } = server.runtime;
  const launch = (sid: string) =>
    db.select().from(asReplicaSessions).where(eq(asReplicaSessions.id, sid)).get()!.launch;
  expect(launch(router).cliEnv).toBeUndefined();
  expect(launch(worker).cliEnv).toBe(true);
  expect(env).toMatchObject(agentEnvOf(server, worker));

  const cli = server.anonymous();
  const bearer = (sid: string) => `Bearer ${agentEnvOf(server, sid).VIBENCH_SESSION_AUTH}`;
  for (const [sid, auth] of [
    [router, bearer(router)],
    [worker, bearer(router)],
  ] as const) {
    cli.extraHeaders['X-Vibench-Session'] = sid;
    cli.extraHeaders.Authorization = auth;
    expect(await cli.get('/agent/v1/issues')).toMatchObject({
      status: 401,
      body: { error: { code: 'invalid_agent_credential' } },
    });
  }
  cli.extraHeaders['X-Vibench-Session'] = worker;
  cli.extraHeaders.Authorization = bearer(worker);
  const denied = { status: 403, body: { error: { code: 'coordinator_worker_use_issue_tools' } } };
  expect(await cli.get('/agent/v1/issues')).toMatchObject(denied);
  expect(await cli.post('/agent/v1/issues/1/comments', { text: 'No' })).toMatchObject(denied);
  expect(await cli.get('/api/issue-choices')).toMatchObject({ status: 401 });
  expect(authenticateAgentSession(db, SECRET, worker, bearer(worker))).toEqual({
    kind: 'worker',
    coordinatorId: id,
    worker: 'builder',
  });
});

it('runs through HTTP, Router MCP, a Worker reply and the next Router batch', async () => {
  const { original, dispatcher, id, router } = await scenario();
  const first = (await dispatcher.waitForCommand('session.send')).payload;
  expect(first.text).toContain(userText);
  expect(await call(original, id, router, 'open_worker', { name: 'builder', message: 'Begin' })).toMatchObject({
    isError: false,
  });
  const worker = (await dispatcher.waitForCommand('session.start', 1)).payload.sessionId;
  await started(dispatcher, worker);
  const input = (await dispatcher.waitForCommand('session.send', 1)).payload;
  expect(input).toMatchObject({ sessionId: worker, text: expect.stringContaining('Begin') });
  await emit(dispatcher, router, claude.turn({ inputs: [first.inputId!], reply: 'Waiting for builder' }));
  await emit(dispatcher, worker, claude.turn({ inputs: [input.inputId!], reply: 'Worker answer' }));
  const next = (await dispatcher.waitForCommand('session.send', 2)).payload;
  expect(next).toMatchObject({ sessionId: router, text: expect.stringContaining('Worker answer') });
  await emit(dispatcher, router, claude.turn({ inputs: [next.inputId!], reply: 'Router answer' }));
  const thread = await entries(original, id);
  expect(thread).toMatchObject([
    { kind: 'user.message', placement: { inBatch: 1 } },
    { kind: 'router.call', placement: { byBatch: 1 }, content: { tool: 'open_worker' } },
    { kind: 'router.turn_end', placement: { byBatch: 1 }, content: { reply: 'Waiting for builder' } },
    { kind: 'worker.turn_end', placement: { inBatch: 2 }, content: { reply: 'Worker answer' } },
    { kind: 'router.turn_end', placement: { byBatch: 2 }, content: { reply: 'Router answer' } },
  ]);
  expect(await detail(original, id)).toMatchObject({
    router: { state: 'idle' },
  });
  expect(await block(original, id, 2)).toMatchObject({ block: { state: 'done', inputs: { firstSeq: 4, count: 1 } } });
  await oneInputPerAttempt(original, id, router);
});

it('keeps a recorded tool call across a restart and treats replayed native events only once', async () => {
  const { original, dispatcher, id, router, restart } = await scenario();
  const input = (await dispatcher.waitForCommand('session.send')).payload;
  await emit(dispatcher, router, claude.taken(input.inputId!), 2);
  expect(
    await call(original, id, router, 'write_status', {
      title: 'Persisted',
      goal: 'A project',
      summary: 'A tool was called',
      next: 'Send the reply',
    }),
  ).toMatchObject({ isError: false });
  const before = await entries(original, id);
  const next = await restart();
  expect(await entries(next, id)).toEqual(before);
  expect(await detail(next, id)).toMatchObject({ meta: { title: 'Persisted' }, router: { state: 'processing' } });
  const d = await reconnect(next);
  expect(d.welcome?.sync).toContainEqual(expect.objectContaining({ sessionId: router }));
  await emit(
    d,
    router,
    [...claude.taken(input.inputId!), claude.result({ inputs: [input.inputId!], reply: 'Once' })],
    2,
  );
  expect(await entries(next, id)).toEqual([
    ...before,
    expect.objectContaining({ kind: 'router.turn_end', placement: expect.objectContaining({ byBatch: 1 }) }),
  ]);
  expect(d.commandsNamed('session.send')).toHaveLength(0);
  await oneInputPerAttempt(next, id, router);
});

/**
 * The Router's input on its way to claude when the server restarts. Since step 11 the session runs on the device,
 * which the restart leaves alone: the server knows the session again from the device's sync, and the input stays
 * on its way. noAnswer: the device's runner then gets no answer for it, so whether claude has it is unknown
 * (before step 11 the server's restart made it unknown, review R16).
 */
async function withoutReceipt({ noAnswer = false } = {}) {
  const { dispatcher, id, router, restart, release } = await scenario({ hold: true });
  const pending = (await dispatcher.waitForCommand('session.send')).payload;
  const server = await restart();
  expect(await detail(server, id)).toMatchObject({ router: { state: 'processing', reason: null } });
  const d = await reconnect(server);
  expect(d.welcome?.sync).toContainEqual(expect.objectContaining({ sessionId: router, known: true }));
  if (noAnswer) {
    release!(timedOut('session.send'));
    await waitFor(async () => (await detail(server, id)).router.state === 'stopped', 'the Router stopped');
  }
  return { server, d, id, router, pending };
}

it('stays processing through replay when the echoed input survives the restart', async () => {
  const { server, d, id, router, pending } = await withoutReceipt();
  expect(await detail(server, id)).toMatchObject({ router: { state: 'processing' } });
  await emit(d, router, claude.taken(pending.inputId!, pending.text), 2);
  expect(await detail(server, id)).toMatchObject({ router: { state: 'processing' } });
  await emit(d, router, [claude.result({ inputs: [pending.inputId!], reply: 'Once' })]);
  expect(await detail(server, id)).toMatchObject({ router: { state: 'idle' } });
  expect(await block(server, id)).toMatchObject({ block: { state: 'done' } });
  expect((await entries(server, id)).map(({ kind }) => kind)).toEqual(['user.message', 'router.turn_end']);
  expect(d.commandsNamed('session.send')).toHaveLength(0);
  await oneInputPerAttempt(server, id, router);
});

it.each([true, false])(
  'after replay without an echo, attributes the late reply only when it lists the input (%s)',
  async (listInputs) => {
    const { server, d, id, router, pending } = await withoutReceipt({ noAnswer: true });
    expect(await detail(server, id)).toMatchObject({ router: { state: 'stopped', reason: { code: 'uncertain' } } });
    await emit(d, router, claude.turn({ inputs: [pending.inputId!], listInputs, reply: 'Late reply' }), 2);
    const thread = await entries(server, id);
    expect(thread.map(({ kind }) => kind)).toEqual(['user.message', 'system.event', 'router.turn_end']);
    expect(thread.at(-1)).toMatchObject({
      placement: { byBatch: listInputs ? 1 : null },
      content: { reply: 'Late reply' },
    });
    expect(await detail(server, id)).toMatchObject({
      router: { state: listInputs ? 'idle' : 'stopped' },
    });
    expect(await block(server, id)).toMatchObject({ block: { state: listInputs ? 'done' : 'processing' } });
    expect(d.commandsNamed('session.send')).toHaveLength(0);
    await oneInputPerAttempt(server, id, router);
  },
);

it('replaces an uncertain Router, passes on what it did and ignores the old session', async () => {
  const { server, d, id, router, pending } = await withoutReceipt({ noAnswer: true });
  expect(
    await call(server, id, router, 'write_status', {
      title: 'Existing status',
      goal: 'A project',
      summary: 'A reply is late',
      next: 'Retry it',
    }),
  ).toMatchObject({
    isError: false,
  });
  const before = await entries(server, id);
  const retried = await server.api.post(`${url(id)}/router/retry`);
  expect(retried.status).toBe(200);
  expect((await d.waitForCommand('session.stop')).payload.sessionId).toBe(router);
  const replacement = (await d.waitForCommand('session.start')).payload.sessionId;
  expect(replacement).not.toBe(router);
  await started(d, replacement);
  const sent = (await d.waitForCommand('session.send')).payload;
  expect(sent.sessionId).toBe(replacement);
  expect(sent.text).toContain('Existing status');
  expect(sent.text).toContain(userText);
  expect(sent.text).toContain('write_status');
  expect(await call(server, id, router, 'write_status', { title: 'Old call' })).toMatchObject({ isError: true });
  await emit(d, router, claude.turn({ inputs: [pending.inputId!], reply: 'Old reply' }), 2);
  expect(await entries(server, id)).toEqual(before);
  await emit(d, replacement, claude.turn({ inputs: [sent.inputId!], reply: 'Fresh answer' }));
  expect(await entries(server, id)).toEqual([
    ...before,
    expect.objectContaining({
      kind: 'router.turn_end',
      from: 'router',
      session: { who: 'router', n: 2, id: replacement },
      placement: expect.objectContaining({ byBatch: 1, byAttempt: 2 }),
      content: { reply: 'Fresh answer' },
    }),
  ]);
  expect(await detail(server, id)).toMatchObject({
    meta: { title: 'Existing status' },
    router: { state: 'idle' },
  });
  expect(await block(server, id)).toMatchObject({
    block: { state: 'done' },
    attempts: [{ outcome: 'uncertain' }, { via: 'replace', outcome: 'replied' }],
  });
  expect(d.commandsNamed('session.send')).toHaveLength(1);
  await oneInputPerAttempt(server, id, router, replacement);
});

it('retries a failed turn in the same Router session', async () => {
  const { original, dispatcher, id, router, restart } = await scenario();
  const input = (await dispatcher.waitForCommand('session.send')).payload;
  const turn = claude.turn({ inputs: [input.inputId!], end: 'error', errorText: 'API Error: 529' });
  await emit(dispatcher, router, turn, 2);
  expect(await detail(original, id)).toMatchObject({ router: { state: 'stopped', reason: { code: 'turn_error' } } });
  const server = await restart();
  const d = await reconnect(server);
  const before = await entries(server, id);
  expect((await server.api.post(`${url(id)}/router/retry`)).body).toMatchObject({
    router: { state: 'processing', session: { n: 1, id: router } },
  });
  const retried = (await d.waitForCommand('session.send')).payload;
  expect(retried.sessionId).toBe(router);
  expect(retried.inputId).not.toBe(input.inputId);
  await emit(d, router, claude.turn({ inputs: [retried.inputId!], reply: 'Recovered' }), turn.length + 2);
  expect(await entries(server, id)).toEqual([
    ...before,
    expect.objectContaining({
      kind: 'router.turn_end',
      from: 'router',
      session: { who: 'router', n: 1, id: router },
      placement: expect.objectContaining({ byBatch: 1, byAttempt: 2 }),
      content: { reply: 'Recovered' },
    }),
  ]);
  expect(await detail(server, id)).toMatchObject({
    router: { state: 'idle' },
  });
  expect(await block(server, id)).toMatchObject({
    block: { state: 'done' },
    attempts: [{ outcome: 'failed' }, { via: 'deliver', outcome: 'replied' }],
  });
  expect(d.commandsNamed('session.start')).toHaveLength(0);
  await oneInputPerAttempt(server, id, router);
});

it('waits for a device at startup without adding wait or resume entries', async () => {
  const { dispatcher, id, router, restart } = await scenario({ start: false });
  const server = await restart();
  expect((await entries(server, id)).map(({ kind }) => kind)).toEqual(['user.message']);
  const d = await reconnect(server);
  // The start went out before the restart; the device has it still (step 11) and does not start it again.
  expect(dispatcher.commandsNamed('session.start').map((command) => command.payload.sessionId)).toEqual([router]);
  await started(d, router);
  expect(d.commandsNamed('session.start')).toEqual([]);
  const sent = (await d.waitForCommand('session.send')).payload;
  await emit(d, router, claude.turn({ inputs: [sent.inputId!], reply: 'Here' }));
  await waitFor(async () => (await detail(server, id)).router.state === 'idle');
  expect((await entries(server, id)).map(({ kind }) => kind)).toEqual(['user.message', 'router.turn_end']);
  expect(d.commandsNamed('session.send')).toHaveLength(1);
  await oneInputPerAttempt(server, id, router);
});
