import { eq } from 'drizzle-orm';
import { coordinatorRow, type Ctx } from '../context.ts';
import type { Tx } from '../host.ts';
import { routerSessionById } from '../control/router.ts';
import { crdWorkerSessions, type WorkerRow } from '../schema.ts';
import { workerRow } from '../workers/sessions.ts';
import { isCurrent } from '../workers/registry.ts';
import { callerRefusal } from '@vibench/prompts';
export type CallerPath = { who: 'router' } | { who: 'worker'; name: string; role?: string };
export type Identity = { ok: true; worker: WorkerRow | null } | { ok: false; reason: string };
export function resolveCaller(ctx: Ctx, tx: Tx, id: string, sessionId: string, path?: CallerPath): Identity {
  const coordinator = coordinatorRow(tx, id);
  const session = tx.select().from(crdWorkerSessions).where(eq(crdWorkerSessions.sessionId, sessionId)).get();
  const router = ctx.router.isCurrent(tx, id, sessionId);
  const known = router || routerSessionById(tx, sessionId)?.coordinatorId === id || session?.coordinatorId === id;
  if (!coordinator || !known) return { ok: false, reason: callerRefusal('unknown') };
  if (coordinator.status !== 'open') return { ok: false, reason: callerRefusal('ended') };
  if (router)
    return path && path.who !== 'router'
      ? { ok: false, reason: callerRefusal('mismatch') }
      : { ok: true, worker: null };
  const worker = session?.coordinatorId === id ? workerRow(tx, id, session.name) : undefined;
  if (worker?.status === 'archived') return { ok: false, reason: callerRefusal('archived') };
  if (!worker || !isCurrent(tx, id, worker.name, sessionId)) return { ok: false, reason: callerRefusal('replaced') };
  if (path && (path.who !== 'worker' || path.name !== worker.name))
    return { ok: false, reason: callerRefusal('mismatch') };
  return { ok: true, worker };
}
