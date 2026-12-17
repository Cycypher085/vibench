import type { ActivityDataByKind, ActivityKind, AttentionReason, Issue, IssueActivity, Item, RequestItem, Session, TurnEndItem, UserMessageItem } from '@/lib/api/types.ts';
import { endsBlock } from '@/lib/timeline.ts';
import { replyBefore } from '@/lib/workbench-view.ts';
import { planTitle } from '@/lib/plan-review.ts';
import { afterIdleTurn, reportTurn, requestAfterEnd, requestAfterTurn, voidAfter } from './submissions.ts';
import type { Stage } from './stage.ts';
import { usageLimitHit } from './usage-limit.ts';
import type { HeldVersion } from './world.ts';

export function record<K extends ActivityKind>(
  stage: Stage,
  issueId: string,
  kind: K,
  data: ActivityDataByKind[K],
  sessionId: string | null = null,
  sessionItemId: number | null = null,
  now = stage.now(),
): IssueActivity {
  const activity: IssueActivity = {
    id: `act_${stage.newId()}`,
    issueId,
    kind,
    data,
    sessionId,
    sessionItemId,
    attention: null,
    createdAt: now,
    updatedAt: now,
  };
  (stage.world.activities ??= []).push(activity);
  // These kinds are pushed by their source projection below, once their full subject is attached.
  if (!['question', 'plan_version', 'user_message'].includes(kind)) stage.setActivity(activity);
  return activity;
}

export function ended(issue: Issue): boolean { return issue.run.status === 'done' || issue.run.status === 'cancelled'; }

export function clearAttention(stage: Stage, issue: Issue, outcome: 'handled' | 'shelved' = 'handled', removeShelf = true): void {
  for (const activity of stage.world.activities ?? []) {
    if (activity.issueId === issue.id && activity.attention?.until === null) {
      activity.attention.until = stage.now(); activity.attention.outcome = outcome; stage.setActivity(activity);
    }
  }
  if (issue.run.attention || (removeShelf && issue.run.shelf)) stage.setIssue(issue, { run: { attention: null, ...(removeShelf ? { shelf: null } : {}) } });
}

const priority: Record<string, number> = {
  question: 3, plan: 2, error: 1, usage_limit: 1, turn_end: 0, interrupted: 0, resume_needed: 0, reopened: 0,
  verification_passed: 1, verification_failed: 1, verification_missing: 1, review_missing: 0,
  merge_ready: 1, merge_incomplete: 1, merge_verification_failed: 1, merge_needs_user: 1,
};
const clearActions: Record<string, string[]> = {
  question: ['answer'], plan: ['revise', 'execute'], error: ['retry', 'resume', 'message'],
  usage_limit: ['continue', 'message', 'retry', 'resume'],
  turn_end: ['message'], interrupted: ['message', 'resume'], resume_needed: ['resume'], reopened: ['message', 'resume'],
  // A new session (or a merge) clears any of them, as clearAttention there does.
  verification_passed: ['message'], verification_failed: ['message'], verification_missing: ['message'], review_missing: ['message'],
  merge_ready: ['message', 'resume'], merge_incomplete: ['message'], merge_verification_failed: ['message'], merge_needs_user: ['message'],
};

/** A delivered input may only handle its own wait, in the newest session. */
export function clearInput(stage: Stage, sessionId: string, action: string, itemId?: number): void {
  const issue = stage.issue(stage.session(sessionId).issueId);
  if (issue.run.session?.id !== sessionId || ended(issue)) return;
  if (itemId !== undefined && stage.items(sessionId).some(i => i.id > itemId && ['turn_end', 'session_ended', 'session_interrupted'].includes(i.kind))) return;
  if (!issue.run.attention || clearActions[issue.run.attention.reason]?.includes(action)) clearAttention(stage, issue);
  else if (issue.run.shelf) stage.setIssue(issue, { run: { shelf: null } });
}

/**
 * The issue waits on the user for `reason`, as the server's raiseAttention: `reportId`, the report
 * that raised it, goes with the reason (null when no report did); the same reason raised by another
 * report changes only the report.
 */
