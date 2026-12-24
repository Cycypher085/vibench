import { crdEntries } from '@vibench/coordinator';
import { and, eq, gte, inArray, isNotNull } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { isBlank } from '../text.ts';

/** Router calls the user reads in place of a reply. */
const SAID = ['write_recap', 'write_overview', 'ask_user', 'request_review'];

/**
 * The last step of 设置向导 is done once a Worker of the Coordinator handed in a result and the Coordinator
 * said something after reading it: words, a Recap, an Overview, a Question or files to review. A reply from a batch that was already
 * running when the result came in does not count.
 */
export function firstRunDelivered(db: Db, coordinatorId: string): boolean {
  const of = eq(crdEntries.coordinatorId, coordinatorId);
  const results = db
    .select({ batch: crdEntries.inBatch, content: crdEntries.content })
    .from(crdEntries)
    .where(and(of, eq(crdEntries.kind, 'worker.turn_end'), isNotNull(crdEntries.inBatch)))
    .all()
    .filter(({ content }) => content.outcome === 'completed');
  if (!results.length) return false;
  const since = Math.min(...results.map(({ batch }) => batch!));
  const after = db
    .select({ kind: crdEntries.kind, batch: crdEntries.byBatch, content: crdEntries.content })
    .from(crdEntries)
    .where(
      and(
        of,
        inArray(crdEntries.kind, ['router.turn_end', 'router.call']),
        gte(crdEntries.byBatch, since),
        eq(crdEntries.rejected, false),
      ),
    )
    .all();
  const told = new Set(
    after
      .filter(({ kind, content }) => kind === 'router.call' && SAID.includes(String(content.tool)))
      .map(({ batch }) => batch),
  );
  return after.some(
    ({ kind, batch, content }) =>
      kind === 'router.turn_end' && (!isBlank(String(content.reply ?? '')) || told.has(batch)),
  );
}
