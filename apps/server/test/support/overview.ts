import type { CoordinatorDetail, CoordinatorOverviewRead, CoordinatorParts } from '@vibench/http';
import type { TestServer } from './harness.ts';

/** Reassemble a GET without have for tests comparing it with the creation response. */
export async function fullOverview(api: TestServer['api'], path: string) {
  const {
    status,
    body: { parts, digests: _digests, ...head },
  } = await api.get<CoordinatorOverviewRead>(path);
  const {
    status: { recap, overviewCard, ...fields },
    workerStates,
    archivedWorkerStates,
    ...rest
  } = parts as CoordinatorParts;
  const byName = new Map([...workerStates, ...archivedWorkerStates].map((state) => [state.name, state]));
  const body: CoordinatorDetail = {
    ...head,
    ...rest,
    status: fields,
    recap,
    overviewCard,
    workerStates: rest.workers.map((w) => byName.get(w.name)!),
  };
  return { status, body };
}
