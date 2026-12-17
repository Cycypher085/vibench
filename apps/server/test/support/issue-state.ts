import { expect } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import { issueActivities, issueRunActivities, type IssueState } from '../../src/db/schema.ts';
import { requireIssue } from '../../src/domain/issues/core.ts';
import { setDeckState } from '../../src/domain/deck/issue-writes.ts';
import { issueView } from '../../src/domain/issue-views/issue.ts';
import type { TestServer } from './harness.ts';

/** Exercise the domain entry points without a session command. Every push must already match the final card. */
export function changeState(server: TestServer, id: string, state: IssueState) {
  const { db, bus } = server.runtime;
  const expectedUpdatedAt = requireIssue(db, id).updatedAt;
  const { events } = db.transaction((tx) =>
    setDeckState(tx, id, { state, expectedUpdatedAt }, server.clock.now(), server.runtime.issueSessions.isAdmitting),
  );
  const issue = issueView(db, id);
  expect(issue.state).toBe(state);
  expect(events.flatMap((event) => (event.type === 'issue.updated' ? [event.issue] : []))).toEqual([issue]);
  bus.publish(events);
  return issue;
}

export function history(server: TestServer, id: string) {
  const db = server.runtime.db;
  const own = db
    .select()
    .from(issueActivities)
    .where(eq(issueActivities.issueId, id))
    .orderBy(issueActivities.position)
    .all();
  const run = db
    .select()
    .from(issueRunActivities)
    .where(eq(issueRunActivities.issueId, id))
    .orderBy(issueRunActivities.position)
    .all();
  return { own, run };
}
