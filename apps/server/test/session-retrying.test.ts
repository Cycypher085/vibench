import { eq } from 'drizzle-orm';
import { asReplicaSessions, asReplicaSync } from '@vibench/sessions';
import { expect, it, onTestFinished } from '@vibench/test-kit';
import { coordinatorProject, started } from './support/coordinator.ts';
import { startSession, startTestServer } from './support/harness.ts';
import { openStream } from './support/stream.ts';
import { sleep } from './support/wait.ts';

// Session.retrying (API 176) of an Issue's session: what the device's row says, pushed when it changes and only then.
// The reading of Codex's notifications is packages/sessions/test/codex-retrying.test.ts.

it('an Issue session says that Codex tries again, pushed once however often it tries, and nothing once read-only', async () => {
  const server = await startTestServer();
  const { dispatcher, sessionId } = await startSession(server, { agent: 'codex', model: 'gpt-6.1-sol' });
  const session = async () => (await server.api.get(`/api/sessions/${sessionId}`)).body.session;
  const threadId = (await session()).agentSessionId;
  const say = async (method: string, params: Record<string, unknown>) => {
    const sent = dispatcher.emitMessage(sessionId, { method, params: { threadId, ...params } });
    await dispatcher.waitForAck(sessionId, sent.seq);
  };
  const retry = (message: string) =>
    say('error', {
      error: { message, codexErrorInfo: { responseStreamDisconnected: { httpStatusCode: null } } },
      willRetry: true,
    });
  await say('turn/started', { turn: { id: 't1' } });
  expect(await session()).toMatchObject({ busy: true, retrying: null });

  const stream = await openStream(server);
  onTestFinished(() => stream.close());
  const pushed = () =>
    stream.events.filter((event) => event.type === 'session.updated').map(({ session: { retrying } }) => retrying);
  await retry('Reconnecting... 2/5');
  await stream.waitForEvent('session.updated', (event) => event.session.retrying !== null);
  const said = (await session()).retrying;
  expect(said).toEqual({ cause: 'unreachable', since: expect.any(String) });
  await retry('Reconnecting... waiting for network');
  await retry('Reconnecting... waiting for network');
  expect(await session()).toMatchObject({ busy: true, retrying: said });
  await say('item/started', { item: { id: 'i1', type: 'reasoning' } });
  await stream.waitForEvent('session.updated', (event) => event.session.retrying === null);
  await sleep(50);
  expect(pushed()).toEqual([said, null]);

  // The device lost the session while it tried: read-only, it is not at work.
  await retry('Reconnecting... waiting for network');
  const { db } = server.runtime;
  db.update(asReplicaSync).set({ dead: true }).where(eq(asReplicaSync.sessionId, sessionId)).run();
  expect(db.select().from(asReplicaSessions).where(eq(asReplicaSessions.id, sessionId)).get()?.retrying).not.toBeNull();
  expect(await session()).toMatchObject({ readOnly: 'dead', busy: false, retrying: null });
});

it('a Coordinator is told of a change with no item in it: that its session tries again, and that it goes on', async () => {
  const pending = new Set<() => void>();
  const { server, dispatcher, project, host, user } = await coordinatorProject(
    await startTestServer({}, undefined, {
      coordinatorPushSchedule: (flush) => {
        pending.add(flush);
        return () => void pending.delete(flush);
      },
    }),
  );
  const routerModel = { agent: 'codex' as const, model: 'gpt-6.1-sol', effort: 'high' };
  const id = await host.create(project.id, user, 'subscription', { routerModel });
  await server.api.post(`/api/coordinators/${id}/messages`, { text: 'Start' });
  const { sessionId } = (await dispatcher.waitForCommand('session.start')).payload;
  await started(dispatcher, sessionId);
  await dispatcher.waitForCommand('session.send');
  const items: number[] = [];
  onTestFinished(server.runtime.agentSessions.sessions.onChange(({ created, updated }) => items.push(...created, ...updated)));
  /** How many updates the message makes. */
  const told = async (method: string, params: Record<string, unknown>) => {
    for (const flush of pending) flush();
    pending.clear();
    items.length = 0;
    const sent = dispatcher.emitMessage(sessionId, { method, params });
    await dispatcher.waitForAck(sessionId, sent.seq);
    expect(items).toEqual([]);
    return pending.size;
  };
  await told('turn/started', { turn: { id: 't' } });
  const codexErrorInfo = { responseStreamDisconnected: { httpStatusCode: null } };
  expect(await told('error', { error: { message: 'x', codexErrorInfo }, willRetry: true })).toBe(1);
  expect(await told('item/commandExecution/terminalInteraction', { itemId: 'i', processId: '1', stdin: '' })).toBe(1);
});
