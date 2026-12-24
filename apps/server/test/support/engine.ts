/**
 * How the behaviour tests drive the Issues' sessions on the device (第 6 期 6BC): the device takes a session's first
 * input and says started, settles a quiet session, runs its checks in its tick. Behaviour tests trigger them only
 * through here. The old way (the legacy engine) was deleted with the switch (B9); runEngine stays so that the
 * allowed differences (differences.ts) keep the old values as their record.
 */
import { asCommands, asReplicaItems } from '@vibench/sessions';
import { and, eq, inArray } from 'drizzle-orm';
import type { FakeDispatcher } from './fake-dispatcher.ts';
import type { TestServer } from './harness.ts';
import { waitFor } from './wait.ts';

/** The service of the Issues' sessions, for a case that calls it past HTTP. */
export const issueService = (s: TestServer) => s.runtime.issueSessions;

/** The engines a difference names (differences.ts): legacy, the old module's record; device, the one there is. */
export type IssueEngine = 'legacy' | 'device';

/** The engine every server runs on: only the device's since the switch (B9). */
export function runEngine(): IssueEngine {
  return 'device';
}

export const commandsOf = (s: TestServer, sessionId: string) =>
  s.runtime.db.select().from(asCommands).where(eq(asCommands.sessionId, sessionId)).orderBy(asCommands.id).all();

/**
 * On the device engine: the device is told to start the last session asked after `after` earlier starts, takes its
 * first input, then says started. The HTTP start waits for this (I17), so it runs beside the request.
 */
export async function startsOnDevice(
  s: TestServer,
  dispatcher: FakeDispatcher,
  after = 0,
  payload?: Record<string, unknown>,
): Promise<string> {
  const sessionId = await waitFor(
    () => dispatcher.commandsNamed('session.start').slice(after).at(-1)?.payload.sessionId,
    'session.start',
  );
  await waitFor(() => commandsOf(s, sessionId).every((c) => c.state === 'done' || c.state === 'failed'), 'the first input on the device');
  dispatcher.emit('event.session.started', payload ? ({ sessionId, payload } as never) : { sessionId });
  // The first words reach claude before anything it says next, as they do on a real device.
  await waitFor(() => !wordsOnTheirWay(s, sessionId), 'the first words given');
  return sessionId;
}

const wordsOnTheirWay = (s: TestServer, sessionId: string) =>
  s.runtime.db
    .select({ id: asReplicaItems.id })
    .from(asReplicaItems)
    .where(and(eq(asReplicaItems.sessionId, sessionId), eq(asReplicaItems.kind, 'user_message'), inArray(asReplicaItems.delivery, ['queued', 'sending'])))
    .get() !== undefined;

/**
 * A request that opens a session (a new session, a retry, executing a plan): on the device engine its answer waits
 * for the device, so the device takes the first input and says started beside it, as startsOnDevice. When the request
 * is answered first without the device being told to start anything (refused), it is just answered. The old way
 * answers without waiting; the started event is the case's own business there, as it was.
 */
export async function startedBy<T>(
  s: TestServer,
  request: Promise<T>,
  dispatcher: FakeDispatcher = s.dispatchers.at(-1)!,
  /** What the device's started says, when not the fixture's (a session with no transcript yet, say). */
  payload?: Record<string, unknown>,
): Promise<T> {
  const before = dispatcher.commandsNamed('session.start').length;
  let answered = false;
  void request.finally(() => {
    answered = true;
  });
  await waitFor(() => answered || dispatcher.commandsNamed('session.start').length > before, 'a session.start or the answer');
  if (dispatcher.commandsNamed('session.start').length > before) await startsOnDevice(s, dispatcher, before, payload);
  return request;
}

/**
 * A session the server opened on its own (an admission, a follow-up) starts on the device: it takes its first input
 * and says started. The old way needs nothing: its start carried the first words.
 */
export async function startsWhenOnDevice(s: TestServer, dispatcher: FakeDispatcher, sessionId: string): Promise<void> {
  await waitFor(() => commandsOf(s, sessionId).every((c) => c.state === 'done' || c.state === 'failed'), 'the first input on the device');
  const event = dispatcher.emit('event.session.started', { sessionId });
  await dispatcher.waitForAck(sessionId, event.seq);
}

/**
 * An event of a deleted session's process, late: the old way acknowledges and drops it; on the device engine the
 * device hands it in with what it still has of the session, the server keeps none of it and the device lets it go.
 */
export async function lateEventDropped(dispatcher: FakeDispatcher, event: { sessionId: string; seq: number }): Promise<void> {
  const machine = dispatcher.machine;
  if (machine) await waitFor(() => machine.detached(event.sessionId) || undefined, 'the device let the deleted session go');
  else await dispatcher.waitForAck(event.sessionId, event.seq);
}

