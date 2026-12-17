import { type RunSnapshot } from './runs.ts';
import type { SessionsProxy } from '@vibench/sessions';
import type { WebEvent } from '../../bus.ts';
import type { Tx } from '../../db/client.ts';
import { AppError } from '../../errors.ts';
import { updateVersion } from './issue-items.ts';
import { type RemovalScope, removeSessions } from './removal-scope.ts';
import { onDevice } from './facts.ts';
import type { FactRow } from './guards.ts';
import { requestUpdated } from './plans.ts';

// Deleting sessions on the device engine (the old module's removal.ts, spec 6BC「删除会话」). The processes were
// stopped and waited for first (service.ts; not when the device is offline). Then in one transaction the business
// rows go as the old module deletes them, and the proxy forgets each session on a device (I31): its replica, its
// commands, its events not taken, but one sessions.forget for the device, which goes when the device is there. A
// session from before the switch is on no device: only its business rows and its session_items go.

/** What keeps a session from being deleted: the old removalBlocker, on its facts. */
export function removalBlocker(session: FactRow): AppError | null {
  // A read-only session runs nothing, whatever its columns say (审阅组 6 S6).
  if (session.readOnly !== null) return null;
  if (session.status === 'starting') return new AppError(409, 'session_starting', '会话正在启动，请稍后');
  if (
    session.turnActive ||
    session.backgroundTasks > 0 ||
    session.interruptPending ||
    session.autoResume === 'continue'
  )
    return new AppError(409, 'issue_busy', 'Agent 正在工作，先打断');
  if (session.usageLimit && (session.usageLimit.phase === 'continuing' || session.usageLimit.continueAt !== null))
    return new AppError(409, 'issue_busy', '额度自动继续中，先取消自动继续');
  return null;
}

/** The business rows of the scope, and each of its sessions on a device forgotten by the proxy. */
export function removeOnDevice(
  tx: Tx,
  proxy: Pick<SessionsProxy, 'forget'>,
  issue: RunSnapshot,
  scope: RemovalScope,
  timestamp: string,
): WebEvent[] {
  const forgotten = scope.ids.filter((id) => onDevice(tx, id));
  // A plan whose execution goes waits again (审阅组 6 B1). Its state is the version's alone (I10): the session that
  // asked keeps its request item as it is, whichever table holds it; nothing writes session_items after the switch.
  const reopened = scope.reopen.filter((v) => v.sessionId === null || !scope.ids.includes(v.sessionId));
  const events = reopened.flatMap((v) => [
    updateVersion(tx, v.id, { decision: null, decidedAt: null, executionSessionId: null }, timestamp),
    ...(v.sessionId !== null && v.requestId !== null ? requestUpdated(tx, v.sessionId, v.requestId) : []),
  ]);
  events.push(
    ...removeSessions(tx, issue, { ...scope, reopen: scope.reopen.filter((v) => !reopened.includes(v)) }, timestamp),
  );
  for (const id of forgotten) proxy.forget(tx, id);
  return events;
}
