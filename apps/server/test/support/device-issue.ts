import type { Hello } from '@vibench/protocol';
import { asReplicaOutbox, type SessionsEvent } from '@vibench/sessions';
import { eq } from 'drizzle-orm';
import type { IssueStatus } from '../../src/db/schema.ts';
import { issueRuns, sessions } from '../../src/db/schema.ts';
import { setRunStatus } from '../../src/domain/issue-sessions/runs.ts';
import { newId } from '../../src/ids.ts';
import type { FakeDispatcher } from './fake-dispatcher.ts';
import { loadFixture } from './fixtures.ts';
import { type TestServer, createIssue, createProject, startTestServer, waitFor } from './harness.ts';

// An Issue whose session runs on the device (owner issue, 第 6 期 6BC), on a server with the device engine: the business row and the package's session
// opened in one transaction, as the new path's launch will (B5). Until B5 the tests of the reactions (B4a, B4b)
// open it here. Events come from the fake device, or are put in the replica's outbox as the device would have
// (inject), for the ones a fake process cannot easily bring about.

const deviceId = loadFixture<Hello>('hello').dispatcher.id;
const CWD = '/Users/me/Code/demo';

export interface DeviceIssue {
  s: TestServer;
  dispatcher: FakeDispatcher;
  projectId: string;
  issueId: string;
  sessionId: string;
}

export interface DeviceIssueOptions {
  status?: IssueStatus;
  source?: (typeof sessions.$inferInsert)['source'];
  writesCode?: boolean;
  planMode?: boolean;
  /** The Issue's main branch was let go (main-branch.ts): a session that writes code takes it back when it starts. */
  released?: boolean;
}

/**
 * A server, a fake device, an Issue in status (running by default) and its session on the device, started. beside:
 * another of the same server, device and project.
 */
export async function deviceIssue(options: DeviceIssueOptions = {}, beside?: DeviceIssue): Promise<DeviceIssue> {
  const s = beside?.s ?? (await startTestServer({}, undefined, { agentSessions: { tickMs: 0 } }));
  const dispatcher =
    beside?.dispatcher ??
    (await s.connectDispatcher({ prepare: (d) => d.replyWith('repo.status', 'result.repo.status') }));
  const projectId = beside?.projectId ?? (await createProject(s, CWD)).id;
  const issue = await createIssue(s, projectId);
  const at = s.clock.now().toISOString();
  s.runtime.db.transaction((tx) => {
    setRunStatus(tx, issue.id, { status: options.status ?? 'running', errorText: null }, at);
    if (options.released) tx.update(issueRuns).set({ mainReleasedAt: at }).where(eq(issueRuns.issueId, issue.id)).run();
  });
  const sessionId = openIssueSession(s, issue.id, options);
  await waitFor(
    () => dispatcher.commandsNamed('session.start').find((command) => command.payload.sessionId === sessionId),
    'the start of the session on the device',
  );
  dispatcher.emit('event.session.started', { sessionId });
  await dispatcher.waitForAck(sessionId, 1);
  await settledEvents(s);
  return { s, dispatcher, projectId, issueId: issue.id, sessionId };
}

/** The business row and the package's session, in one transaction. */
export function openIssueSession(s: TestServer, issueId: string, options: DeviceIssueOptions = {}): string {
  const id = newId('ses');
  const at = s.clock.now().toISOString();
  s.runtime.db.transaction((tx) => {
    tx.insert(sessions)
      .values({
        id,
        issueId,
        deviceId,
        role: 'coding',
        cwd: CWD,
        prompt: '做这件事',
        planMode: options.planMode ?? false,
        name: '开发',
        source: options.source ?? 'start',
        purpose: 'default',
        writesCode: options.writesCode ?? true,
        agent: 'claude',
        provider: 'subscription',
        status: 'starting',
        createdAt: at,
        updatedAt: at,
      })
      .run();
    s.runtime.agentSessions.sessions.open(tx, {
      id,
      owner: 'issue',
      deviceId,
      cwd: CWD,
      agent: 'claude',
      launch: { requests: 'ask', retryStart: true, planMode: options.planMode ?? false },
      policy: { statusItems: true },
    });
  });
  return id;
}

let injected = 0;

/**
 * An event as the device would have reported it, put in the replica's outbox and handed over: for what the fake
 * process cannot easily bring about (a recovery that failed, a start to compact). Returns its outbox id.
 */
export async function inject<K extends SessionsEvent['kind']>(
  s: TestServer,
  sessionId: string,
  kind: K,
  payload: Omit<Extract<SessionsEvent, { kind: K }>, 'id' | 'sessionId' | 'owner' | 'kind'>,
): Promise<number> {
  const id = s.runtime.db
    .insert(asReplicaOutbox)
    .values({
      sessionId,
      owner: 'issue',
      kind,
      payload: payload as Record<string, unknown>,
      dedupeKey: `test:${++injected}`,
      state: 'ready',
      createdAt: s.clock.now().toISOString(),
    })
    .returning({ id: asReplicaOutbox.id })
    .get().id;
  s.runtime.agentSessions.sessions.tick();
  await settledEvents(s);
  return id;
}

/** Lets the proxy hand over what is ready (it does in a microtask after each change). */
export async function settledEvents(s: TestServer): Promise<void> {
  for (let round = 0; round < 3; round++) {
    await new Promise((done) => setImmediate(done));
    s.runtime.agentSessions.sessions.tick();
  }
}

/** The outbox rows of the session not consumed yet. */
export function openEvents(s: TestServer, sessionId: string): string[] {
  return s.runtime.db
    .select()
    .from(asReplicaOutbox)
    .where(eq(asReplicaOutbox.sessionId, sessionId))
    .all()
    .filter((row) => row.state === 'ready')
    .map((row) => row.kind);
}
