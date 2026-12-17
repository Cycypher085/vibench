import { crdCoordinators } from '@vibench/coordinator';
import type { Tx } from '../../src/db/client.ts';
import { coordinatorIssues } from '../../src/db/schema.ts';

export const at = '2026-12-13T03:00:00.000Z';

export function seedCoordinator(tx: Tx, projectId: string, id: string, title: string | null = '原题') {
  const agent = { agent: 'claude', model: 'claude-sonnet-5-5', effort: null } as const;
  tx.insert(crdCoordinators).values({
    id, hostTag: projectId, title, createdBy: 'user', deviceId: 'mac', cwd: '/repo', status: 'open',
    routerMode: 'isolated', features: {}, defaults: { router: agent, default: agent },
    routerState: 'idle', routerStateSince: at, createdAt: at, updatedAt: at,
  }).run();
  return { type: 'coordinator' as const, coordinatorId: id, title, worker: null, sessionId: 'as_' + id };
}

export function seedLink(tx: Tx, projectId: string, issueId: string) {
  const { coordinatorId } = seedCoordinator(tx, projectId, 'crd_linked');
  tx.insert(coordinatorIssues).values({
    coordinatorId, issueId, position: 0, createdAt: at, firstSeq: 1, prefixEnd: 11, userTextStart: 11,
  }).run();
}
