import type { Issue, Session } from './api/types.ts';
import { editableDraft } from './workflow-state.ts';
import { worktreeFault } from './worktree.ts';

export interface IssueActions {
  /** Start a draft. */
  start: boolean;
  /** Start again from the beginning, with the same text. */
  retry: boolean;
  /**
   * Write to the agent. With the process gone but resumable (canResume) the message goes along with a
   * resume, which brings the session back: there is no resume without words (决定 24).
   */
  send: boolean;
  compact: boolean;
  interrupt: boolean;
  /**
   * Waiting for Claude's usage limit: send Claude Code's continue message now, to the process or
   * with a resume. Offered while the issue waits, even before the reset; the desk disables it while
   * a continue is on its way (usageLimit.phase continuing, the session starting).
   */
  continue: boolean;
  /** Turn off the continue the server has set for the reset time. It cannot be turned on again. */
  cancelAutoContinue: boolean;
}

const ALIVE = new Set(['starting', 'running']);

export type RemovalState = { disabled: false } | { disabled: true; reason: string };

// Each reason says what has to happen before deleting: the session card shows it only once the
// user presses the dimmed button, and the issue menu under 清空会话.
function sessionRemovalState(session: Session): RemovalState {
  if (session.status === 'starting') return { disabled: true, reason: '会话正在启动，启动好了才能删除' };
  if (session.busy) return { disabled: true, reason: 'Agent 正在工作，打断后才能删除' };
  if (session.usageLimit?.phase === 'continuing' || session.usageLimit?.continueAt)
    return { disabled: true, reason: '额度自动继续中，取消自动继续后才能删除' };
  return { disabled: false };
}

export function deleteState(issue: Issue, session: Session): RemovalState {
  if (issue.run.status === 'done' || issue.run.status === 'cancelled')
    return { disabled: true, reason: issue.state === 'open' ? '先重开执行才能删除' : 'Issue 已结束，重新打开后才能删除' };
  if (issue.run.session?.id !== session.id)
    return { disabled: true, reason: '只能从最新的会话往回删，先删除后面的会话' };
  return sessionRemovalState(session);
}

export function clearState(issue: Issue): RemovalState {
  if (issue.run.status === 'done' || issue.run.status === 'cancelled')
    return { disabled: true, reason: issue.state === 'open' ? '先重开执行才能删除' : 'Issue 已结束，重新打开后才能删除' };
  for (const session of issueSessions(issue)) {
    const state = sessionRemovalState(session);
    if (state.disabled) return state;
  }
  return { disabled: false };
}

/**
 * Every session of the issue, oldest first, ending with `issue.session`, the newest: the main
 * session, the only one the issue's state follows. Executing a plan starts a new session.
 */
export function issueSessions(issue: Issue): Session[] {
  const { session } = issue.run;
  if (!session) return [];
  return [...issue.run.sessions.filter((held) => held.id !== session.id), session];
}

/** The process of the session is there. Unknown states count as not alive. */
export function isAlive(session: Session): boolean {
  return ALIVE.has(session.status);
}

/**
 * The agent is at work on the issue: a turn is in progress (waiting on a question or a plan included,
 * as the server counts it) or a background task runs. Ending the issue then stops it mid-way, so
 * the user confirms first.
 */
export function agentWorking(issue: Issue): boolean {
  const { session } = issue.run;
  return session !== null && isAlive(session) && session.busy;
}

/**
 * The agent is at work on the issue now: its main session is in a turn and not waiting on the user.
 * A question still asking takes up the turn, as the server counts it, but while it waits for the
 * answer the issue is not at work.
 */
export function atWork(issue: Issue): boolean {
  return agentWorking(issue) && !issue.run.session?.waitingForUser;
}

/**
 * 暂停连接: interrupted with its dispatcher while the agent was not at work, the server keeps it
 * paused until the user's next answer, review or message, which resumes it (server-api
 * 「Dispatcher 重启之后」).
 */
export function isPaused(session: Session): boolean {
  return session.status === 'interrupted' && session.paused;
}

/**
 * What the issue page offers, following kb/docs/server-api.md. Sending and interrupting depend on
 * the session, not on the issue's status: an issue in error can still have a live process (claude
 * not logged in), and a running issue can be idle. An issue in error, or waiting for the usage
 * limit, can always be retried; the server stops a live process first. A process that is gone but
 * can be resumed (canResume, paused or not) is sent to as a live one is: the message resumes it, and
 * there is no resume on its own. Continuing after the usage limit needs the process or a
 * context to resume ("额度用完之后"); without either only a retry is left.
 *
 * `session` is the one the user writes to, the main session unless the Workbench's session pane
 * shows an older one. An older session is sent to and interrupted as the main one is, but
 * what concerns the issue (start, retry, continuing after the usage limit) is the main session's
 * alone (server-api「主会话与旧会话」).
 *
 * While the worktree directory is missing the server refuses writing, resuming, retrying and
 * continuing (409 worktree_missing) until git sees it again; interrupting stays.
 *
 * A session that can only be read (`readOnly`, from before the upgrade or gone from its device) takes
 * nothing: the server answers 409 session_read_only. Retrying stays: it opens a new session.
 */
