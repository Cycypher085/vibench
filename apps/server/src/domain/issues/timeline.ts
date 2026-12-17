import { sql } from 'drizzle-orm';
import type { Tx } from '../../db/client.ts';
import { issueTimelineCounter } from '../../db/schema.ts';

/** Allocate in the writer's transaction. Deleting history never rewinds the timeline. */
export function nextPosition(tx: Tx): number {
  return tx
    .update(issueTimelineCounter)
    .set({ last: sql`${issueTimelineCounter.last} + 1` })
    .returning()
    .get()!.last;
}
