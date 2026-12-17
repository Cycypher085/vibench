import type { Tx } from '../../src/db/client.ts';
import { issueRevisions, issueRuns, issues, kanbanPlacements } from '../../src/db/schema.ts';

export type Fixture = typeof issues.$inferInsert & Omit<typeof issueRuns.$inferInsert, 'issueId'> & { categoryId: string };

/** Fixtures for the current schema. Historical migration inputs keep their original SQL. */
export function insertIssue(tx: Tx, rows: Fixture | Fixture[]): void {
  for (const row of Array.isArray(rows) ? rows : [rows]) {
    const { id, projectId, number, title, description, createdAt, updatedAt, endedAt, categoryId, planned, state, ...run } = row;
    const initial = run.status === 'done' ? 'done' : run.status === 'cancelled' ? 'dropped' : 'open';
    tx.insert(issues).values({ id, projectId, number, title, description, createdAt, updatedAt, endedAt, planned, state: state ?? initial }).run();
    tx.insert(issueRuns).values({ ...run, issueId: id, endedAt }).run();
    tx.insert(kanbanPlacements).values({ issueId: id, categoryId, updatedAt }).run();
    tx.insert(issueRevisions).values({ issueId: id, revision: updatedAt }).run();
  }
}