export function availableActions(issue: Issue, session: Session | null = issue.run.session): IssueActions {
  if (issue.run.status === 'done' || issue.run.status === 'cancelled')
    return {
      start: false,
      retry: false,
      send: false,
      compact: false,
      interrupt: false,
      continue: false,
      cancelAutoContinue: false,
    };
  const main = session === issue.run.session || session?.id === issue.run.session?.id;
  const writable = session?.readOnly == null;
  const alive = session !== null && writable && isAlive(session);
  // A gone session that can be resumed (paused or not) takes a message as a live one does: it goes along with the resume.
  const resumable = session !== null && writable && !isAlive(session) && session.canResume;
  const limited = main && issue.run.status === 'usage_limited' && session !== null;
  const wait = session?.usageLimit;
  const usable = worktreeFault(issue) === undefined;
  return {
    start: main && editableDraft(issue),
    retry: usable && main && (issue.run.status === 'error' || issue.run.status === 'usage_limited'),
    compact: usable && session !== null && canCompactSession(session),
    send: usable && (alive || resumable),
    interrupt: alive && session.busy,
    continue: usable && writable && limited && (alive || session?.canResume === true),
    cancelAutoContinue: writable && limited && wait?.phase === 'waiting' && wait.continueAt !== null,
  };
}

/**
 * Where the composer was, for a session that can only be read: why, that its record is all there, and
 * what to press to go on: 新建会话 at the end of the issue's session list (`composer`), or the
 * button beside the words (`task`, 待你处理). An issue in error retries into a new session too;
 * an ended one is reopened first. undefined for a session that takes input.
 */
export function readOnlyNote(issue: Issue, session: Session, where: 'composer' | 'task'): string | undefined {
  if (session.readOnly == null) return undefined;
  const why =
    session.readOnly === 'legacy'
      ? '这条会话建于 Vibench 升级前，不能再发消息或恢复，记录仍可查看。'
      : session.readOnly === 'dead'
        ? '设备上已没有这条会话，不能再发消息或恢复，记录仍可查看。'
        : '这条会话不能再发消息或恢复，记录仍可查看。';
  const retry = availableActions(issue, session).retry;
  const next =
    issue.run.status === 'done' || issue.run.status === 'cancelled'
      ? issue.state === 'open' ? '要接着做，先点「重开执行」，再在会话列表点「新建会话」。' : '要接着做，先重新打开 Issue，再在会话列表点「新建会话」。'
      : where === 'task'
        ? retry
          ? '要接着做，点「从头重试」或「新建会话」。'
          : '要接着做，点「新建会话」。'
        : retry
          ? '要接着做，点下面的「从头重试」，或在 Issue 的会话列表点「新建会话」。'
          : '要接着做，在 Issue 的会话列表点「新建会话」。';
  return `${why}${next}`;
}

/**
 * A question or request still waiting in a session that can only be read: nothing can answer it any
 * more (409 session_read_only), so its card says why instead of offering the form or the buttons. How
 * to go on is said where the composer was and in 待你处理 (readOnlyNote). undefined for a session
 * that takes input.
 */
export function readOnlyRequestNote(
  readOnly: Session['readOnly'],
  what: 'question' | 'permission' | 'request',
): string | undefined {
  if (readOnly == null) return undefined;
  const why =
    readOnly === 'legacy'
      ? '这条会话建于 Vibench 升级前'
      : readOnly === 'dead'
        ? '设备上已没有这条会话'
        : '这条会话只能查看';
  const refused =
    what === 'question' ? '这个提问不能再回答' : what === 'permission' ? '这个请求不能再允许或拒绝' : '这个请求不能再回答';
  return `${why}，${refused}。`;
}

/** While the context is compacted by hand nothing is taken (409 session_compacting): why 发送 is off. */
export function compactingHint(session: Session): string | undefined {
  return session.compaction ? '压缩完成后才能发送，输入的内容会保留。' : undefined;
}

export function canCompactSession(session: Session): boolean {
  return session.source !== 'summary' && session.source !== 'report' && !session.compaction && session.readOnly == null &&
    !session.usageLimit && !session.waitingForUser &&
    ((isPaused(session) && session.canResume) || (session.status === 'running' && !session.busy));
}

export type Activity = 'starting' | 'working' | 'idle' | 'stopped' | 'unknown';

/** Whether claude is working, waiting for the user, or gone. */
export function sessionActivity(session: Session): Activity {
  switch (session.status) {
    case 'starting':
      return 'starting';
    case 'running':
      return session.busy ? 'working' : 'idle';
    case 'interrupted':
    case 'ended':
    case 'failed':
      return 'stopped';
    default:
      return 'unknown';
  }
}
