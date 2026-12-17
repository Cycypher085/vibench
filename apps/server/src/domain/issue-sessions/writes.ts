import { eq } from 'drizzle-orm';
import type { WebEvent } from '../../bus.ts';
import type { Tx } from '../../db/client.ts';
import { setRunStatus } from './runs.ts';
import { sessions, type SessionSource } from '../../db/schema.ts';
import { nextUpdatedAt, requireSession, sessionView } from '../queries.ts';
import type { ItemView, SessionRow, SessionView } from '../views.ts';

type SessionChanges = Partial<typeof sessions.$inferInsert>;

export function updateSessionRow(tx: Tx, sessionId: string, changes: SessionChanges, timestamp: string): SessionRow {
  const previous = requireSession(tx, sessionId);
  return tx
    .update(sessions)
    .set({ ...changes, updatedAt: nextUpdatedAt(previous.updatedAt, timestamp) })
    .where(eq(sessions.id, sessionId))
    .returning()
    .get();
}

export function updateSession(tx: Tx, sessionId: string, changes: SessionChanges, timestamp: string): SessionView {
  return sessionView(tx, updateSessionRow(tx, sessionId, changes, timestamp));
}


export function markIssueRunning(tx: Tx, issueId: string, timestamp: string, options: { source?: SessionSource } = {}): WebEvent[] {
  return setRunStatus(tx, issueId, { status: 'running', errorText: null, ...(options.source !== 'merge' ? { toMergeAt: null } : {}) }, timestamp);
}

export function itemCreated(item: ItemView): WebEvent {
  return { type: 'session.item.created', sessionId: item.sessionId, item };
}

export function itemUpdated(item: ItemView): WebEvent {
  return { type: 'session.item.updated', sessionId: item.sessionId, item };
}

export function sessionUpdated(session: SessionView): WebEvent {
  return { type: 'session.updated', session };
}

/** A lost command result does not prove that the agent rejected the message. */
export function failureDelivery(error: { code: string }): 'unknown' | 'failed' {
  return ['command_timeout', 'dispatcher_disconnected', 'send_unknown'].includes(error.code) ? 'unknown' : 'failed';
}
