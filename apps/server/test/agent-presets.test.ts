import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from '@vibench/test-kit';
import type { AgentPreset } from '@vibench/http';
import { createProject, startTestServer } from './support/harness.ts';
import { users } from '../src/db/schema.ts';

const preset = { agent: 'codex', model: 'gpt-6.1-sol', modelName: 'GPT-6.1-Sol', effort: 'high' };
const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

test('a Claude API preset is distinct from the historical subscription preset', async () => {
  const { api } = await startTestServer();
  const choice = { ...preset, agent: 'claude', model: 'claude-opus-5-5', modelName: 'Opus' };
  const historical = await api.post('/api/agent-presets', choice);
  const saved = await api.post('/api/agent-presets', { ...choice, provider: 'api' });
  expect(saved.status).toBe(200);
  expect(saved.body.presets).toMatchObject([
    { provider: 'api' },
    { id: historical.body.presets[0].id, provider: 'subscription' },
  ]);
});

test('presets persist across clients, deduplicate configurations and remember only confirmed use', async () => {
  const server = await startTestServer();
  expect((await server.api.get('/api/agent-presets')).body).toEqual({ presets: [], lastUsedId: null });
  const saved = await server.api.post('/api/agent-presets', preset);
  expect(saved.status).toBe(200);
  expect(saved.body.presets).toHaveLength(1);
  expect(saved.body.lastUsedId).toBeNull();
  const id = saved.body.presets[0].id;
  expect((await server.api.post('/api/agent-presets', preset)).body.presets).toHaveLength(1);
  expect((await server.api.post(`/api/agent-presets/${id}/use`)).status).toBe(200);
  const other = server.anonymous();
  await other.login();
  expect((await other.get('/api/agent-presets')).body.lastUsedId).toBe(id);
  await server.api.post('/api/agent-presets', { ...preset, effort: 'low' });
  expect((await other.get('/api/agent-presets')).body.presets).toHaveLength(2);
  expect((await other.get('/api/agent-presets')).body.lastUsedId).toBe(id);
});

test('a new server reads saved presets from disk, including models without effort', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'vibench-presets-'));
  directories.push(directory);
  const dbPath = join(directory, 'test.sqlite');
  const first = await startTestServer({ dbPath });
  const input = { ...preset, effort: null };
  const saved = await first.api.post('/api/agent-presets', input);
  const id = saved.body.presets[0].id;
  await first.api.post(`/api/agent-presets/${id}/use`);
  const second = await startTestServer({ dbPath });
  expect((await second.api.get('/api/agent-presets')).body).toEqual({
    presets: [{ id, ...input, provider: null, usedAt: expect.any(String) }],
    lastUsedId: id,
  });
  const updated = await second.api.post('/api/agent-presets', { ...input, modelName: 'Updated display name' });
  expect(updated.body.presets).toHaveLength(1);
  expect(updated.body.presets[0]).toMatchObject({ id, modelName: 'Updated display name' });
  expect(updated.body.lastUsedId).toBe(id);
});

