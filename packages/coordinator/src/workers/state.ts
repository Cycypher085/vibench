import {
  isClaudeApiResumeBlocked,
  type ManualReason,
  type PlanManualReason,
  type SessionState,
  type SessionError,
} from '@vibench/sessions';

/** cancelled and halted (issue-on-sessions.md 问题 2「policy」) never come to the Coordinator's sessions; read as no reason. */
function planReason(reason: ManualReason | null): PlanManualReason | null {
  return reason === 'cancelled' || reason === 'halted' ? null : reason;
}
export type WorkerStateFacts = Pick<
  SessionState,
  | 'status'
  | 'dead'
  | 'endReason'
  | 'lastEnd'
  | 'error'
  | 'endedAt'
  | 'recoveryFailed'
  | 'busySince'
  | 'quietSince'
  | 'recovering'
  | 'wait'
  | 'usage'
>;

type WorkerError = {
  kind: 'start_failed' | 'recovery_failed' | 'process_failed';
  error: SessionError | null;
  returnsOnMessage: boolean;
};
type WorkerWait =
  | { kind: 'device_offline' | 'claude_halted' }
  | {
      kind: 'usage_limit';
      continueAt: string | null;
      resetsAt: string | null;
      manual: boolean;
      /** A plan's reasons only: the Coordinator never makes its waits manual (no configure; afterHalt 'resume'). */
      manualReason: PlanManualReason | null;
    };
export type WorkerState =
  | { state: 'error'; since: string; reason: WorkerError }
  | { state: 'waiting_system'; since: string; reason: WorkerWait }
  /**
   * For the user: a Question asked for it is open, a file it submitted waits for their review, or they are
   * talking with it directly (conversation).
   */
  | { state: 'waiting_user'; since: string; waitingFor: 'question' | 'review' | 'conversation'; reason: null }
  | { state: 'working' | 'idle'; since: string; reason: null };

function idleSince(s: WorkerStateFacts, created: string): string {
  return s.quietSince ?? s.recoveryFailed?.at ?? s.endedAt ?? created;
}
export function workerState(s: WorkerStateFacts, created: string, failing = false): WorkerState {
  const recovery = s.recoveryFailed;
  const awaitingCredential =
    s.status === 'ended' &&
    !s.recovering &&
    recovery?.retryable === true &&
    isClaudeApiResumeBlocked(recovery.error?.code);
  if (s.dead || awaitingCredential) {
    return {
      state: 'error',
      since: recovery?.at ?? s.endedAt ?? created,
      reason: {
        kind: recovery ? 'recovery_failed' : 'start_failed',
        error: recovery ? recovery.error : s.error,
        returnsOnMessage: !failing,
      },
    };
  }
  if (s.status === 'ended' && s.endReason === 'failed' && s.lastEnd?.stopRequested === false && !s.recovering)
    return {
      state: 'error',
      since: s.endedAt ?? created,
      reason: { kind: 'process_failed', error: s.error, returnsOnMessage: !failing },
    };
  if (failing)
    return {
      state: 'error',
      since: recovery?.at ?? s.endedAt ?? created,
      reason: {
        kind: recovery ? 'recovery_failed' : 'process_failed',
        error: recovery?.error ?? s.error,
        returnsOnMessage: false,
      },
    };
  if (s.wait) {
    const { kind, since, until, manual, manualReason } = s.wait;
    const reason: WorkerWait =
      kind === 'usage_limit'
        ? { kind, continueAt: s.usage?.continueAt ?? until, resetsAt: s.usage?.resetsAt ?? null, manual, manualReason: planReason(manualReason) }
        : { kind };
    return { state: 'waiting_system', since, reason };
  }
  if (s.busySince !== null || s.recovering || s.status === 'starting')
    return { state: 'working', since: s.busySince ?? s.endedAt ?? created, reason: null };
  return { state: 'idle', since: idleSince(s, created), reason: null };
}
