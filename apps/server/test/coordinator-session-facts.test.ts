import { fullOverview } from './support/overview.ts';
import { startTestServer } from './support/harness.ts';
import { openStream } from './support/stream.ts';
import { crdRouterSessions } from '@vibench/coordinator';
import { claude, type NativeEvent } from '@vibench/sessions/testing';
import { expect, it, onTestFinished } from '@vibench/test-kit';
import { and, eq } from 'drizzle-orm';
import { coordinatorProject, started } from './support/coordinator.ts';
import type { FakeDispatcher } from './support/fake-dispatcher.ts';

// router.session beyond what it was opened with (API 122, kb/plans/2026-12-16-title-menu-config/index.md): the effort
// the Agent runs at, its context, since when it is there, and when anything last happened on it.

async function play(dispatcher: FakeDispatcher, sessionId: string, events: NativeEvent[]) {
  for (const event of events) {
    const fixture = event.name === 'session.ended' ? 'event.session.ended.stopped' : 'event.session.message.assistant';
    const sent = dispatcher.emit(fixture, { sessionId, name: event.name, payload: event.payload } as never);
    await dispatcher.waitForAck(sessionId, sent.seq);
  }
}

/** A turn that answers the input, with the context it used and the model's window. */
function answered(inputId: string, usedTokens: number, contextWindow: number): NativeEvent[] {
  const model = 'claude-sonnet-5-5';
  const usage = { input_tokens: usedTokens, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  const said = { model, content: [{ type: 'text', text: 'On it.' }], usage };
  const call = { type: 'assistant', parent_tool_use_id: null, message: said };
  const turn = claude.turn({ inputs: [inputId], reply: 'Done.' });
  const result = turn.pop()!.payload as { message: Record<string, unknown> };
  const modelUsage = { [model]: { contextWindow } };
  return [
    ...turn,
    { name: 'session.message', payload: { message: call } },
    { name: 'session.message', payload: { message: { ...result.message, modelUsage } } },
  ];
}

it('tells what the Router session runs at, and keeps its start over a new process', async () => {
  const { server, project, dispatcher, host, user } = await coordinatorProject();
  const id = await host.create(project.id, user);
  const path = `/api/coordinators/${id}`;
  const say = async (text: string) => expect((await server.api.post(`${path}/messages`, { text })).status).toBe(201);
  const session = async () => (await fullOverview(server.api, path)).body.router.session;
  expect(await session()).toBeNull();

  await say('Start');
  const { sessionId } = (await dispatcher.waitForCommand('session.start')).payload;
  expect(await session()).toMatchObject({
    choice: { effort: null },
    observedEffort: null,
    contextUsage: null,
    contextSwitch: { defaultTokens: 150_000, overrideTokens: null, tokens: 150_000, measured: false },
  });
  await started(dispatcher, sessionId, { effort: 'medium' });
  const { inputId } = (await dispatcher.waitForCommand('session.send')).payload;
  const registered = () =>
    server.runtime.db
      .select({ at: crdRouterSessions.startedAt })
      .from(crdRouterSessions)
      .where(and(eq(crdRouterSessions.coordinatorId, id), eq(crdRouterSessions.sessionId, sessionId)))
      .get()!.at;
  const first = await session();
  expect(first).toMatchObject({ choice: { effort: null }, observedEffort: 'medium', startedAt: registered() });
  // It was handed the first message.
  expect(Date.parse(first!.lastActivityAt!)).toBeGreaterThanOrEqual(Date.parse(first!.startedAt));

  await play(dispatcher, sessionId, answered(inputId!, 48_731, 1_000_000));
  const after = await session();
  expect(after!.contextUsage).toMatchObject({ usedTokens: 48_731, windowTokens: 1_000_000, percent: 5 });
  expect(after!.contextSwitch.measured).toBe(true);
  const body = { sessionId, expectedOverrideTokens: null, windowTokens: 1_000_000, tokens: 200_000 };
  expect((await server.api.post(path + '/router/switch-threshold', body)).status).toBe(200);
  expect(Date.parse(after!.lastActivityAt!)).toBeGreaterThanOrEqual(Date.parse(first!.lastActivityAt!));

  // Its process goes and comes back for the next message: the same session, which says its effort anew.
  await play(dispatcher, sessionId, [claude.ended('stopped')]);
  await say('Go on');
  expect((await dispatcher.waitForCommand('session.start', 1)).payload).toMatchObject({ sessionId });
  await started(dispatcher, sessionId, { effort: 'high' });
  expect(await session()).toMatchObject({
    n: 1,
    startedAt: first!.startedAt,
    observedEffort: 'high',
    contextSwitch: { tokens: 200_000 },
  });
});

it('keeps an estimated Codex count visible without claiming it was measured', async () => {
  const { server, dispatcher, project, host, user } = await coordinatorProject();
  const id = await host.create(project.id, user, 'subscription', {
    routerModel: { agent: 'codex', model: 'gpt-6.1-sol', effort: 'high' },
  });
  const path = '/api/coordinators/' + id;
  await server.api.post(path + '/messages', { text: 'Start' });
  const { sessionId } = (await dispatcher.waitForCommand('session.start')).payload;
  await started(dispatcher, sessionId);
  await dispatcher.waitForCommand('session.send');
  const sent = dispatcher.emitMessage(sessionId, {
    method: 'thread/tokenUsage/updated',
    params: {
      tokenUsage: { modelContextWindow: 475_000, last: { totalTokens: 160_000, inputTokens: 0, outputTokens: 0 } },
    },
  });
  await dispatcher.waitForAck(sessionId, sent.seq);
  expect((await fullOverview(server.api, path)).body.router.session).toMatchObject({
    contextUsage: { usedTokens: 160_000 },
    contextSwitch: { measured: false },
  });
});

it('saves against the session and window, notifying another reader even without a Thread entry', async () => {
  const pending = new Set<() => void>();
  const server = await startTestServer({ coordinatorLimits: { switchTokens: 90_500 } }, undefined, {
    coordinatorPushSchedule: (callback) => {
      pending.add(callback);
      return () => {
        pending.delete(callback);
      };
    },
  });
  const { project, dispatcher, host, user } = await coordinatorProject(server);
  const id = await host.create(project.id, user);
  const path = '/api/coordinators/' + id;
  const target = path + '/router/switch-threshold';
  await server.api.post(path + '/messages', { text: 'Start' });
  const { sessionId } = (await dispatcher.waitForCommand('session.start')).payload;
  const save = (patch: Record<string, unknown> = {}) =>
    server.api.post(target, {
      sessionId,
      expectedOverrideTokens: null,
      windowTokens: 128_000,
      tokens: 120_000,
      ...patch,
    });
  const conflict = { status: 409, body: { error: { code: 'router_threshold_changed' } } };
  expect(await save({ windowTokens: null })).toMatchObject(conflict);
  await started(dispatcher, sessionId);
  const { inputId } = (await dispatcher.waitForCommand('session.send')).payload;
  await play(dispatcher, sessionId, answered(inputId!, 48_731, 128_000));
  for (const tokens of [0, -1000, 120_001, 128_000, 130_000, 1000.1, '120000', Number.MAX_SAFE_INTEGER + 1]) {
    expect(await save({ tokens })).toMatchObject({ status: 400, body: { error: { code: 'invalid_request' } } });
  }
  for (const patch of [{ extra: 1 }, { expectedOverrideTokens: undefined }, { sessionId: '' }, { windowTokens: -1 }])
    expect((await save(patch)).status).toBe(400);
  expect(await save({ sessionId: sessionId + 'old' })).toMatchObject(conflict);
  expect(await save({ windowTokens: 129_000 })).toMatchObject(conflict);
  for (const flush of pending) flush();
  pending.clear();
  const stream = await openStream(server);
  onTestFinished(() => stream.close());
  const before = (await server.api.get(path)).body;
  const have = Object.entries(before.digests)
    .map(([key, value]) => key + '.' + value)
    .join(',');
  const saved = await save();
  expect(saved.status).toBe(200);
  expect(saved.body).not.toHaveProperty('switched');
  expect(saved.body.router.session.contextSwitch).toEqual({
    tokens: 120_000,
    defaultTokens: 90_500,
    overrideTokens: 120_000,
    measured: true,
  });
  expect(pending.size).toBe(1);
  for (const flush of pending) flush();
  await stream.waitForEvent('coordinator.updated', (event) => event.rev > saved.body.rev);
  const after = (await server.api.get(path + '?have=' + have)).body;
  expect(after.lastSeq).toBe(before.lastSeq);
  expect(after.parts).toEqual({ router: saved.body.router });
  expect(await save()).toMatchObject(conflict);
  dispatcher.files.set(project.path + '/.agents/coordinator.yaml', {
    bytes: new TextEncoder().encode('{}'),
    modifiedAt: new Date().toISOString(),
  });
  expect((await server.api.post(path + '/preference/reload', {})).status).toBe(200);
  const reset = await save({ expectedOverrideTokens: 120_000, windowTokens: null, tokens: null });
  expect(reset.body.router.session.contextSwitch).toEqual({
    tokens: 90_500,
    defaultTokens: 90_500,
    overrideTokens: null,
    measured: true,
  });
  await server.api.post(path + '/router/switch-session');
  expect(await save()).toMatchObject(conflict);
  await server.api.post(path + '/end');
  expect(await save()).toMatchObject({ status: 409, body: { error: { code: 'coordinator_ended' } } });
});