export function attend(stage: Stage, issue: Issue, reason: AttentionReason, activity?: IssueActivity, note: string | null = null, reportId: string | null = null): void {
  if (ended(issue) || issue.run.status === 'draft' || issue.run.status === 'waiting') return;
  const session = issue.run.session;
  if ((session && stage.world.sessionWork?.[session.id]?.backgroundTasks) || (session?.busy && !session.waitingForUser)) return;
  const old = issue.run.attention;
  if (old && old.reason === reason) {
    if (old.reportId !== reportId) stage.setIssue(issue, { run: { attention: { ...old, reportId } } });
    return;
  }
  const stillApplies = old?.reason === 'question' || old?.reason === 'plan' ? session?.waitingForUser === old.reason
    : old?.reason === 'error' ? issue.run.status === 'error'
    : old?.reason === 'usage_limit' ? issue.run.status === 'usage_limited'
    : old?.reason === 'verification_passed' ? issue.run.status === 'pending_acceptance'
    : old?.reason.startsWith('merge_') ? issue.run.status === 'pending_merge' : true;
  if (old && stillApplies && (priority[old.reason] ?? 0) >= priority[reason]!) return;
  if (old) { stage.setIssue(issue, { run: { attention: { ...old, reason, note, reportId } } }); return; }
  const since = activity?.createdAt ?? stage.now();
  stage.setIssue(issue, { run: { attention: { reason, since, note, reportId }, shelf: null } });
  if (activity) { activity.attention = { since, until: null, outcome: null }; stage.setActivity(activity); }
}

export function sessionChanged(stage: Stage, session: Session, previous: Session): void {
  requestAfterEnd(stage, session, previous);
  const issue = stage.issue(session.issueId);
  if (issue.run.session?.id !== session.id || ended(issue)) return;
  if (session.busy && !session.waitingForUser) {
    if (!previous.busy || previous.waitingForUser) clearAttention(stage, issue, 'handled', false);
    return;
  }
  if (session.status === 'failed' && previous.status !== 'failed') {
    const activity = record(stage, issue.id, 'error', { text: session.errorDetail ?? session.errorMessage ?? '会话失败' }, session.id);
    attend(stage, issue, 'error', activity);
  } else if (session.status === 'interrupted' && previous.status !== 'interrupted') {
    const activity = record(stage, issue.id, 'session_interrupted', { notResumed: 'session_lost' }, session.id);
    attend(stage, issue, 'resume_needed', activity, 'session_lost');
  }
}

export function itemAdded(stage: Stage, item: Item): void {
  voidAfter(stage, item);
  const session = stage.session(item.sessionId);
  const issue = stage.issue(session.issueId);
  if (ended(issue)) return;
  const current = issue.run.session?.id === session.id;
  if (item.kind === 'user_message') {
    const message = item as UserMessageItem;
    // Startup/resume/execution inputs and Server-composed messages are attached to their decisions.
    if (message.origin || session.status === 'starting') return;
    const a = record(stage, issue.id, 'user_message', { excerpt: message.text.slice(0, 300), length: message.text.length }, session.id, item.id);
    a.subject = { delivery: message.delivery }; stage.setActivity(a);
  } else if (item.kind === 'request') {
    const req = item as RequestItem;
    if (req.request.kind === 'question') {
      const a = record(stage, issue.id, 'question', { requestId: req.requestId, count: req.request.questions?.length ?? 0 }, session.id, item.id);
      updateSubject(stage, a, req);
      if (current && req.state === 'pending' && (req.request.questions?.some(q => q.isBlocking) ?? true)) attend(stage, issue, 'question', a);
    } else if (req.issueItemVersionId) {
      const version = stage.world.issueItems.flatMap(i => i.versions).find(v => v.id === req.issueItemVersionId)!;
      const a = record(stage, issue.id, 'plan_version', { versionId: version.id, itemId: version.issueItemId, version: version.version, title: planTitle(version.content) ?? null }, session.id, item.id);
      versionChanged(stage, version);
      if (current && req.state === 'pending') attend(stage, issue, 'plan', a);
    } else if (current && req.state === 'pending' && req.request.kind === 'plan') {
      attend(stage, issue, 'plan');
    }
  } else if (item.kind === 'interrupt') {
    record(stage, issue.id, 'interrupt', {}, session.id, item.id);
  } else if (item.kind === 'turn_end') {
    const turn = item as TurnEndItem;
    if (current && turn.outcome === 'error') {
      const text = turn.errorText || turn.subtype || '回合失败';
      stage.setSession(session, { busy: false });
      stage.setIssue(issue, { run: { status: 'error', errorText: text } });
      const a = record(stage, issue.id, 'error', { text }, session.id, item.id);
      attend(stage, issue, 'error', a);
    }
    if (current && turn.outcome === 'usage_limit') usageLimitHit(stage, session, issue, turn);
    if (turn.outcome === 'completed') {
      const before = stage.items(session.id).filter(i => i.id < item.id);
      const previousEnd = before.findLastIndex(i => endsBlock(i) || (i.kind === 'request' && (i as RequestItem).request.kind === 'question'));
      const text = before.slice(previousEnd + 1).findLast(i => i.kind === 'assistant_text');
      let activity: IssueActivity | undefined;
      if (text) {
        const full = String((text as { text: string }).text);
        activity = record(stage, issue.id, 'agent_reply', { excerpt: full.slice(0, 300), length: full.length }, session.id, text.id);
      }
      if (current) {
        // What the session submitted in the turn, handed in as one report: the attention it raises names it.
        const reportId = reportTurn(stage, session);
        // The session flag is lowered immediately after the turn_end item is recorded.
        const wasBusy = session.busy; session.busy = false;
        // A verification session's verdict takes effect when its turn ends, instead of turn_end; a
        // Code Review without its report waits on the user; a session that asked waits for its follow-up.
        const pending = pendingReason(session);
        const after = pending ? undefined : afterIdleTurn(stage, session, issue, activity);
        if (after !== 'wait')
          attend(stage, issue, pending ?? after?.reason ?? 'turn_end', after ? after.activity : activity, null, pending ? null : reportId);
        session.busy = wasBusy;
      }
    }
    // A turn over, however it ended: the next one reports only what it submits itself.
    delete stage.world.turnReport?.[session.id];
    requestAfterTurn(stage, session, turn);
  }
}

