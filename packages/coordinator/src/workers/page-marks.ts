import type { PageMark } from '@vibench/prompts';
import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm';
import { artifactId } from '../components/artifacts.ts';
import { pageLook, unmatched } from '../files/page-checks.ts';
import type { CoordinatorsHost, Tx } from '../host.ts';
import { type ArtifactRow, crdArtifacts, crdWorkerSessions } from '../schema.ts';
import { setPageChecks } from '../store.ts';
import { workerSessions } from './sessions.ts';

/**
 * What a version of an acceptance page shows that the records do not bear out, as they are now: every session of
 * each Worker that submitted the page, since one checks and corrects what another made.
 */
export function pageMarks(host: CoordinatorsHost, tx: Tx, row: ArtifactRow): PageMark[] {
  if (!row.page || !row.pageChecks) return [];
  const a = crdArtifacts;
  const workers = tx
    .selectDistinct({ name: a.worker })
    .from(a)
    .where(and(eq(a.coordinatorId, row.coordinatorId), eq(a.n, row.n)));
  const s = crdWorkerSessions;
  const sessions = tx
    .select({ id: s.sessionId })
    .from(s)
    .where(and(eq(s.coordinatorId, row.coordinatorId), inArray(s.name, workers)))
    .all();
  const page = { page: row.page, path: row.path, changedAt: row.pageChecks.changedAt };
  return unmatched(
    page,
    workerSessions(host).seen(
      sessions.map(({ id }) => id),
      pageLook(page),
      tx,
    ),
  );
}

/** Settles what is marked on the pages a turn submitted, now that it has ended: once, whatever is opened later. */
export function settlePageMarks(host: CoordinatorsHost, tx: Tx, id: string, sessionId: string, turn: number): string[] {
  const a = crdArtifacts;
  return tx
    .select()
    .from(a)
    .where(and(eq(a.coordinatorId, id), eq(a.sessionId, sessionId), eq(a.turn, turn), isNotNull(a.pageChecks)))
    .orderBy(asc(a.entry))
    .all()
    .flatMap((row) => {
      const { changedAt, unmatched: settled } = row.pageChecks!;
      if (settled) return [];
      const marks = pageMarks(host, tx, row);
      setPageChecks(tx, id, row.n, row.version, { changedAt, unmatched: marks });
      return marks.length ? [artifactId(row.n, row.version)] : [];
    });
}
