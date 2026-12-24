import type { CoordinatorDetailVNext } from '@vibench/http';
import type { Hello } from '@vibench/protocol';
import { claude } from '@vibench/sessions/testing';
import { eq } from 'drizzle-orm';
import { expect, it } from '@vibench/test-kit';
import { devices } from '../src/db/schema.ts';
import { coordinatorProject, deviceId, hello, reportedHome, started } from './support/coordinator.ts';
import type { FakeDispatcher } from './support/fake-dispatcher.ts';
import { startTestServer, type TestServer } from './support/harness.ts';
import { waitFor } from './support/wait.ts';

// The start of the device its hello says, down to what its Routers are sent (T33). The rules are the coordinator
// package's (device-restart.test.ts there); here are the hello, the column, and an input that waited on the Server.

const BEFORE = { id: 'boot-1', at: '2026-11-17T08:19:00.000Z' };
const AFTER = { id: 'boot-2', at: '2026-12-22T06:04:03.186Z' };
const FACT = 'The device restarted at 2026-12-22T06:04:03.186Z.';

type Boot = Hello['dispatcher']['boot'];

/** The device comes back, on this start; what ran there is gone. */
function comes(server: TestServer, boot: Boot): Promise<FakeDispatcher> {
  return server.connectDispatcher({
    hello: { dispatcher: { ...hello.dispatcher, vibenchHome: reportedHome, ...(boot && { boot }) } },
    prepare: (d) => d.replyWith('repo.status', 'result.repo.status'),
    restarted: true,
  });
}

async function goes(server: TestServer, dispatcher: FakeDispatcher): Promise<void> {
  dispatcher.terminate();
  await waitFor(() => server.runtime.gateway.isOnline(deviceId) === false, 'the device is offline');
}

const say = async (server: TestServer, id: string, text: string) =>
  expect((await server.api.post(`/api/coordinators/${id}/messages`, { text })).status).toBe(201);

/** The Router's next input with these words, its session started for it if it was not running; then its answer. */
async function answers(d: FakeDispatcher, words: string): Promise<string> {
  const begun = new Set<string>();
  const input = await waitFor(async () => {
    for (const { payload } of d.commandsNamed('session.start'))
      if (!begun.has(payload.sessionId)) {
        begun.add(payload.sessionId);
        if (!d.commandsNamed('session.send').some((sent) => sent.payload.sessionId === payload.sessionId))
          await started(d, payload.sessionId);
      }
    return d.commandsNamed('session.send').find(({ payload }) => payload.text.includes(words))?.payload;
  }, `an input with ${words}`);
  let last = 0;
  for (const event of claude.turn({ inputs: [input.inputId!], reply: 'done' })) {
    const fixture = event.name === 'session.message' ? 'event.session.message.assistant' : `event.${event.name}`;
    last = d.emit(fixture, { sessionId: input.sessionId, name: event.name, payload: event.payload } as never).seq;
  }
  await d.waitForAck(input.sessionId, last);
  return input.text;
}

it('tells each Router of the device once that it restarted, whether its batch waited for the device or not', async () => {
  const server = await startTestServer({}, undefined, { agentSessions: { tickMs: 0 } });
  // A dispatcher from before the field: nothing is known.
  const { dispatcher: old, project } = await coordinatorProject(server);
  const create = async () =>
    (await server.api.post<CoordinatorDetailVNext>('/api/coordinators', { projectId: project.id })).body.summary.id;
  const [a, b] = [await create(), await create()];
  const boot = () => server.runtime.db.select().from(devices).where(eq(devices.id, deviceId)).get()!.boot;
  const said = async (d: FakeDispatcher, id: string, words: string) => {
    await say(server, id, words);
    return (await answers(d, words)).split(FACT).length - 1;
  };
  expect(await said(old, a, 'a one')).toBe(0);
  expect(await said(old, b, 'b one')).toBe(0);
  expect(boot()).toBeNull();

  // The new one says it for the first time: whether the device restarted meanwhile is not known.
  await goes(server, old);
  let d = await comes(server, BEFORE);
  expect(boot()).toEqual(BEFORE);
  expect(await said(d, a, 'a two')).toBe(0);
  expect(await said(d, b, 'b two')).toBe(0);

  // Only the dispatcher restarts.
  await goes(server, d);
  d = await comes(server, BEFORE);
  expect(await said(d, a, 'a three')).toBe(0);

  // The device restarts. One batch was written while it was away and waited here.
  await goes(server, d);
  await say(server, a, 'a while away');
  d = await comes(server, AFTER);
  expect(boot()).toEqual(AFTER);
  expect((await answers(d, 'a while away')).split(FACT)).toHaveLength(2);
  expect(await said(d, b, 'b four')).toBe(1);
  expect(await said(d, a, 'a five')).toBe(0);
  expect(await said(d, b, 'b five')).toBe(0);
});