function pendingReason(session: Session): AttentionReason | undefined {
  return session.waitingForUser === 'question' ? 'question' : session.waitingForUser === 'plan' ? 'plan' : undefined;
}

export function itemChanged(stage: Stage, item: Item): void {
  const issue = stage.issue(stage.session(item.sessionId).issueId);
  for (const a of stage.world.activities ?? []) if (a.sessionItemId === item.id) updateSubject(stage, a, item);
  if (item.kind === 'request' && (item as RequestItem).state === 'answered') {
    const req = item as RequestItem;
    const version = stage.world.issueItems.flatMap(i => i.versions).find(v => v.id === req.issueItemVersionId);
    clearInput(stage, item.sessionId, req.request.kind === 'question' ? 'answer' : version?.decision === 'execute' ? 'execute' : 'revise', item.id);
  }
  if (item.kind === 'user_message' && (item as UserMessageItem).delivery === 'delivered' && !(item as UserMessageItem).origin) clearInput(stage, item.sessionId, 'message', item.id);
}

function updateSubject(stage: Stage, activity: IssueActivity, item: Item): void {
  if (activity.kind === 'question') {
    const req = item as RequestItem;
    if (req.request.kind !== 'question') return;
    const reply = replyBefore(stage.items(item.sessionId), req.requestId);
    activity.subject = { state: req.state,
      ...(reply && { reply: { itemId: reply.id, excerpt: reply.text.slice(0, 300), length: reply.text.length } }),
      questions: (req.request.questions ?? []).map(question => ({ question, ...(req.answer?.answers.find(a => a.question === question.id) ? { answer: req.answer.answers.find(a => a.question === question.id)! } : {}) })), ...(req.answer?.comment ? { comment: req.answer.comment } : {}), viaMessage: Boolean(req.detached && stage.items(item.sessionId).some(i => i.kind === 'user_message' && (i as UserMessageItem).origin === 'question_answer')) };
  } else if (activity.kind === 'user_message') activity.subject = { delivery: (item as UserMessageItem).delivery };
  else if (activity.kind === 'interrupt' && 'error' in item) activity.data = { error: item.error };
  stage.setActivity(activity);
}

export function versionChanged(stage: Stage, version: HeldVersion): void {
  for (const a of stage.world.activities ?? []) if (a.kind === 'plan_version' && a.data.versionId === version.id) {
    a.subject = { state: stage.stateOf(version), annotationCount: version.annotations.length, ...(version.comment === undefined ? {} : { comment: version.comment }) };
    stage.setActivity(a);
  }
}
