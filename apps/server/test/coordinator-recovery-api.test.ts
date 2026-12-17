import { fullOverview } from './support/overview.ts';
import { crdBatches, crdCoordinators, crdEntries, crdWorkers, crdWorkerSessions } from '@vibench/coordinator';
import type { CoordinatorDetail } from '@vibench/http';
import { expect, it } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import { coordinatorProject, started } from './support/coordinator.ts';
import { startTestServer } from './support/harness.ts';

const root = '/api/coordinators';
const at = '2026-12-11T02:00:00.000Z';
const denied = (status: number, code: string) => ({ status, body: { error: { code } } });

it('creates with a Router mode, allows renaming and rejects mode changes via PATCH', async () => {
  const { server, project, dispatcher } = await coordinatorProject();
  const { api } = server;
  const projectId = project.id;
  expect(await api.post(root, { projectId, routerMode: 'unknown' })).toMatchObject(denied(400, 'invalid_request'));
  const omitted = await api.post(root, { projectId });
  expect(omitted).toMatchObject({ status: 201, body: { meta: { routerMode: 'isolated' } } });
  const created = await api.post<CoordinatorDetail>(root, { projectId, routerMode: 'in-project' });
  expect(created).toMatchObject({ status: 201, body: { meta: { routerMode: 'in-project' } } });
  const path = `${root}/${created.body.summary.id}`;
  for (const invalid of [{}, { routerMode: 'unknown' }, { routerMode: 'isolated', title: ' \n ' }]) {
    expect(await api.patch(path, invalid)).toMatchObject(denied(400, 'invalid_request'));
  }
  expect(await fullOverview(api, path)).toMatchObject({ body: { meta: { title: null, routerMode: 'in-project' } } });
  const switchPath = `${path}/router/switch-session`;
  expect(await api.post(switchPath)).toMatchObject({
    status: 200,
    body: {
      rev: expect.any(Number),
      summary: { id: created.body.summary.id },
      switched: 'none',
      router: { switchRequested: false },
    },
  });
  expect(await api.post(`${path}/messages`, { text: 'Start' })).toMatchObject({ status: 201 });
  const { sessionId, cwd } = (await dispatcher.waitForCommand('session.start')).payload;
  expect(cwd).toBe(project.path);
  await started(dispatcher, sessionId);
  expect(await api.patch(path, { title: '  New title  ' })).toMatchObject({
    status: 200,
    body: { meta: { title: 'New title', routerMode: 'in-project' } },
  });
  expect(await api.patch(path, { routerMode: 'isolated' })).toMatchObject(denied(400, 'invalid_request'));
  expect(await api.post(switchPath)).toMatchObject({
    status: 200,
    body: { switched: 'next', router: { switchRequested: true, session: { id: sessionId, mode: 'in-project' } } },
  });
  expect(await fullOverview(api, path)).toMatchObject({
    body: {
      meta: { routerMode: 'in-project' },
      router: { switchRequested: true, session: { id: sessionId, mode: 'in-project' } },
    },
  });
});

it('queues an advisor switch and distinguishes missing, archived, wrong-role and ended refusals', async () => {
  const { server, project, host, user } = await coordinatorProject();
  const { api } = server;
  const id = await host.create(project.id, user);
  const path = `${root}/${id}`;
  const switchWorker = (name: string, target = path) => api.post(`${target}/workers/${name}/switch-session`);
  const worker = {
    coordinatorId: id,
    cwd: project.path,
    agent: 'claude',
    canWriteTasks: false,
    createdAt: at,
  } as const;
  const db = server.runtime.db;
  db.insert(crdWorkers)
    .values([
      {
        ...worker,
        name: 'helper',
        role: 'advisor',
        readOnly: true,
        fullContext: true,
        status: 'active',
        failStreak: 1,
      },
      { ...worker, name: 'archived', role: 'advisor', readOnly: true, fullContext: true, status: 'archived' },
      { ...worker, name: 'builder', role: 'execute', status: 'active', failStreak: 3 },
      { ...worker, name: 'stuck', role: 'advisor', readOnly: true, fullContext: true, status: 'active', failStreak: 3 },
      { ...worker, name: 'lost', role: 'advisor', readOnly: true, fullContext: true, status: 'active', failStreak: 2 },
    ])
    .run();
  const registration = { coordinatorId: id, name: 'helper', startedAt: at };
  db.insert(crdWorkerSessions)
    .values([
      { ...registration, n: 1, sessionId: 'as_previous', endedAt: at, endedReason: 'tokens' },
      { ...registration, n: 2, sessionId: 'as_missing' },
      { ...registration, name: 'stuck', n: 1, sessionId: 'as_stuck' },
      { ...registration, name: 'lost', n: 1, sessionId: 'as_lost' },
    ])
    .run();
  expect(await switchWorker('helper')).toMatchObject({ status: 200, body: { rev: expect.any(Number) } });
  const detail = (await fullOverview(api, path)).body;
  expect(detail.workers.find(({ name }) => name === 'helper')).toMatchObject({
    switchRequested: true,
    sessions: [{ endedReason: 'tokens' }, { endedReason: null }],
  });
  expect(detail.workerStates).toEqual(
    expect.arrayContaining([
      // as_missing is gone and its death not counted yet: the next input sees it as the second failure.
      expect.objectContaining({ name: 'helper', failStreak: 2, failing: false, nextInputSwitch: 'dead' }),
      expect.objectContaining({ name: 'builder', failStreak: 3, failing: true, nextInputSwitch: null }),
    ]),
  );
  // At the failure cap the request is taken but predicts no switch: the next input is refused (worker_failing).
  // The fake Server's side: apps/web/test/coordinator-fake-contract.test.ts「Worker 换会话」.
  expect(await switchWorker('stuck')).toMatchObject({ status: 200 });
  const stuck = (await fullOverview(api, path)).body;
  expect(stuck.workers.find(({ name }) => name === 'stuck')).toMatchObject({ switchRequested: true });
  expect(stuck.workerStates.find(({ name }) => name === 'stuck')).toMatchObject({
    failing: true,
    nextInputSwitch: null,
  });
  // Two failures counted and the session gone, its death not counted yet: the next input is the third, refused.
  expect(await switchWorker('lost')).toMatchObject({ status: 200 });
  const lost = (await fullOverview(api, path)).body.workerStates.find(({ name }) => name === 'lost');
  expect(lost).toMatchObject({ failStreak: 3, failing: true, nextInputSwitch: null });
  for (const request of [
    switchWorker('helper', `${root}/missing`),
    api.post(`${root}/missing/router/switch-session`),
    api.patch(`${root}/missing`, { title: 'new' }),
  ]) {
    expect(await request).toMatchObject({
      status: 404,
      body: { error: { code: 'not_found', message: 'Coordinator不存在' } },
    });
  }
  expect(await switchWorker('missing')).toMatchObject({
    status: 404,
    body: { error: { code: 'not_found', message: 'Worker不存在' } },
  });
  for (const [name, why] of [
    ['builder', 'not an advisor'],
    ['archived', 'archived'],
  ] as const) {
    expect(await switchWorker(name)).toMatchObject({
      status: 409,
      body: { error: { code: 'coordinator_switch_refused', message: expect.stringContaining(why) } },
    });
  }
  const ended = `${root}/${await host.create(project.id, user)}`;
  expect(await api.post(`${ended}/end`)).toMatchObject({ status: 200 });
  expect(await switchWorker('helper', ended)).toMatchObject(denied(409, 'coordinator_ended'));
  expect(await api.post(`${ended}/router/switch-session`)).toMatchObject(denied(409, 'coordinator_ended'));
  expect(await api.patch(ended, { title: 'new' })).toMatchObject(denied(409, 'coordinator_ended'));
});

