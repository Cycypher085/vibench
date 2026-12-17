import { inArray, sql } from 'drizzle-orm';
import type { Tx } from '../db/client.ts';
import { coordinatorIssues } from '../db/schema.ts';

/** Offline copies omit Coordinator history. Older read-only sources predate the link table. */
export function rejectLinkedIssues(tx: Tx, ids: string[]) {
  if (!ids.length || !tx.get(sql`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'coordinator_issues'`)) return;
  for (let start = 0; start < ids.length; start += 500) {
    const link = tx.select().from(coordinatorIssues)
      .where(inArray(coordinatorIssues.issueId, ids.slice(start, start + 500))).get();
    if (link) throw new Error(`Issue ${link.issueId} 关联了 Coordinator ${link.coordinatorId}，无法保留历史关联，不能搬移或导出`);
  }
}
