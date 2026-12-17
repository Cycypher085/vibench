import { AppError } from '../../errors.ts';

/**
 * What a command the user started acts on, while it is under way, on the device engine (the old module's
 * sessions/in-flight.ts, the same keys and refusals). A second command for the same thing is refused meanwhile.
 *
 * - The start of an issue, a merge, a rebase, a new session, a follow-up: from the first check until the outcome
 *   (or the wait's end, issue-sessions/wait.ts) is written down. A second one is refused with issue_not_startable.
 * - The answer to a request: from after the request is found pending until the answer is written (the device takes
 *   it from there). A second one is refused with request_not_pending; the session's own input meanwhile with
 *   answer_submitting.
 * - The decision on a version of a plan (revise, execute): sending and executing the same version exclude each
 *   other, refused with version_not_pending.
 * - continue: continuing after the usage limit.
 *
 * Held in memory by the one IssueSessionService. After a server restart nothing is under way: what was is in the
 * proxy's commands, which go when the device is there.
 */
export type InFlightKey =
  | { kind: 'continue'; sessionId: string }
  | { kind: 'lifecycle'; issueId: string }
  | { kind: 'start'; issueId: string }
  | { kind: 'answer' | 'permission'; sessionId: string; requestId: string }
  | { kind: 'version'; versionId: string };

export class InFlight {
  private readonly held = new Set<string>();

  /** Refuses while a command holds the key, the way a second such command is refused. */
  requireFree(key: InFlightKey): void {
    if (this.held.has(id(key))) throw busy(key);
  }

  isHeld(key: InFlightKey): boolean {
    return this.held.has(id(key));
  }

  /** Refuses input of the session's own while a permission decision is being written. */
  requireNoAnswerIn(sessionId: string): void {
    const answers = id({ kind: 'permission', sessionId, requestId: '' });
    if ([...this.held].some((key) => key.startsWith(answers))) throw answerSubmitting();
  }

  /** Does work holding the key, unless another command holds it; released once work has settled. */
  async run<T>(key: InFlightKey, work: () => Promise<T>): Promise<T> {
    this.requireFree(key);
    const held = id(key);
    this.held.add(held);
    try {
      return await work();
    } finally {
      this.held.delete(held);
    }
  }
}

function id(key: InFlightKey): string {
  switch (key.kind) {
    case 'continue':
      return `continue ${key.sessionId}`;
    case 'lifecycle':
      return `lifecycle ${key.issueId}`;
    case 'start':
      return `start ${key.issueId}`;
    case 'permission':
    case 'answer':
      return `${key.kind} ${key.sessionId} ${key.requestId}`;
    case 'version':
      return `version ${key.versionId}`;
  }
}

function notPending(): AppError {
  return new AppError(409, 'request_not_pending', '这个请求已经回答过、已经作废，或者正在提交回答');
}

function versionNotPending(): AppError {
  return new AppError(409, 'version_not_pending', '这一版 plan 已经发回、已经执行、已经作废，或者正在发送、正在执行');
}

function answerSubmitting(): AppError {
  return new AppError(409, 'answer_submitting', '正在提交对提问的回答，请稍后再试');
}

function busy(key: InFlightKey): AppError {
  switch (key.kind) {
    case 'continue':
      return new AppError(409, 'continue_in_progress', '正在继续，请稍后');
    case 'lifecycle':
      return new AppError(409, 'issue_lifecycle_busy', '正在结束或重新打开 Issue，请稍后');
    case 'start':
      return new AppError(409, 'issue_not_startable', '正在启动，请稍后');
    case 'permission':
    case 'answer':
      return notPending();
    case 'version':
      return versionNotPending();
  }
}
