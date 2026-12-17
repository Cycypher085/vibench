import type { CoordinatorDetail, CoordinatorOverviewRead, CoordinatorParts } from '../../src/lib/api/types.ts';

/** The manually released reads in sync tests must settle within microtasks. */
export function overviewFixture(value: unknown): CoordinatorOverviewRead {
  const { rev, lastSeq, stableSeq, readSeq, status, recap, overviewCard, ...rest } = value as CoordinatorDetail;
  const parts: CoordinatorParts = { ...rest, status: { ...status, recap, overviewCard }, archivedWorkerStates: [] };
  const digests = Object.fromEntries(
    Object.keys(parts).map((name) => [name, name + rev]),
  ) as CoordinatorOverviewRead['digests'];
  return { rev, lastSeq, stableSeq, readSeq, digests, parts };
}