it('uses the same Router attention in detail and list during automatic retry, after giving up and on manual usage limits', async () => {
  const server = await startTestServer({}, undefined, { agentSessions: { tickMs: 0 } });
  const { project, host, user } = await coordinatorProject(server);
  const id = await host.create(project.id, user);
  const db = server.runtime.db;
  db.insert(crdBatches)
    .values({
      coordinatorId: id,
      n: 1,
      state: 'processing',
      createdAt: at,
      text: 'test',
      throughEntry: 1,
      autoRetries: 2,
    })
    .run();
  const failure = { code: 'turn_timeout', entry: 1 } as const;
  const scenarios = [
    { routerState: 'stopped', routerReason: failure, needsUser: false },
    { routerState: 'stopped', routerReason: { ...failure, final: true }, needsUser: true },
    {
      routerState: 'waiting',
      routerReason: { code: 'usage_limit', entry: 1, manual: true, manualReason: 'reset_unknown' },
      needsUser: true,
    },
    {
      routerState: 'waiting',
      routerReason: { code: 'usage_limit', entry: 1, manual: false, until: at },
      needsUser: false,
    },
    { routerState: 'waiting', routerReason: { code: 'claude_halted', entry: 1 }, needsUser: false },
  ] as const;
  for (const { routerState, routerReason, needsUser } of scenarios) {
    db.update(crdCoordinators)
      .set({ routerState, routerReason, routerStateSince: at })
      .where(eq(crdCoordinators.id, id))
      .run();
    const attention = needsUser ? [{ kind: 'router', since: at }] : [];
    const { body } = await fullOverview(server.api, `${root}/${id}`);
    expect(body).toMatchObject({ router: { needsUser, autoRetries: 2, reason: routerReason }, summary: { attention } });
    expect((await server.api.get(root)).body.coordinators).toMatchObject([
      { id, attention, attentionCount: attention.length },
    ]);
  }
});

it('preserves recovery records and built-in call details in both Thread reads', async () => {
  const { server, project, host, user } = await coordinatorProject();
  const id = await host.create(project.id, user);
  const records = [
    {
      kind: 'system.event',
      from: 'system',
      content: { event: 'router_stopped', reason: { code: 'turn_timeout' }, batch: 1, attempt: 2 },
    },
    {
      kind: 'system.event',
      from: 'system',
      content: { event: 'session_switched', who: 'router', reason: 'requested', from: 1, to: 2 },
    },
    {
      kind: 'router.call',
      from: 'router',
      content: { tool: 'Read', builtin: true, args: { file_path: '/work/README.md' }, at, item: 7 },
    },
  ] as const;
  server.runtime.db
    .insert(crdEntries)
    .values(records.map((record, i) => ({ ...record, coordinatorId: id, seq: i + 1, at, links: [] })))
    .run();
  const path = `${root}/${id}/thread`;
  expect((await server.api.get(path)).body.entries).toMatchObject(records);
  for (const [i, record] of records.entries()) {
    expect((await server.api.get(`${path}/${i + 1}`)).body.entry).toMatchObject(record);
  }
});
