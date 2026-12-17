import type { RecoveredEvent, StartedEvent } from '@vibench/sessions';
import { clearAttention } from '../attention.ts';
import { reclaim } from '../main-branch.ts';
import { pendingOf } from '../queue.ts';
import type { AttentionAction } from '../../../db/schema.ts';
import { markIssueRunning } from '../writes.ts';
import { type Reaction, anchorStart, issueNow } from './context.ts';

/**
 * started (issue-on-sessions.md 6BC「事件到业务反应的对应」; ingest.ts on session.started): a session that writes
 * code takes the main branch back, the issue runs, its error cleared. A queued issue whose session came back by
 * itself stays queued (resumedWhileQueued). A start to compact changes none of it (brief 决定 21 B-7: compacting a
 * paused session put a pending_acceptance or pending_merge issue back to running). The launch records the
 * session_started activity when it sends the start, as the old module did; the device's start adds none.
 */
export function started(r: Reaction, event: StartedEvent | RecoveredEvent): void {
  if (event.compact) return;
  anchorStart(r);
  if (!r.quiet) r.webEvents.push(...reclaim(r.tx, r.session, r.timestamp));
  const issue = issueNow(r);
  if (issue.status === 'waiting' && pendingOf(r.tx, issue.id) !== undefined) return;
  if (!r.current || r.quiet) return;
  // As the old launch's markIssueRunning: out of To Merge too, unless it is the merge session that starts.
  r.webEvents.push(...markIssueRunning(r.tx, r.session.issueId, r.timestamp, { source: r.session.source }));
  // What a start or retry answers ends once it started, not when it was asked for (the old module's finishLaunch): a
  // retry that fails leaves the attention, and since, as they were.
  const actions: AttentionAction[] = issue.attentionReason === 'reopened' ? ['retry', 'resume'] : ['retry'];
  r.webEvents.push(...clearAttention(r.tx, r.session.issueId, { by: 'user', actions }, r.timestamp));
}
