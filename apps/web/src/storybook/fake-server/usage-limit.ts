import type { ApiClient } from '@/lib/api/client.ts';
import type { Issue, Session, StartResult, TurnEndItem, UsageLimitView } from '@/lib/api/types.ts';
import { attend, clearInput, record } from './activities.ts';
import { checkNewest, launch, ready, reply } from './sessions.ts';
import { apiError, isAlive, type Stage } from './stage.ts';
import { checkUnended } from './workbench.ts';
import { providerFailure } from './claude-api.ts';
import { composeReply } from '@vibench/prompts';

/** What 继续 sends Claude (the server's words). */
const USAGE_LIMIT_CONTINUE_PROMPT = composeReply({ kind: 'usage_limit_continue' });

// Waiting for Claude's usage limit, as kb/docs/server-api.md「额度用完之后」 has it: claude's turn that
// ends on the limit puts the issue in usage_limited with a wait on the session, 继续 sends Claude
// Code's continue message now (to the process, or with a resume), 取消自动继续 turns off the continue
// set for the reset time. What the server does on its own is not played: the 30 s check that
// continues at continueAt, the random delay (here always 60 s after the reset), waiting again after
// an automatic continue hit the limit (rearm_cap), the guard turning a wait to halted. A story that
// needs one of those writes it into its world.

const HORIZON_MS = 24 * 3600_000;
const DELAY_MS = 60_000;

/** Start-like errors the server finds before it claims the wait (the resume's preflight): nothing changes. */
const PREFLIGHT = [
  'dispatcher_offline',
  'agent_not_found',
  'agent_not_authenticated',
  'unsupported_agent_version',
  'model_unavailable',
  'effort_unsupported',
  'capability_unavailable',
  'claude_api_key_missing',
  'claude_api_transport_unprotected',
];

export function usageLimitCalls(stage: Stage): Pick<ApiClient, 'continueSession' | 'cancelAutoContinue'> {
  return {
    continueSession: (sessionId) => {
      stage.continues.push(sessionId);
      return continueSession(stage, sessionId);
    },
    cancelAutoContinue: (sessionId) => {
      stage.autoContinueCancels.push(sessionId);
      return stage.answer('cancelAutoContinue', () => cancelAutoContinue(stage, sessionId));
    },
  };
}

/** claude's turn ended on the usage limit: the issue waits for it, and the user is needed. */
export function usageLimitHit(stage: Stage, session: Session, issue: Issue, turn: TurnEndItem): void {
  const text = turn.errorText || turn.subtype || '额度用完了';
  stage.setSession(session, { busy: false, usageLimit: planWait(stage, turn.limit) });
  stage.setIssue(issue, { run: { status: 'usage_limited', errorText: text } });
  const wait = session.usageLimit!;
  const activity = record(
    stage,
    issue.id,
    'usage_limit',
    {
      text,
      resetsAt: wait.resetsAt,
      window: wait.window,
      continueAt: wait.continueAt,
      manualReason: wait.manualReason,
    },
    session.id,
    turn.id,
  );
  attend(stage, issue, 'usage_limit', activity);
}

/** The server's planWait for a first wait: 60 s after a reset within 24 hours, at least a minute from now. */
function planWait(stage: Stage, limit: TurnEndItem['limit']): UsageLimitView {
  const now = Date.now();
  const resetsAt = limit?.resetsAt ?? null;
  const base = { phase: 'waiting', hitAt: stage.now(), resetsAt, window: limit?.window ?? null } as const;
  if (resetsAt === null) return { ...base, continueAt: null, manualReason: 'reset_unknown' };
  if (Date.parse(resetsAt) - now > HORIZON_MS) return { ...base, continueAt: null, manualReason: 'beyond_horizon' };
  const continueAt = Math.max(Date.parse(resetsAt) + DELAY_MS, now + DELAY_MS);
  return { ...base, continueAt: new Date(continueAt).toISOString(), manualReason: null };
}

/**
 * 继续, in the server's order: the checks that change nothing first, then the wait is claimed (it
 * goes), then the message goes to the process or with a resume. `refuse` in `answers` is a check
 * that fails before the claim (offline, the guard); `fail` a send that fails after it, and a
 * startError outside PREFLIGHT a resume that fails after it: the issue turns to error then.
 */
