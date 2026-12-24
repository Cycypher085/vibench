import { eq } from 'drizzle-orm';
import { asReplicaItems, asReplicaSessions, asReplicaSync } from '@vibench/sessions';
import { expect, it } from '@vibench/test-kit';
import { issueRuns, sessions } from '../src/db/schema.ts';
import { factsOf, factsOfMany } from '../src/domain/issue-sessions/facts.ts';
import { createIssue, startSession, startTestServer, waitFor } from './support/harness.ts';

// factsOfMany reads a list's facts ahead in a fixed number of queries (review rl-p6-rev8 B3); factsOf reads one
// session's alone. The two must agree on every session, whatever its state: a differential test over sessions in
// states drawn with a fixed seed (ended for each reason, recovering, a usage wait, the last end at work or not, an
// unhandled input), in issues of each status, with several coding sessions to an issue (the main one, taken over).

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2 ** 31;
    return state / 2 ** 31;
  };
}

it('factsOfMany gives each session what factsOf gives it alone', async () => {
  const server = await startTestServer({ autoResume: false });
  const { project, sessionId } = await startSession(server);
  const db = server.runtime.db;
  const template = db.select().from(sessions).where(eq(sessions.id, sessionId)).get()!;
  const sync = db.select().from(asReplicaSync).where(eq(asReplicaSync.sessionId, sessionId)).get()!;
  const replica = await waitFor(() => db.select().from(asReplicaSessions).where(eq(asReplicaSessions.id, sessionId)).get(), 'the replica');
  const random = seeded(20261210);
  const pick = <T,>(values: readonly T[]): T => values[Math.floor(random() * values.length)]!;
  const at = (minutes: number) => new Date(Date.parse(replica.createdAt) + minutes * 60_000).toISOString();
  const ids = [sessionId];
  for (let index = 0; index < 8; index++) {
    const issue = await createIssue(server, project.id);
    db.update(issueRuns).set({ status: pick(['running', 'pending_acceptance', 'pending_merge', 'error', 'done', 'draft'] as const) }).where(eq(issueRuns.issueId, issue.id)).run();
    // One to three sessions to the issue, one of them now and then not a coding one.
    const count = 1 + Math.floor(random() * 3);
    for (let n = 0; n < count; n++) {
      const id = `diff_${index}_${n}`;
      const createdAt = at(index * 10 + n * 3);
      db.insert(sessions).values({ ...template, id, issueId: issue.id, createdAt, role: random() < 0.15 ? 'side' : 'coding' }).run();
      if (random() < 0.1) continue; // A session of the old tables: its own row.
      db.insert(asReplicaSync).values({ ...sync, sessionId: id, dead: random() < 0.1 }).run();
      if (random() < 0.1) continue; // Opened, not pushed yet.
      const status = pick(['running', 'starting', 'ended', 'ended', 'ended'] as const);
      const ended = status === 'ended';
      db.insert(asReplicaSessions).values({
        ...replica,
        id,
        status,
        endReason: ended ? pick(['stopped', 'lost', 'halted', 'released', 'failed', null] as const) : null,
        endedAt: ended ? at(index * 10 + n * 3 + pick([1, 2, 5, 40])) : null,
        error: ended && random() < 0.5 ? { nativeReason: pick(['exited', 'shutdown', 'lost'] as const) } : null,
        recovering: ended && random() < 0.3 ? at(index * 10 + n * 3 + 2) : null,
        recoveryFailed: ended && random() < 0.2 ? { reason: 'start_failed', retryable: false, error: { code: pick(['path_not_found', 'agent_not_found', 'boom']), message: 'x' }, at: at(0) } as never : null,
        lastEnd: ended ? { ...(replica.lastEnd ?? {}), wasWorking: random() < 0.5 } as never : null,
        usage: random() < 0.3 ? { phase: 'waiting', hitAt: at(0), resetsAt: at(60), window: null, continueAt: at(61), manualReason: null, rearms: 0 } as never : null,
        dead: random() < 0.05,
        turnActive: random() < 0.3,
        retrying: random() < 0.3 ? { cause: pick(['unreachable', 'overloaded', 'error'] as const), since: at(1) } : null,
      }).run();
      if (random() < 0.4)
        db.insert(asReplicaItems).values({
          id: 5_000 + n, sessionId: id, kind: 'user_message', data: { kind: 'user_message', text: 'x', delivery: 'pending' },
          delivery: pick(['queued', 'sending', 'delivered', 'unknown', 'failed'] as const), inputUuid: `in_${id}`, ord: 5_000 + n,
          turn: random() < 0.5 ? null : 1, turnUnknown: random() < 0.2, createdAt: createdAt, updatedAt: createdAt,
        }).run();
      ids.push(id);
    }
  }
  // Taken over at the very moment it ended: a session that went with its Dispatcher, and the next one created then.
  const takenOver = await createIssue(server, project.id);
  db.update(issueRuns).set({ status: 'running' }).where(eq(issueRuns.issueId, takenOver.id)).run();
  for (const [n, id] of ['over_0', 'over_1'].entries()) {
    db.insert(sessions).values({ ...template, id, issueId: takenOver.id, createdAt: at(100 + n * 5) }).run();
    db.insert(asReplicaSync).values({ ...sync, sessionId: id }).run();
    db.insert(asReplicaSessions).values({
      ...replica, id, status: n === 0 ? 'ended' : 'running', endReason: n === 0 ? 'lost' : null, endedAt: n === 0 ? at(105) : null,
      error: null, recovering: null, recoveryFailed: null, lastEnd: n === 0 ? { ...(replica.lastEnd ?? {}), wasWorking: false } as never : null,
    }).run();
  }
  const rows = db.select().from(sessions).all();
  const many = factsOfMany(db, rows);
  expect(many.size).toBe(rows.length);
  for (const row of rows) expect({ id: row.id, ...many.get(row.id) }).toEqual({ id: row.id, ...factsOf(db, row) });
  // The draws cover the cases the batch reads differently: an interrupted session, a usage wait, an unhandled input.
  const all = rows.map(row => factsOf(db, row));
  expect(all.some(facts => facts.status === 'interrupted')).toBe(true);
  expect(all.some(facts => facts.usageLimit !== null)).toBe(true);
  expect(all.some(facts => facts.autoResume !== null)).toBe(true);
}, 30_000);
