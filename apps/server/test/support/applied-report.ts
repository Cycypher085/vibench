import { eq } from 'drizzle-orm';
import { sessions, sessionItems } from '../../src/db/schema.ts';
import { stageReport, applyReport, type ReportInput } from '../../src/domain/issue-sessions/reports.ts';
import { settlesThere } from './engine.ts';
import type { FakeDispatcher } from './fake-dispatcher.ts';
import { factsOf, onDevice } from '../../src/domain/issue-sessions/facts.ts';
import { newId } from '../../src/ids.ts';
import { type TestServer, waitFor } from './harness.ts';

/**
 * The session's working turn is over and it settled, on the device engine (where its turns are the device's, and
 * one session.start only leaves the first words unhandled; a turn already over is left as it is): an Agent message and its result, then the device's tick.
 * What appliedReport needs before it, as the report of a turn is only applied to a settled one. The old way has
 * nothing to wait for: appliedReport writes its turn's end itself.
 */
export async function turnEnded(server: TestServer, sessionId: string, dispatcher: FakeDispatcher = server.dispatchers.at(-1)!) {
  if (!onDevice(server.runtime.db, sessionId) || !factsOf(server.runtime.db, requireSessionRow(server, sessionId)).turnActive) return;
  const message = { type: 'assistant', message: { content: [{ type: 'tool_use', id: `ended_${sessionId}`, name: 'Bash', input: { command: 'echo ok' } }] } };
  await dispatcher.waitForAck(sessionId, dispatcher.emitMessage(sessionId, message).seq);
  await dispatcher.waitForAck(sessionId, dispatcher.emit('event.session.message.result', { sessionId }).seq);
  settlesThere(dispatcher);
  await waitFor(() => !factsOf(server.runtime.db, requireSessionRow(server, sessionId)).turnActive, `the turn of ${sessionId} over`);
}

const requireSessionRow = (server: TestServer, sessionId: string) =>
  server.runtime.db.select().from(sessions).where(eq(sessions.id, sessionId)).get()!;

/** Seed an applied Reporter result for downstream view/user-command tests. On the device engine, after turnEnded. */
export function appliedReport(server: TestServer, sessionId: string, input: ReportInput) {
  const db = server.runtime.db, at = server.clock.now().toISOString();
  if (onDevice(db, sessionId) && factsOf(db, requireSessionRow(server, sessionId)).turnActive)
    throw new Error(`appliedReport: the turn of ${sessionId} is still going on the device; await turnEnded(server, sessionId) first`);
  const before = db.select().from(sessions).where(eq(sessions.id, sessionId)).get()!;
  const side = db.insert(sessions).values({ ...before, id: newId('ses'), role: 'side', source: 'report', subjectSessionId: sessionId, status: 'ended', turnActive: false, reportStatus: null }).returning().get();
  // A session on the device: its turns are the replica's, and its timeline is not the old table's.
  const device = onDevice(db, sessionId);
  const subject = db.update(sessions).set({ turnActive: false, reportStatus: 'reporting', reporterSessionId: side.id, reportTurn: factsOf(db, before).turnCount }).where(eq(sessions.id, sessionId)).returning().get()!;
  if (!device)
    db.insert(sessionItems).values({ sessionId, kind: 'turn_end', data: { kind: 'turn_end', outcome: 'completed', subtype: 'success' }, createdAt: at, updatedAt: at }).run();
  return db.transaction(tx => {
    const report = stageReport(tx, side, input, at);
    // A plan of a session on the device goes to its timeline through the sessions (reports.ts applyDevicePlan).
    const result = applyReport(tx, subject, report, at, server.runtime.agentSessions.sessions);
    server.runtime.bus.publish(result.webEvents);
    return { report, ...result };
  });
}
