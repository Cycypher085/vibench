import type { AgentInspection } from '@vibench/protocol';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from '@vibench/test-kit';
import { claudeModels, coordinatorProject, deviceId, hello, inspect, reportedHome } from './support/coordinator.ts';
import type { FakeDispatcher } from './support/fake-dispatcher.ts';
import { createProject, removeAfter, startFileTestServer, startTestServer, type TestServer } from './support/harness.ts';
import { waitFor } from './support/wait.ts';

// The device's models change, for whatever reason they were asked: every open Coordinator of the device follows
// (kb/plans/2026-12-22-model-refresh, phase 1). What follows and how is in packages/coordinator.

const model = (id: string, efforts = ['low', 'high', 'xhigh', 'max']) => ({
  id,
  displayName: id,
  isDefault: false,
  efforts,
});
const newer: AgentInspection['models'] = [model('claude-opus-5-6'), model('claude-sonnet-5-6'), ...claudeModels];
const ALIASES = 'router: {models: [sonnet]}\nworker: {models: [opus]}\nroles: []';
const WHOLE = 'router: {models: [claude-sonnet-5-5]}\nworker: {models: [sol]}\nroles: []';

function write(dispatcher: FakeDispatcher, project: { path: string }, yaml: string) {
  dispatcher.files.set(project.path + '/.agents/coordinator.yaml', {
    bytes: new TextEncoder().encode(yaml),
    modifiedAt: new Date().toISOString(),
  });
}

async function open(server: TestServer, project: { id: string }, provider?: 'api') {
  const response = await server.api.post('/api/coordinators', { projectId: project.id, ...(provider && { provider }) });
  expect(response.status).toBe(201);
  return response.body.summary.id as string;
}

const refresh = (server: TestServer, agent = 'claude') =>
  server.api.get(`/api/devices/${deviceId}/agents?refresh=1&agent=${agent}`);

function modelsOf(server: TestServer, id: string) {
  const { router, default: worker } = server.runtime.coordinator.coordinators.get(id)!.defaults;
  return [router.model, worker.model];
}
const recordsOf = (server: TestServer, id: string) =>
  server.runtime.coordinator.coordinators
    .thread(id)
    .filter((entry) => entry.content.event === 'models_changed')
    .map((entry) => entry.content);

const OLD = ['claude-sonnet-5-5', 'claude-opus-5-5'];
const NEW = ['claude-sonnet-5-6', 'claude-opus-5-6'];

async function setup(server?: TestServer) {
  const world = await coordinatorProject(server);
  write(world.dispatcher, world.project, ALIASES);
  const id = await open(world.server, world.project);
  expect(modelsOf(world.server, id)).toEqual(OLD);
  return { ...world, id };
}

it('a refresh with new models: the open Coordinators that use an alias follow once, the others stay', async () => {
  const { server, dispatcher, id } = await setup();
  const other = await createProject(server, '/Users/me/Code/other');
  write(dispatcher, other, WHOLE);
  const whole = await open(server, other);
  const changed: unknown[] = [];
  server.runtime.bus.subscribe((event) => event.type === 'deck.changed' && changed.push(event.coordinatorId));
  inspect(dispatcher, { models: newer });
  expect((await refresh(server)).body.agents[0]).toMatchObject({ stale: false, inspection: { models: newer } });
  expect(modelsOf(server, id)).toEqual(NEW);
  expect(recordsOf(server, id)).toMatchObject([
    {
      moved: [
        { alias: 'sonnet', from: 'claude-sonnet-5-5', to: 'claude-sonnet-5-6' },
        { alias: 'opus', from: 'claude-opus-5-5', to: 'claude-opus-5-6' },
      ],
      skipped: [],
    },
  ]);
  expect(modelsOf(server, whole)).toEqual(['claude-sonnet-5-5', 'gpt-6.1-sol']);
  expect(changed).toEqual([id]);
  // The same models again are not even announced.
  const follow = vi.spyOn(server.runtime.coordinator, 'followCatalog');
  await refresh(server);
  await refresh(server, 'codex');
  expect(follow).not.toHaveBeenCalled();
  follow.mockRestore();
  expect(recordsOf(server, id)).toHaveLength(1);
  expect(recordsOf(server, whole)).toEqual([]);
  const { body } = await server.api.get(`/api/coordinators/${id}/thread`);
  expect(body.entries.at(-1)).toMatchObject({ kind: 'system.event', content: { event: 'models_changed' } });
});

it('another Coordinator being created is reason enough', async () => {
  const { server, dispatcher, project, id } = await setup();
  await refresh(server);
  server.clock.advance(61_000);
  await dispatcher.heartbeat();
  const release = dispatcher.hold('agent.inspect');
  // It is made with what was known, and follows with the others.
  const second = await open(server, project);
  expect(modelsOf(server, second)).toEqual(OLD);
  inspect(dispatcher, { models: newer });
  release();
  await waitFor(() => modelsOf(server, second)[0] === NEW[0], 'the new models');
  await refresh(server);
  for (const each of [id, second]) {
    expect(modelsOf(server, each)).toEqual(NEW);
    expect(recordsOf(server, each)).toHaveLength(1);
  }
});

