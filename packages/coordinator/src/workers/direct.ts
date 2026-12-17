import { and, desc, eq, isNull, or, sql } from 'drizzle-orm';
import { notCancelled } from '../entries.ts';
import type { Tx } from '../host.ts';
import { crdEntries as entries, type WorkerRow } from '../schema.ts';

function transition(name: string, event: 'taken_over' | 'handed_back') {
  return and(
    eq(entries.kind, 'system.event'),
    sql`json_extract(${entries.content}, '$.event') = ${event}`,
    sql`json_extract(${entries.content}, '$.worker') = ${name}`,
  );
}

// Sequence breaks ties when hand back and another takeover share a timestamp.
// Backfilled takeovers have no marker, but their latest input is private. Words cancelled were never said.
export function lastPrivateSpeech(tx: Tx, worker: WorkerRow) {
  if (!worker.takenOverAt) return null;
  const latest = tx
    .select({ at: entries.at, kind: entries.kind })
    .from(entries)
    .where(
      and(
        eq(entries.coordinatorId, worker.coordinatorId),
        or(
          transition(worker.name, 'taken_over'),
          and(
            eq(entries.kind, 'user.message'),
            eq(entries.to, worker.name),
            isNull(entries.expects),
            sql`json_extract(${entries.content}, '$.via') = 'session'`,
            notCancelled(),
          ),
        ),
      ),
    )
    .orderBy(desc(entries.seq))
    .limit(1)
    .get();
  return latest?.kind === 'user.message' ? latest.at : null;
}

export function lastHandBack(tx: Tx, id: string, name: string) {
  return (
    tx
      .select({ at: entries.at })
      .from(entries)
      .where(and(eq(entries.coordinatorId, id), transition(name, 'handed_back')))
      .orderBy(desc(entries.seq))
      .limit(1)
      .get()?.at ?? null
  );
}
