import { issueRef } from '@vibench/connection/issue-ref';
import type { IssueRef } from '@vibench/http';
import { desc, eq } from 'drizzle-orm';
import type { Tx } from '../../db/client.ts';
import { issues } from '../../db/schema.ts';
import { requireProject } from '../queries.ts';

/** Every Issue of the project, the closed ones too, as a reference to it is shown: by number, the newest first. */
export function listRefs(tx: Tx, projectId: string): IssueRef[] {
  requireProject(tx, projectId);
  const { id, number, title, description, state, updatedAt } = issues;
  return tx
    .select({ id, number, title, description, state, updatedAt })
    .from(issues)
    .where(eq(issues.projectId, projectId))
    .orderBy(desc(number))
    .all()
    .map(issueRef);
}
