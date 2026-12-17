import { displayArgs } from './call-args.ts';
import { and, asc, eq, min } from 'drizzle-orm';
import { composeDoneCalls, type RouterDoneCall } from '@vibench/prompts';
import type { Tx } from '../host.ts';
import { type BatchRow, type CoordinatorRow, crdBatchAttempts, crdEntries, crdRouterSessions } from '../schema.ts';
import type { AttemptVia, RouterCallContent } from '../types.ts';

// What an attempt sends (kb/plans/coordinator/coordinator-loop.md「重试」): always from the batch's own text,
// never from an earlier attempt's. To a new session the Router's brief goes before it (10a, brief.ts), cut
// at the batch's first entry, so that the batch's words and an earlier attempt's calls are not there twice.

/** The first entry of a batch. */
function batchStart(tx: Tx, coordinatorId: string, batch: number): number | undefined {
  return (
    tx
      .select({ seq: min(crdEntries.seq) })
      .from(crdEntries)
      .where(and(eq(crdEntries.coordinatorId, coordinatorId), eq(crdEntries.inBatch, batch)))
      .get()?.seq ?? undefined
  );
}

/**
 * The calls earlier attempts of the batch made that took effect, in seq order: not rejected, and with
 * side effects (a read keeps what it returned, not a result).
 */
function doneCalls(tx: Tx, coordinatorId: string, batch: number): RouterDoneCall[] {
  return tx
    .select()
    .from(crdEntries)
    .where(
      and(
        eq(crdEntries.coordinatorId, coordinatorId),
        eq(crdEntries.byBatch, batch),
        eq(crdEntries.kind, 'router.call'),
        eq(crdEntries.rejected, false),
      ),
    )
    .orderBy(asc(crdEntries.seq))
    .all()
    .flatMap((entry) => {
      const content = entry.content as unknown as RouterCallContent;
      if (typeof content.result !== 'string') return [];
      return [
        {
          tool: content.tool,
          args: JSON.stringify(displayArgs(content.tool, content.args)),
          returned: entry.links.map(displayArtifact),
        },
      ];
    });
}

/**
 * Whether an earlier attempt of the batch went to an in-project session (S7): its commands are not among the
 * calls made, and may have run.
 */
function ranInProject(tx: Tx, coordinatorId: string, batch: number): boolean {
  return (
    tx
      .select({ n: crdBatchAttempts.n })
      .from(crdBatchAttempts)
      .innerJoin(
        crdRouterSessions,
        and(
          eq(crdRouterSessions.coordinatorId, crdBatchAttempts.coordinatorId),
          eq(crdRouterSessions.n, crdBatchAttempts.routerSession),
        ),
      )
      .where(
        and(
          eq(crdBatchAttempts.coordinatorId, coordinatorId),
          eq(crdBatchAttempts.batch, batch),
          eq(crdRouterSessions.mode, 'in-project'),
        ),
      )
      .get() !== undefined
  );
}

export function attemptText(
  tx: Tx,
  coordinator: CoordinatorRow,
  batch: BatchRow,
  via: AttemptVia,
  briefBefore: (before?: number) => string,
): string {
  const parts = [
    batch.text,
    composeDoneCalls(doneCalls(tx, coordinator.id, batch.n), ranInProject(tx, coordinator.id, batch.n)),
  ];
  if (via === 'replace') {
    const before = batchStart(tx, coordinator.id, batch.n);
    parts.unshift(briefBefore(before));
  }
  return parts.filter(Boolean).join('\n\n');
}
import { displayArtifact } from '../components/artifacts.ts';
