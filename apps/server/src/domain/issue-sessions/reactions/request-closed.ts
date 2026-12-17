import { asReplicaItems, type RequestClosedEvent } from '@vibench/sessions';
import { and, eq, inArray } from 'drizzle-orm';
import { clearAttention, clearAttentionAfterInput } from '../attention.ts';
import { updateVersion } from '../issue-items.ts';
import { type RequestedVersion, requestUpdated, versionOfRequest } from '../plans.ts';
import { factsOf } from '../facts.ts';
import { markAttentionPushed } from '../runs.ts';
import { type Reaction, issueNow, raise, waitingOf } from './context.ts';

/**
 * request_closed: a request waits no more (answered, withdrawn by the Agent, gone on without, its session stopped).
 * A plan answered without the server's decision on its version (an answer the process saw that nobody gave here):
 * the version is closed, as the old module's recordUnseenAnswer did; the item is pushed with it. Then the attention
 * the request raised goes once the main session waits with nothing of its kind (what the old module's ingest did
 * when the agent was at work again with nothing waiting).
 */
export function requestClosed(r: Reaction, event: RequestClosedEvent): void {
  const version = versionOfRequest(r.tx, r.session.id, event.request);
  if (version) {
    if (event.state === 'answered' && version.decision === null && version.endedAs === null)
      r.webEvents.push(updateVersion(r.tx, version.id, { endedAs: 'closed' }, r.timestamp));
    r.webEvents.push(...requestUpdated(r.tx, r.session.id, event.request));
  }
  if (!r.current || r.quiet) return;
  if (event.reason === 'user') return cancelledByUser(r, event);
  // The user's answer reached the Agent: what the old module's answer did once the dispatcher took it, the user's
  // action (a plan's is sending it back), which takes the issue off the shelf too (attention.ts clearAttention).
  const answered = answeredHere(r, event, version);
  if (answered !== undefined)
    r.webEvents.push(
      ...clearAttentionAfterInput(r.tx, r.session.id, [version ? 'revise' : 'answer'], r.timestamp, { itemId: answered }),
    );
  const reason = issueNow(r).attentionReason;
  if (reason !== 'question' && reason !== 'plan') return;
  if (waitingOf(r) === reason) return;
  r.webEvents.push(...clearAttention(r.tx, r.session.issueId, { by: 'agent' }, r.timestamp));
}

/**
 * The request's item when it was answered with what the user handed in here (not an answer nobody gave here). A plan's
 * request keeps no answer: the user's sending it back is the decision on its version.
 */
function answeredHere(r: Reaction, event: RequestClosedEvent, version: RequestedVersion | undefined): number | undefined {
  if (event.reason !== 'answered') return undefined;
  const item = r.tx
    .select({ id: asReplicaItems.id, data: asReplicaItems.data })
    .from(asReplicaItems)
    .where(and(eq(asReplicaItems.sessionId, r.session.id), eq(asReplicaItems.requestId, event.request)))
    .get();
  if (item?.data.kind !== 'request') return undefined;
  if (version) return version.decision === 'revise' ? item.id : undefined;
  return item.data.answer !== undefined || item.data.decision !== undefined ? item.id : undefined;
}

function cancelledByUser(r: Reaction, event: RequestClosedEvent): void {
  const waiting = waitingOf(r);
  const { issueId } = r.session;
  // Cancelling a non-blocking question must not clear a different question's attention.
  r.webEvents.push(...clearAttention(r.tx, issueId, { by: 'user', actions: waiting === 'question' ? [] : ['answer'] }, r.timestamp));
  if (event.input !== null || waiting !== null || issueNow(r).attentionReason !== null) return;
  const facts = factsOf(r.tx, r.session);
  if (facts.turnActive || facts.backgroundTasks || facts.status === 'starting' || r.inputWaiting()) return;
  // The proxy stops counting a message once it appears on the device timeline.
  const queued = r.tx.select({ id: asReplicaItems.id }).from(asReplicaItems).where(and(
    eq(asReplicaItems.sessionId, r.session.id), eq(asReplicaItems.kind, 'user_message'),
    inArray(asReplicaItems.delivery, ['queued', 'sending']),
  )).limit(1).get();
  if (queued) return;
  raise(r, 'turn_end');
  const issue = issueNow(r);
  if (issue.attentionReason === 'turn_end') markAttentionPushed(r.tx, issueId, issue.attentionSince);
}
