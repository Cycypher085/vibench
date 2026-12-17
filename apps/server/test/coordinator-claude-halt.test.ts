import { fullOverview } from './support/overview.ts';
import type { CoordinatorDetailVNext } from '@vibench/http';
import { claude, type NativeEvent } from '@vibench/sessions/testing';
import { expect, it } from '@vibench/test-kit';
import { coordinatorProject, started } from './support/coordinator.ts';
import type { FakeDispatcher } from './support/fake-dispatcher.ts';
import type { TestServer } from './support/harness.ts';
import { startTestServer } from './support/harness.ts';
import { waitFor } from './support/wait.ts';

// W5 of kb/plans/coordinator/clocks-and-recovery.md (criteria 8 and 11) on the real path: the sessions run in the
// package on the fake Dispatcher's device, the server reads them through the proxy. Claude is paused while the
// Worker is at work and the Router idle; the user says something. Past the device's grace (offlineGraceMs, 30 s)
// both read as waiting for the pause in the overview, nobody is asked for anything; lifted, both go on.

const url = (id: string) => `/api/coordinators/${id}`;
const options = { agentSessions: { tickMs: 0 } };
const GRACE_MS = 30_000;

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

/** The overview's two lines W5 looks at: the Router's state and reason, the Worker's state and reason. */
async function overview(server: TestServer, id: string) {
  const body = await detail(server, id);
  const worker = body.workerStates.find(({ name }) => name === 'alpha')!;
  return {
    router: { state: body.router.state, code: body.router.reason?.code ?? null, needsUser: body.router.needsUser },
    worker: { state: worker.state?.state, kind: (worker.state?.reason as { kind?: string } | null)?.kind ?? null },
  };
}

/** The Router opened alpha and answered; alpha took its words and is at work. */
async function workerAtWork() {
  const server = await startTestServer({}, undefined, options);
  const { project, dispatcher } = await coordinatorProject(server);
  const created = await server.api.post<CoordinatorDetailVNext>('/api/coordinators', { projectId: project.id });
  const { id } = created.body.summary;
  expect((await server.api.post(`${url(id)}/messages`, { text: 'Open alpha' })).status).toBe(201);
  const router = (await dispatcher.waitForCommand('session.start')).payload.sessionId;
  await started(dispatcher, router);
  const first = (await dispatcher.waitForCommand('session.send')).payload;
  expect(await call(server, id, router, 'open_worker', { name: 'alpha', message: 'Four steps' })).toMatchObject({
    isError: false,
  });
  const worker = (await dispatcher.waitForCommand('session.start', 1)).payload.sessionId;
  await started(dispatcher, worker);
  const task = (await dispatcher.waitForCommand('session.send', 1)).payload;
  await emit(dispatcher, router, claude.turn({ inputs: [first.inputId!], reply: 'Opened alpha' }));
  await emit(dispatcher, worker, claude.taken(task.inputId!, task.text));
  expect(await overview(server, id)).toMatchObject({
    router: { state: 'idle' },
    worker: { state: 'working' },
  });
  return { server, dispatcher, id, router, worker };
}

function guard(dispatcher: FakeDispatcher, state: 'halted' | 'clear') {
  dispatcher.send({ kind: 'claude.guard', guard: { state, reason: state, changedAt: new Date().toISOString() } });
}

/** As the Dispatcher does on a pause: the guard goes up, then each Claude process is stopped and ends halted. */
async function pause(dispatcher: FakeDispatcher, sessions: string[]) {
  guard(dispatcher, 'halted');
  for (const sessionId of sessions) {
    const { seq } = dispatcher.emit('event.session.ended.halted', { sessionId } as never);
    await dispatcher.waitForAck(sessionId, seq);
  }
}

it('W5: paused with the Worker at work and the user speaking: past the grace both wait for the pause; lifted, both go on', async () => {
  const { server, dispatcher, id, router, worker } = await workerAtWork();
  await pause(dispatcher, [router, worker]);
  expect((await server.api.post(`${url(id)}/messages`, { text: 'While paused' })).status).toBe(201);
  await waitFor(async () => (await overview(server, id)).router.state === 'processing', 'the batch taken');
  const starts = dispatcher.commandsNamed('session.start').length;

  // Within the grace: no wait is told yet (the same as a server restart's few seconds without the device).
  dispatcher.tick(new Date(Date.now() + GRACE_MS / 2));
  expect(await overview(server, id)).toMatchObject({ router: { state: 'processing', code: null } });

  dispatcher.tick(new Date(Date.now() + GRACE_MS + 2_000));
  await waitFor(
    async () => (await overview(server, id)).router.state === 'waiting',
    'the Router waiting for the pause',
  );
  expect(await overview(server, id)).toEqual({
    router: { state: 'waiting', code: 'claude_halted', needsUser: false },
    worker: { state: 'waiting_system', kind: 'claude_halted' },
  });
  expect(dispatcher.commandsNamed('session.start')).toHaveLength(starts);

  guard(dispatcher, 'clear');
  dispatcher.tick();
  // The device's recovery queue starts one session at a time, the next once the one before has started.
  const back = new Set<string>();
  for (const n of [starts, starts + 1]) {
    const sessionId = (await dispatcher.waitForCommand('session.start', n)).payload.sessionId;
    back.add(sessionId);
    await started(dispatcher, sessionId);
  }
  expect(back).toEqual(new Set([router, worker]));
  await waitFor(async () => {
    const now = await overview(server, id);
    return now.router.state === 'processing' && now.router.code === null && now.worker.state === 'working';
  }, 'both at work again, with no wait');
});