it('a check that fails or finds nobody logged in changes nothing; the login afterwards does', async () => {
  const { server, dispatcher, id } = await setup();
  dispatcher.on('agent.inspect', ({ name }) => ({
    kind: 'result',
    name,
    ok: false,
    error: { code: 'agent_timeout', message: 'no answer' },
  }));
  expect((await refresh(server)).body.agents[0]).toMatchObject({
    stale: true,
    error: { code: 'agent_timeout' },
    inspection: { models: claudeModels },
  });
  // claude lists its models even when it is not logged in: the same list counts as new once it is.
  inspect(dispatcher, { models: newer, authenticated: false });
  await refresh(server);
  expect(modelsOf(server, id)).toEqual(OLD);
  expect(recordsOf(server, id)).toEqual([]);
  inspect(dispatcher, { models: newer });
  await refresh(server);
  expect(modelsOf(server, id)).toEqual(NEW);
  expect(recordsOf(server, id)).toHaveLength(1);
});

it('the first answer after a restart of the Server counts as new', async () => {
  const dir = removeAfter(mkdtempSync(join(tmpdir(), 'vibench-follow-models-')));
  const options = { agentSessions: { tickMs: 0 } };
  const { server, id } = await setup(await startFileTestServer(join(dir, 'first.sqlite'), {}, undefined, options));
  const path = join(dir, 'second.sqlite');
  server.runtime.db.$client.prepare('VACUUM INTO ?').run(path);
  await server.close();
  const next = await startFileTestServer(path, {}, undefined, options);
  await next.connectDispatcher({
    hello: { dispatcher: { ...hello.dispatcher, vibenchHome: reportedHome } },
    prepare: (connected) => {
      connected.ignore('device.check');
      inspect(connected, { models: newer });
    },
  });
  expect(modelsOf(next, id)).toEqual(OLD);
  // Only Claude has answered: what the others had is not called into question.
  await refresh(next);
  expect(modelsOf(next, id)).toEqual(NEW);
  await refresh(next, 'codex');
  await refresh(next, 'agy');
  expect(recordsOf(next, id)).toHaveLength(1);
});

it('an ended Coordinator stays as it was and follows when it is reopened', async () => {
  const { server, dispatcher, id } = await setup();
  await server.api.post(`/api/coordinators/${id}/end`, {});
  inspect(dispatcher, { models: newer });
  await refresh(server);
  expect(modelsOf(server, id)).toEqual(OLD);
  const reopened = await server.api.post(`/api/coordinators/${id}/reopen`, {});
  expect(reopened).toMatchObject({ status: 200, body: { meta: { defaults: { default: { model: NEW[1] } } } } });
  expect(recordsOf(server, id)).toHaveLength(1);
});

it('one that cannot follow is logged: the check answers as usual and the others follow', async () => {
  const { server, dispatcher, project, id } = await setup();
  const second = await open(server, project);
  const { coordinators } = server.runtime.coordinator;
  const follow = coordinators.followCatalog;
  const spy = vi.spyOn(coordinators, 'followCatalog').mockImplementation((target, catalog) => {
    if (target === id) throw new Error('broken row');
    return follow(target, catalog);
  });
  inspect(dispatcher, { models: newer });
  const checked = await refresh(server);
  spy.mockRestore();
  expect(checked.status).toBe(200);
  expect(checked.body.agents[0]).toMatchObject({ stale: false, inspection: { models: newer } });
  expect(checked.body.agents[0].error).toBeUndefined();
  expect(modelsOf(server, id)).toEqual(OLD);
  expect(modelsOf(server, second)).toEqual(NEW);
});

it('a Coordinator on the API key follows the models of the key, not those of the subscription', async () => {
  const world = await coordinatorProject(await startTestServer({ claudeApiLoopback: true }));
  const { server, dispatcher, project } = world;
  await server.api.put('/api/claude-api-credentials', { apiKey: 'synthetic-follow-test-key' });
  write(dispatcher, project, ALIASES);
  const answer = (subscription: AgentInspection['models'], key: AgentInspection['models']) =>
    dispatcher.on('agent.inspect', ({ name, payload: { agent, claudeAuth } }) => ({
      kind: 'result',
      name,
      ok: true,
      payload: {
        agent,
        installed: true,
        authenticated: true,
        models: agent === 'claude' ? (claudeAuth?.mode === 'api_key' ? key : subscription) : [],
      },
    }));
  answer(claudeModels, claudeModels);
  const id = await open(server, project, 'api');
  expect(modelsOf(server, id)).toEqual(OLD);
  answer(newer, claudeModels);
  await refresh(server);
  expect(modelsOf(server, id)).toEqual(OLD);
  answer(newer, newer);
  await refresh(server);
  expect(modelsOf(server, id)).toEqual(NEW);
  expect(server.runtime.coordinator.coordinators.get(id)!.defaults.router.provider).toBe('api');
  expect(recordsOf(server, id)).toHaveLength(1);
});
