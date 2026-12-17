import { asReplicaItems, type InputFailedEvent, type InputUnknownEvent } from '@vibench/sessions';
import { issueItemVersions } from '../../../db/schema.ts';
import { updateVersion } from '../issue-items.ts';
import { findRequest } from '../../queries.ts';
import { and, eq } from 'drizzle-orm';
import { type Reaction, errorTextOf, failed, issueNow } from './context.ts';
import { inputSettled } from './input-delivered.ts';

/**
 * input_failed, input_unknown: an input did not get to the Agent, or no one can say whether it did. A message's
 * activity finds its item (inputSettled). When it is the usage limit's continue (the device's own, or the user's
 * button), the wait is over (the package ended it) and the issue is in error with the raw text, once, and nothing
 * tries again (the old module's failUsageLimit). The timeline shows the other inputs' failure itself.
 */
export function inputFailed(r: Reaction, event: InputFailedEvent | InputUnknownEvent): void {
  inputSettled(r, event);
  if (event.kind === 'input_failed') revisionFailed(r, event.input);
  if (!r.current || r.quiet) return;
  const item = r.tx
    .select({ origin: asReplicaItems.origin })
    .from(asReplicaItems)
    .where(and(eq(asReplicaItems.sessionId, r.session.id), eq(asReplicaItems.inputUuid, event.input)))
    .get();
  if (item?.origin !== 'usage_limit_auto' && item?.origin !== 'usage_limit_manual') return;
  const text = errorTextOf(event.error, '继续没有送到 Agent');
  const issue = issueNow(r);
  if (issue.status === 'error' && issue.errorText === text) return;
  failed(r, text);
}

/**
 * A plan sent back as a message (commands.ts revisePlan) that the device failed to hand over: the version it revised
 * waits again, its review kept, as the answer's undo writes it (review rl-p6-rev8 S2). Kept by the event, so a refusal
 * after the command returned, after a restart or late, takes it back too. Only while the request still names this
 * answer and the version's decision is still the revise.
 */
function revisionFailed(r: Reaction, inputId: string): void {
  const input = r.tx
    .select({ data: asReplicaItems.data })
    .from(asReplicaItems)
    .where(and(eq(asReplicaItems.sessionId, r.session.id), eq(asReplicaItems.inputUuid, inputId)))
    .get();
  const requestId = input?.data.kind === 'user_message' ? input.data.answerRequestId : undefined;
  if (!requestId) return;
  const request = findRequest(r.tx, r.session.id, requestId);
  const data = request?.data as { kind?: string; state?: string; answerInputId?: string; request?: { kind?: string } } | undefined;
  if (data?.kind !== 'request' || data.request?.kind !== 'plan' || data.state !== 'pending' || data.answerInputId !== inputId) return;
  const version = r.tx
    .select({ id: issueItemVersions.id, decision: issueItemVersions.decision })
    .from(issueItemVersions)
    .where(and(eq(issueItemVersions.sessionId, r.session.id), eq(issueItemVersions.requestId, requestId)))
    .get();
  if (version?.decision !== 'revise') return;
  r.webEvents.push(updateVersion(r.tx, version.id, { decision: null, decidedAt: null }, r.timestamp));
}