/**
 * The last session.start as the old way's reads: its payload with the first words in it (prompt, images). On the device
 * engine those go as the sessions.send of the session (the last one: a retry sends them again, fresh).
 */
export function startPayloadOf(dispatcher: FakeDispatcher): Record<string, any> {
  const start = dispatcher.commandsNamed('session.start').at(-1)!;
  const { prompt: _prompt, images: _images, ...rest } = start.payload as Record<string, unknown>;
  const send = dispatcher.commandsNamed('sessions.send').findLast((c) => c.payload.sessionId === start.payload.sessionId);
  if (!send) return rest;
  return { ...rest, prompt: send.payload.text, ...(send.payload.images ? { images: send.payload.images } : {}) };
}

/** Nothing to do since the switch: startedBy has said started (the old way needed the case's started event). */
export async function startedThere(_dispatcher: FakeDispatcher, _sessionId: string): Promise<void> {}

/** Nothing to do since the switch: startedBy has said started. */
export function saysStarted(_dispatcher: FakeDispatcher, _sessionId: string): void {}

/**
 * A turn's end is taken as the session settling: the old way runs its idle check on its own (idleCheckMs), the device
 * writes settled in its tick once the session stayed quiet for settleMs, so the clock moves past that there.
 */
export function settles(s: TestServer, dispatcher: FakeDispatcher): void {
  s.clock.advance(11_000);
  dispatcher.tick();
}

/** settles, for a helper that has only the dispatcher: its machine moves the server's clock. */
export function settlesThere(dispatcher: FakeDispatcher): void {
  const machine = dispatcher.machine;
  if (!machine) return;
  machine.advance(11_000);
  dispatcher.tick();
}

/**
 * What the session's Agent was given to read, in order, whatever the engine: the old way puts the first words in
 * session.start (prompt, images), the device engine sends them as session.send.
 */
export function given(dispatcher: FakeDispatcher, sessionId: string): { text: string; images: unknown }[] {
  return dispatcher.commands.flatMap((command) => {
    if (command.name === 'session.start' && command.payload.sessionId === sessionId)
      return command.payload.prompt === undefined ? [] : [{ text: command.payload.prompt, images: command.payload.images }];
    if (command.name === 'session.send' && command.payload.sessionId === sessionId)
      return [{ text: command.payload.text, images: command.payload.images }];
    return [];
  });
}

export const givenTexts = (dispatcher: FakeDispatcher, sessionId: string): string[] =>
  given(dispatcher, sessionId).map((words) => words.text);

/** The last words given to the session last told to start, whatever the engine. */
export function lastGiven(dispatcher: FakeDispatcher): { text: string; images: unknown } | undefined {
  const sessionId = dispatcher.commandsNamed('session.start').at(-1)?.payload.sessionId;
  return sessionId === undefined ? undefined : given(dispatcher, sessionId).at(-1);
}

/** The first words of the session, once they are there. */
export const firstGiven = (dispatcher: FakeDispatcher, sessionId: string) =>
  waitFor(() => given(dispatcher, sessionId)[0], `the first words of ${sessionId}`);

/** 空闲释放：把等你超过时限的会话停掉。时间用 `s.clock.advance` 推。设备上是它自己每秒的检查。 */
export async function checkIdle(_s: TestServer, dispatcher: FakeDispatcher): Promise<void> {
  dispatcher.tick();
}

/**
 * On the device engine: what the session has written on the device so far (a release mark, say) is at the server, so
 * that what the server is asked next comes after it, as it did behind the old module's lock. The old way has nothing to wait for.
 */
export async function replicated(dispatcher: FakeDispatcher, sessionId: string): Promise<void> {
  const machine = dispatcher.machine;
  if (machine)
    await waitFor(() => machine.serverHas(sessionId, machine.lastSeq(sessionId)), 'the session at the server');
}

/**
 * All the server has asked of the session so far is done on the device, and what that changed is back at the server.
 * An answer over HTTP does not wait for this: the end of an Issue, say, still tells the device (sessions.configure).
 */
export async function caughtUp(s: TestServer, dispatcher: FakeDispatcher, sessionId: string): Promise<void> {
  await waitFor(() => commandsOf(s, sessionId).every((c) => c.state === 'done' || c.state === 'failed'), 'the commands done on the device');
  await replicated(dispatcher, sessionId);
}

/** 额度到点后的自动继续。设备上是它自己每秒的检查。 */
export async function checkUsageLimits(_s: TestServer, dispatcher: FakeDispatcher): Promise<void> {
  // A Dispatcher that is closed is not running: its device does not tick (the old way's check skipped it too).
  if (!dispatcher.closed) dispatcher.tick();
}
