import { fullOverview } from './support/overview.ts';
import { crdRouterSessions } from '@vibench/coordinator';
import { claude, type NativeEvent } from '@vibench/sessions/testing';
import { expect, it } from '@vibench/test-kit';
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
  expect(await session()).toMatchObject({ choice: { effort: null }, observedEffort: null, contextUsage: null });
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
  expect(Date.parse(after!.lastActivityAt!)).toBeGreaterThanOrEqual(Date.parse(first!.lastActivityAt!));

  // Its process goes and comes back for the next message: the same session, which says its effort anew.
  await play(dispatcher, sessionId, [claude.ended('stopped')]);
  await say('Go on');
  expect((await dispatcher.waitForCommand('session.start', 1)).payload).toMatchObject({ sessionId });
  await started(dispatcher, sessionId, { effort: 'high' });
  expect(await session()).toMatchObject({ n: 1, startedAt: first!.startedAt, observedEffort: 'high' });
});
