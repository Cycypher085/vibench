import { updateRunError } from '../runs.ts';
import { issueChanged } from '../../issues/changes.ts';
import { asReplicaItems, type RecoveryFailedEvent } from '@vibench/sessions';
import { and, desc, eq } from 'drizzle-orm';
import { issueWorktrees } from '../../../db/schema.ts';
import { changeActivityData, latestActivity } from '../activities.ts';
import { worktreeState } from '../../views.ts';
import { worktreeMissing } from '../worktrees.ts';
import { AGENT_UNUSABLE, factsOf } from '../facts.ts';
import { type Reaction, errorTextOf, failed, issueNow, raise, record } from './context.ts';
import { clearStaleWait } from './input-delivered.ts';

/** The notes resume_needed has had (recovery.ts notResumed); a start refused says its error's code (notStarted). */
const NOTES: Partial<Record<RecoveryFailedEvent['reason'], string>> = {
  auto_resume_off: 'auto_resume_off',
  resumed_recently: 'recently_resumed',
};

/** What the issue says when the device has the session no more (问题 3「设备的会话库丢了」). */
export const SESSION_GONE_TEXT = '设备上已没有这条会话，无法恢复。';

/**
 * recovery_failed: the device did not bring the session back (issue-on-sessions.md 6BC 第 1 张表). The line of the
 * interruption says why, always. For the main session of a running issue: retryable, the user resumes it
 * (resume_needed, the reason as its note, a refusal's raw text as the issue's errorText); not retryable, the issue's
 * error (no resume_needed: its one action is to resume). Otherwise only the line: a not retryable one records the
 * error activity. When it was the usage limit's continue that brought the session back, whatever failed it is the
 * issue's error, with the raw text (the old module's failUsageLimit). Whether the session takes an input after is its facts' readOnly (dead only; brief 决定 21 C-1).
 */
export function recoveryFailed(r: Reaction, event: RecoveryFailedEvent): void {
  const gone = goneWorktree(r, event);
  const note = gone !== null ? 'worktree_missing' : (NOTES[event.reason] ?? event.error?.code ?? event.reason);
  const interruption = noteOnInterruption(r, note);
  if (continueFailed(r) && !AGENT_UNUSABLE.has(event.error?.code ?? '')) {
    if (r.current && !r.quiet) failed(r, errorTextOf(event.error, SESSION_GONE_TEXT));
    return;
  }
  const acts = r.current && !r.quiet && issueNow(r).status === 'running';
  if (!event.retryable && gone === null && !AGENT_UNUSABLE.has(event.error?.code ?? '')) {
    // Dead: the device has it no more. Otherwise its start failed for good (path_not_found): the device's text.
    const text = factsOf(r.tx, r.session).readOnly === 'dead' ? SESSION_GONE_TEXT : errorTextOf(event.error, SESSION_GONE_TEXT);
    if (acts) failed(r, text);
    else {
      record(r, 'error', { text });
      // What the issue waited for on a dead session (a question) is answered by nothing any more (B6).
      if (r.current && !r.quiet) clearStaleWait(r);
    }
    return;
  }
  if (!acts) return;
  if (gone !== null) setErrorText(r, gone);
  else if (NOTES[event.reason] === undefined && event.error) setErrorText(r, errorTextOf(event.error, event.reason));
  raise(r, 'resume_needed', interruption, note);
  r.webEvents.push(...issueChanged(r.tx, r.session.issueId, r.timestamp, 'refreshed'));
}

/** The session's latest input is the usage limit's continue (the device's own, or the user's button), and it failed with this. */
function continueFailed(r: Reaction): boolean {
  const input = r.tx
    .select({ origin: asReplicaItems.origin, data: asReplicaItems.data })
    .from(asReplicaItems)
    .where(and(eq(asReplicaItems.sessionId, r.session.id), eq(asReplicaItems.kind, 'user_message')))
    .orderBy(desc(asReplicaItems.id))
    .limit(1)
    .get();
  return (
    (input?.origin === 'usage_limit_auto' || input?.origin === 'usage_limit_manual') &&
    input.data.kind === 'user_message' &&
    input.data.delivery === 'failed'
  );
}

/**
 * The start found no directory where the issue's worktree is, which git has seen gone (B8b 决定 26 A): the old
 * preflight's refusal, the user resumes once it is back (resume_needed, note worktree_missing, the worktree's text).
 * The text; null when it is another failure.
 */
function goneWorktree(r: Reaction, event: RecoveryFailedEvent): string | null {
  if (event.error?.code !== 'path_not_found') return null;
  const row = r.tx.select().from(issueWorktrees).where(eq(issueWorktrees.issueId, r.session.issueId)).get();
  if (!row || row.path !== r.session.cwd || worktreeState(row, false) !== 'missing') return null;
  return worktreeMissing(row).message;
}

/** The interruption's line says why it was not resumed; its id, none when there is no line. */
export function noteOnInterruption(r: Reaction, note: string): string | undefined {
  const activity = latestActivity(r.tx, r.session.id, 'session_interrupted');
  if (!activity) return undefined;
  // An interruption from before the session's last start is not this one's (审阅组 5 S1).
  if (latestActivity(r.tx, r.session.id, ['session_interrupted', 'session_started'])?.id !== activity.id) return undefined;
  r.webEvents.push(...changeActivityData(r.tx, activity, { notResumed: note }, r.timestamp));
  return activity.id;
}

function setErrorText(r: Reaction, text: string): void {
  const issue = issueNow(r);
  updateRunError(r.tx, issue.id, text);
  issueChanged(r.tx, issue.id, r.timestamp, 'touched', 'defer');
}