test('presets require login, validate input and are private to each user', async () => {
  const server = await startTestServer();
  expect((await server.anonymous().get('/api/agent-presets')).status).toBe(401);
  for (const input of [
    { ...preset, agent: '' },
    { ...preset, model: '' },
    { ...preset, extra: true },
  ]) {
    expect((await server.api.post('/api/agent-presets', input)).status).toBe(400);
  }
  const saved = await server.api.post('/api/agent-presets', preset);
  const original = server.runtime.db.select().from(users).get()!;
  server.runtime.db
    .insert(users)
    .values({ ...original, id: 'other', username: 'other' })
    .run();
  const other = server.anonymous();
  await other.login('other', 'correct horse battery staple');
  expect((await other.get('/api/agent-presets')).body.presets).toEqual([]);
  expect((await other.post(`/api/agent-presets/${saved.body.presets[0].id}/use`)).status).toBe(404);
  const id = saved.body.presets[0].id;
  expect((await other.delete(`/api/agent-presets/${id}`)).status).toBe(404);
  await server.api.delete(`/api/agent-presets/${id}`);
  expect((await other.post(`/api/agent-presets/${id}/restore`)).status).toBe(404);
  expect((await server.api.post(`/api/agent-presets/${id}/restore`)).status).toBe(200);
});
test('recent use sorts before unused presets; new issues record the fourth selection', async () => {
  const server = await startTestServer();
  await server.connectDispatcher();
  server.clock.freeze();
  const project = await createProject(server);
  const saved: AgentPreset[] = [];
  for (const effort of ['low', 'medium', 'high', 'xhigh', 'max', null]) {
    const input = { agent: 'claude', model: 'claude-opus-5-5', modelName: 'Opus', effort };
    const response = await server.api.post('/api/agent-presets', input);
    saved.push(response.body.presets.find((p: AgentPreset) => p.effort === effort));
  }
  expect((await server.api.get('/api/agent-presets')).body.lastUsedId).toBeNull();
  for (const p of saved.slice(0, 3)) {
    server.clock.advance(1000);
    await server.api.post(`/api/agent-presets/${p.id}/use`);
  }
  server.clock.advance(1000);
  const created = await server.api.post(`/api/projects/${project.id}/issues`, {
    title: '第四个',
    description: '',
    workspace: 'main',
    agent: saved[3]!.agent,
    model: saved[3]!.model,
    effort: saved[3]!.effort,
  });
  expect(created.status).toBe(201);
  const state = (await server.api.get('/api/agent-presets')).body;
  expect(state.presets.map((p: AgentPreset) => p.id)).toEqual([3, 2, 1, 0, 5, 4].map((i) => saved[i]!.id));
  expect(state.lastUsedId).toBe(saved[3]!.id);
  expect(state.presets[0].usedAt).toBe(server.clock.now().toISOString());
  expect(state.presets.every((p: object) => !('deletedAt' in p))).toBe(true);
  await server.api.delete(`/api/agent-presets/${saved[3]!.id}`);
  expect((await server.api.get('/api/agent-presets')).body.lastUsedId).toBe(saved[2]!.id);
  server.clock.advance(1000);
  expect((await server.api.post(`/api/agent-presets/${saved[3]!.id}/restore`)).body).toEqual(state);
  await server.api.delete(`/api/agent-presets/${saved[0]!.id}`);
  const revived = (
    await server.api.post('/api/agent-presets', {
      agent: saved[0]!.agent,
      model: saved[0]!.model,
      effort: saved[0]!.effort,
      modelName: 'Opus',
    })
  ).body;
  expect(revived.presets.map((p: AgentPreset) => p.id)).toEqual([3, 2, 1, 0, 5, 4].map((i) => saved[i]!.id));
  expect(revived.presets[3].usedAt).toBeNull();
});

test('remove and restore preserve use and position across clients; saving a tombstone revives it as unused', async () => {
  const server = await startTestServer();
  server.clock.freeze();
  const saved = (await server.api.post('/api/agent-presets', preset)).body.presets[0];
  await server.api.post(`/api/agent-presets/${saved.id}/use`);
  const before = (await server.api.get('/api/agent-presets')).body;
  const other = server.anonymous();
  await other.login();
  expect((await server.api.post(`/api/agent-presets/${saved.id}/restore`)).status).toBe(404);
  expect((await server.api.delete(`/api/agent-presets/${saved.id}`)).body).toEqual({ presets: [], lastUsedId: null });
  expect((await other.get('/api/agent-presets')).body).toEqual({ presets: [], lastUsedId: null });
  for (const response of [
    await server.api.delete(`/api/agent-presets/${saved.id}`),
    await server.api.post(`/api/agent-presets/${saved.id}/use`),
    await server.api.post('/api/agent-presets/missing/restore'),
    await server.api.delete('/api/agent-presets/missing'),
  ]) {
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('not_found');
  }
  expect((await server.api.post(`/api/agent-presets/${saved.id}/restore`)).body).toEqual(before);
  expect((await other.get('/api/agent-presets')).body).toEqual(before);
  await server.api.delete(`/api/agent-presets/${saved.id}`);
  const revived = (await server.api.post('/api/agent-presets', { ...preset, modelName: 'Renamed' })).body;
  expect(revived).toEqual({ presets: [{ ...saved, modelName: 'Renamed', usedAt: null }], lastUsedId: null });
});

test('equal use timestamps have deterministic reverse insertion order; missing fields default to null', async () => {
  const server = await startTestServer();
  server.clock.freeze();
  const first = (await server.api.post('/api/agent-presets', preset)).body.presets[0];
  const second = (await server.api.post('/api/agent-presets', { ...preset, effort: 'low' })).body.presets.find(
    (p: AgentPreset) => p.effort === 'low',
  );
  await server.api.post(`/api/agent-presets/${first.id}/use`);
  await server.api.post(`/api/agent-presets/${second.id}/use`);
  expect((await server.api.get('/api/agent-presets')).body.presets.map((p: AgentPreset) => p.id)).toEqual([
    second.id,
    first.id,
  ]);
  const userId = server.runtime.db.select().from(users).get()!.id;
  server.runtime.db.$client
    .prepare('UPDATE agent_presets SET presets = ? WHERE userId = ?')
    .run(JSON.stringify([{ id: first.id, ...preset }]), userId);
  expect((await server.api.get('/api/agent-presets')).body).toEqual({
    presets: [{ id: first.id, ...preset, provider: null, usedAt: null }],
    lastUsedId: null,
  });
});
