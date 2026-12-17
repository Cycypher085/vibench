import { asReplicaSessions as session, asReplicaSync as sync } from '@vibench/sessions';
import { eq, inArray } from 'drizzle-orm';
import type { Tx } from '../../db/client.ts';
import { withSendsOffTimeline } from './pending.ts';

/**
 * Subset of the proxy's get() needed to count working sessions. Never read launch, tools,
 * messages or command payloads. Dead and waiting sessions cannot be working.
 */
export function runnableSessionFacts(tx: Tx, ids: string[]) {
  const result = new Map<string, ReturnType<typeof runnableFacts>>();
  for (let i = 0; i < ids.length; i += 500) {
    const batch = ids.slice(i, i + 500);
    const pending = new Set(withSendsOffTimeline(tx, batch, true));
    for (const row of sessionRows(tx, batch)) {
      if (row.dead || row.syncDead || row.lost || row.origin === 'legacy') continue;
      if (row.usage?.phase === 'waiting' || row.offline?.reported || row.proxyOffline?.reported) continue;
      result.set(row.id, runnableFacts(row, pending.has(row.id)));
    }
  }
  return result;
}

function sessionRows(tx: Tx, ids: string[]) {
  return tx
    .select({
      id: session.id,
      dead: session.dead,
      status: session.status,
      endReason: session.endReason,
      lastEnd: session.lastEnd,
      runSeq: session.runSeq,
      turnCount: session.turnCount,
      error: session.error,
      endedAt: session.endedAt,
      recoveryFailed: session.recoveryFailed,
      recovering: session.recovering,
      busySince: session.busySince,
      quietSince: session.quietSince,
      usage: session.usage,
      offline: session.offline,
      createdAt: session.createdAt,
      syncDead: sync.dead,
      lost: sync.lost,
      origin: sync.origin,
      proxyOffline: sync.offline,
    })
    .from(session)
    .innerJoin(sync, eq(sync.sessionId, session.id))
    .where(inArray(session.id, ids))
    .all();
}

function runnableFacts(row: ReturnType<typeof sessionRows>[number], pending: boolean) {
  // A send not yet visible on the timeline makes a live session busy and an ended one recovering.
  return {
    ...row,
    wait: null,
    busySince: row.busySince ?? (pending && row.status !== 'ended' ? row.createdAt : null),
    recovering: row.recovering !== null || (pending && row.status === 'ended'),
  };
}
