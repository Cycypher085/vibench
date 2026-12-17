import { asReplicaSync } from '@vibench/sessions';
import { eq } from 'drizzle-orm';
import { expect } from '@vibench/test-kit';
import { sessions } from '../../src/db/schema.ts';
import { factsOf } from '../../src/domain/issue-sessions/facts.ts';
import type { Timers } from '../../src/domain/issue-sessions/wait.ts';
import { requireSession } from '../../src/domain/queries.ts';
import type { FakeDispatcher } from './fake-dispatcher.ts';
import { type TestServer, createIssue, createProject, startTestServer, waitFor } from './harness.ts';
import { commandsOf as commandsOfServer, startsOnDevice as startsOnTheDevice } from './engine.ts';
import { stopsSessions } from './queue.ts';

// A server on the device engine for the HTTP cases of an Issue's sessions (第 6 期 B5, B6): its time limits held
// until a test lets them run out (Limits), a device that stops sessions as the real one does, a project.

export const CWD = '/Users/me/Code/demo';

/** The service's time limits (I17, the stop's 120 s), held until expire(); its polls run as they are. */
export class Limits implements Timers {
  private readonly held = new Set<{ fn: () => void }>();

  setTimeout(fn: () => void, ms: number): unknown {
    if (ms < 500) return setTimeout(fn, ms);
    const handle = { fn };
    this.held.add(handle);
    return handle;
  }

  clearTimeout(handle: unknown): void {
    if (this.held.has(handle as { fn: () => void })) this.held.delete(handle as { fn: () => void });
    else clearTimeout(handle as ReturnType<typeof setTimeout>);
  }

  get waiting(): number {
    return this.held.size;
  }

  /** Every limit now held runs out. */
  expire(): void {
    for (const handle of [...this.held]) {
      this.held.delete(handle);
      handle.fn();
    }
  }
}

export interface Bench {
  s: TestServer;
  dispatcher: FakeDispatcher;
  projectId: string;
  limits: Limits;
}

/** A server on the device engine, a device that stops sessions as the real one does, and a project. */
export async function bench(): Promise<Bench> {
  const limits = new Limits();
  const s = await startTestServer({}, undefined, {
    agentSessions: { tickMs: 0 },
    issueSessions: { timers: limits },
  });
  const dispatcher = await s.connectDispatcher({
    prepare: (d) => d.replyWith('repo.status', 'result.repo.status'),
  });
  stopsSessions(dispatcher);
  const projectId = (await createProject(s, CWD)).id;
  return { s, dispatcher, projectId, limits };
}

/** The session the device was last told to start, once it was. */
export async function asked(b: Bench, after = 0): Promise<string> {
  return waitFor(
    () => b.dispatcher.commandsNamed('session.start').slice(after).at(-1)?.payload.sessionId,
    'session.start',
  );
}

/** The device says the last session it was told to start started, once it took the session's first input. */
export const startsOnDevice = (b: Bench, after = 0): Promise<string> => startsOnTheDevice(b.s, b.dispatcher, after);

/** A started Issue on the device: its HTTP start answered once the device said started. */
export async function startedIssue(b: Bench, input: Parameters<typeof createIssue>[2] = {}) {
  const issue = await createIssue(b.s, b.projectId, input);
  const before = b.dispatcher.commandsNamed('session.start').length;
  const response = b.s.api.post(`/api/issues/${issue.id}/start`, {});
  const sessionId = await startsOnDevice(b, before);
  const answered = await response;
  expect(answered.status).toBe(200);
  return { issueId: issue.id as string, sessionId, answered };
}

/** The session's first turn ends: its words handled, the Agent no longer at work (the old module's turnActive false). */
export async function turnOver(b: Pick<Bench, 's' | 'dispatcher'>, sessionId: string): Promise<void> {
  const ended = b.dispatcher.emit('event.session.message.result', { sessionId });
  await b.dispatcher.waitForAck(sessionId, ended.seq);
  await waitFor(() => !factsNow(b as Bench, sessionId).turnActive, 'the turn over on the replica');
}

export const commandsOf = (b: Bench, sessionId: string) => commandsOfServer(b.s, sessionId);
export const rowOf = (b: Bench, sessionId: string) =>
  b.s.runtime.db.select().from(sessions).where(eq(sessions.id, sessionId)).get();
export const factsNow = (b: Bench, sessionId: string) => factsOf(b.s.runtime.db, requireSession(b.s.runtime.db, sessionId));
export const syncOf = (b: Bench, sessionId: string) =>
  b.s.runtime.db.select().from(asReplicaSync).where(eq(asReplicaSync.sessionId, sessionId)).get();