async function continueSession(stage: Stage, sessionId: string): Promise<StartResult> {
  await stage.wait();
  const session = stage.session(sessionId);
  const issue = stage.issue(session.issueId);
  checkUnended(stage, issue.id);
  checkNewest(stage, session);
  if (session.usageLimit?.phase === 'continuing')
    throw apiError({ status: 409, code: 'continue_in_progress', message: '正在继续，请稍后' });
  if (issue.run.status !== 'usage_limited')
    throw apiError({ status: 409, code: 'not_usage_limited', message: '这个会话没有在等待额度' });
  if (session.status === 'starting')
    throw apiError({ status: 409, code: 'session_starting', message: '会话正在恢复，请稍后再试' });
  const resumes = !isAlive(session);
  if (resumes && !session.canResume)
    throw apiError({ status: 409, code: 'session_not_running', message: '会话不在运行，也不能恢复' });
  const refused = resumes ? providerFailure(stage, session, session.deviceId) : null;
  if (refused) return { issue: structuredClone(issue), startError: refused };
  const answer = stage.world.answers.continueSession;
  if (answer && 'hang' in answer) return new Promise(() => undefined);
  if (answer && 'fail' in answer && answer.fail.refused) throw apiError(answer.fail);
  const startError = answer && 'startError' in answer ? answer.startError : null;
  if (startError && PREFLIGHT.includes(startError.code)) return { issue: structuredClone(issue), startError };

  stage.setSession(session, { usageLimit: null });
  if (resumes && startError) {
    failContinue(stage, session, startError.detail ?? startError.message);
    return { issue: structuredClone(issue), startError };
  }
  if (resumes) {
    launch(stage, issue);
    stage.laterFor(session.id, 600, () => ready(stage, session, { resumed: true, busy: true }));
  }
  const message = stage.addItem(sessionId, {
    kind: 'user_message',
    seq: null,
    text: USAGE_LIMIT_CONTINUE_PROMPT,
    delivery: 'pending',
    origin: 'usage_limit_manual',
  });
  record(stage, issue.id, 'usage_limit_continued', { by: 'manual', resumed: resumes }, session.id, message.id);
  if (answer && 'fail' in answer) {
    stage.updateItem(message, { delivery: 'failed', error: answer.fail.detail ?? answer.fail.message });
    failContinue(stage, session, answer.fail.detail ?? answer.fail.message);
    throw apiError(answer.fail);
  }
  stage.received.push(USAGE_LIMIT_CONTINUE_PROMPT);
  stage.laterFor(session.id, resumes ? 700 : 300, () => {
    stage.updateItem(message, { delivery: 'delivered' });
    if (!resumes) stage.setSession(session, { busy: true });
    if (issue.run.status === 'usage_limited')
      stage.setIssue(issue, {
        board: { categoryId: stage.firstCategory(issue.projectId, 'in_progress').id },
        run: { status: 'running', errorText: null, ...(session.source !== 'merge' && { toMergeAt: null }) },
      });
    clearInput(stage, session.id, 'continue', message.id);
  });
  stage.laterFor(session.id, resumes ? 900 : 500, () => reply(stage, session));
  return { issue: structuredClone(issue), startError: null };
}

/** A continue failed once the wait was claimed: the issue is in error with the raw text; no retry. */
function failContinue(stage: Stage, session: Session, text: string): void {
  const issue = stage.issue(session.issueId);
  stage.setIssue(issue, { run: { status: 'error', errorText: text } });
  const activity = record(stage, issue.id, 'error', { text }, session.id);
  attend(stage, issue, 'error', activity);
}

/** Turns off the continue set for the reset time; only a wait that has one can lose it. */
function cancelAutoContinue(stage: Stage, sessionId: string): Issue {
  const session = stage.session(sessionId);
  const issue = stage.issue(session.issueId);
  checkUnended(stage, issue.id);
  checkNewest(stage, session);
  const wait = session.usageLimit;
  if (!wait || wait.phase !== 'waiting' || wait.continueAt === null)
    throw apiError({ status: 409, code: 'no_auto_continue', message: '没有排定的自动继续' });
  stage.setSession(session, { usageLimit: { ...wait, continueAt: null, manualReason: 'cancelled' } });
  stage.setIssue(issue, {});
  record(stage, issue.id, 'usage_limit_auto_cancelled', {}, session.id);
  return issue;
}
