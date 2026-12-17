import type { TurnBeganEvent } from '@vibench/sessions';
import { clearAttention } from '../attention.ts';
import { markIssueRunning } from '../writes.ts';
import { factsOf } from '../facts.ts';
import { type Reaction, issueNow, waitingOf } from './context.ts';

/**
 * turn_began: the Agent at work again (the old ingest.ts, clearIssueError on a turn begun): an issue in error, out of
 * usage, in review (pending_acceptance) or in To Merge (pending_merge) runs again, the Agent's own turn included (a
 * background task back).
 * What it raised goes with it (a turn's end of a running issue too: the old module's working evidence), unless a request
 * waits for the user.
 * Not out of the queue: only the user's words leave it (input-delivered.ts). Not for a compaction's turn, a session
 * that is no longer the main one, or an issue that only takes history.
 */
export function turnBegan(r: Reaction, _event: TurnBeganEvent): void {
  if (!r.current || r.quiet || factsOf(r.tx, r.session).compaction !== null) return;
  if (['error', 'usage_limited', 'pending_acceptance', 'pending_merge'].includes(issueNow(r).status))
    r.webEvents.push(...markIssueRunning(r.tx, r.session.issueId, r.timestamp, { source: r.session.source }));
  if (waitingOf(r) === null) r.webEvents.push(...clearAttention(r.tx, r.session.issueId, { by: 'agent' }, r.timestamp));
}
