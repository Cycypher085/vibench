import { and, eq } from 'drizzle-orm';
import type { AgentId } from '@vibench/protocol';
import type { SessionEvent } from '@vibench/sessions';
import type { DeviceAgentQuota } from '@vibench/http';
import type { Db, Tx } from '../db/client.ts';
import { agentQuota, deviceAgents } from '../db/schema.ts';
import type { QuotaObservation } from '../agents/interface.ts';

/**
 * Called inside ingestion's transaction, after session identity and sequence validation. sessionId: the
 * old sessions table's row the observation came from; null for a session of @vibench/sessions (as_).
 */
export function recordQuota(tx: Tx, deviceId: string, agent: AgentId, event: Pick<SessionEvent, 'sessionId' | 'seq' | 'ts'>, observations: QuotaObservation[], sessionId: string | null = event.sessionId): boolean {
  if (!observations.length || !Number.isFinite(Date.parse(event.ts))) return false;
  const account = tx.select().from(deviceAgents).where(and(eq(deviceAgents.deviceId, deviceId), eq(deviceAgents.agent, agent))).get()?.account?.label ?? '';
  const observedAt = new Date(event.ts).toISOString();
  let changed = false;
  for (const observation of observations) {
    const key = { deviceId, agent, account, window: observation.window };
    const previous = tx.select().from(agentQuota).where(and(eq(agentQuota.deviceId, deviceId), eq(agentQuota.agent, agent), eq(agentQuota.account, account), eq(agentQuota.window, observation.window))).get();
    if (previous && (Date.parse(previous.observedAt) > Date.parse(observedAt) || (Date.parse(previous.observedAt) === Date.parse(observedAt) && previous.seq >= event.seq))) continue;
    const fields = { ...observation, observedAt, sessionId, seq: event.seq };
    tx.insert(agentQuota).values({ ...key, ...fields }).onConflictDoUpdate({target:[agentQuota.deviceId,agentQuota.agent,agentQuota.account,agentQuota.window],set:fields}).run();
    changed = true;
  }
  return changed;
}

export function presentQuota(db: Db, deviceId: string, agent: AgentId, account: string, online: boolean, now: Date): DeviceAgentQuota {
  const rows = db.select().from(agentQuota).where(and(eq(agentQuota.deviceId,deviceId),eq(agentQuota.agent,agent),eq(agentQuota.account,account))).orderBy(agentQuota.window).all();
  return { offline: !online, windows: rows.map(row => {
    const expired = row.resetsAt !== null && Date.parse(row.resetsAt) <= now.getTime();
    return {window:row.window,status:row.status,usedPercent:row.usedPercent,resetsAt:row.resetsAt,observedAt:row.observedAt,expired,
      exhausted:!expired && (row.status === 'rejected' || (row.usedPercent !== null && row.usedPercent >= 100))};
  }) };
}
