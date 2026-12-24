import { switchBlock } from '@/lib/main-branch.ts';
import { providerOf } from '@/lib/claude-provider.ts';
import { providerFailure } from './claude-api.ts';
import { FAULT_TEXT, worktreeFault } from '@/lib/worktree.ts';
import { CATALOG, type MergeInput, type RebaseInput, composeLaunch } from '@vibench/prompts';
import type { ApiClient } from '@/lib/api/client.ts';
import type {
  EndIssueInput,
  Issue,
  IssueWorktree,
  MergeIssueInput,
  PromptSegment,
  RebaseIssueInput,
  Session,
  StartResult,
  WorktreeObservation,
  WorktreeState,
} from '@/lib/api/types.ts';
import { followUpSelection } from './submissions.ts';
import { clearAttention, ended, record } from './activities.ts';
import { agentBusy, endSession, ready, reply, resumable, settle } from './sessions.ts';
import { apiError, isAlive, openedOn, type Stage } from './stage.ts';
import { sessionRuntime } from './claude-runtime.ts';
import { checkUnended } from './workbench.ts';
import { checkNotQueued, placeCheck, queueUp } from './queue.ts';

// A worktree issue's worktree (worktree main plan, server-api.md「worktree Issue 的 worktree」): made
// at the issue's first start, looked at again on 刷新, fast-forwarded to its target or rebased by a
// rebase session while it has fallen behind (Issue #77), merged by a merge session, recycled once the
// issue ends and rebuilt when it is reopened or on the card. Recycling and rebuilding run after the
// call has answered, as the server's queue does, and push the issue when done. The server looks at
// the worktree after every turn as well; that is not played here: a story pushes what it found.

/** How long the master takes to recycle or rebuild a worktree. */
const QUEUE_MS = 400;

const DIRTY_FILES = ' M src/routes/login.ts\n?? src/routes/login.test.ts';

export function worktreeCalls(
  stage: Stage,
): Pick<
  ApiClient,
  | 'switchToWorktree'
  | 'mergePreview'
  | 'mergeIssue'
  | 'rebasePreview'
  | 'rebaseIssue'
  | 'fastForwardWorktree'
  | 'refreshWorktree'
  | 'rebuildWorktree'
  | 'recycleWorktree'
> {
  return {
    switchToWorktree: (issueId, input = {}) =>
      stage.answer('switchToWorktree', () => switchWorktree(stage, stage.issue(issueId), input.acknowledgeDirty)),
    mergePreview: (issueId) =>
      stage.answer('mergePreview', () => {
        const issue = stage.issue(issueId);
        // Like the server (S2): only an issue without a worktree is refused. The Agent it suggests is
        // the issue's merge row: its own, the prompts page's default, the execution row.
        const worktree = held(issue);
        return {
          ...mergePrompt(stage, issue),
          variables: CATALOG.merge.variables,
          target: worktree.target,
          selection: followUpSelection(stage, issue, 'merge'),
        };
      }),
    mergeIssue: (issueId, input) => {
      return stage.answer('mergeIssue', () => merge(stage, stage.issue(issueId), input));
    },
    rebasePreview: (issueId) =>
      stage.answer('rebasePreview', () => {
        const issue = stage.issue(issueId);
        // The Agent it suggests is the merge row's, as the server does (no row of its own).
        const worktree = held(issue);
        return {
          ...rebasePrompt(stage, issue),
          variables: CATALOG.rebase.variables,
          target: worktree.target,
          selection: followUpSelection(stage, issue, 'merge'),
        };
      }),
    rebaseIssue: (issueId, input) => {
      stage.rebases.push({ issueId, input: structuredClone(input) });
      return stage.answer('rebaseIssue', () => rebase(stage, stage.issue(issueId), input));
    },
    fastForwardWorktree: (issueId) => {
      stage.worktreeCalls.push({ call: 'fast_forward', issueId });
      return stage.answer('fastForwardWorktree', () => fastForward(stage, stage.issue(issueId)));
    },
    refreshWorktree: (issueId) => {
      stage.worktreeCalls.push({ call: 'refresh', issueId });
      return stage.answer('refreshWorktree', () => {
        const issue = stage.issue(issueId);
        const worktree = held(issue);
        masterOnline(stage, issue);
        look(stage, issue, worktree);
        return issue;
      });
    },
    rebuildWorktree: (issueId) => {
      stage.worktreeCalls.push({ call: 'rebuild', issueId });
      return stage.answer('rebuildWorktree', () => {
        const issue = stage.issue(issueId);
        checkUnended(stage, issueId);
        held(issue);
        // Any session's agent at work, an older one's too: it may be working in the worktree (S2).
        if (stage.sessionsOf(issue).some((one) => agentBusy(stage, one)))
          throw apiError({ status: 409, code: 'worktree_busy', message: 'Agent 正在工作，等它停下来再重建' });
        masterOnline(stage, issue);
        queueRebuild(stage, issue);
        return issue;
      });
    },
    recycleWorktree: (issueId, input = {}) => {
      stage.worktreeCalls.push({ call: 'recycle', issueId, ...(input.force && { force: true }) });
      return stage.answer('recycleWorktree', () => {
        const issue = stage.issue(issueId);
        if (!ended(issue))
          throw apiError({ status: 409, code: 'issue_not_ended', message: '只有已结束的 Issue 可以回收 worktree' });
        const worktree = held(issue);
        if (worktree.state === 'recycled') return issue;
        masterOnline(stage, issue);
        queueRecycle(stage, issue, input.force === true);
        return issue;
      });
    },
  };
}

/** The server's rule (views.ts worktreeState): what an ended issue's worktree is, and an open one's. */
function stateOf(
  worktree: Pick<IssueWorktree, 'recycledAt' | 'observation' | 'problem'>,
  isEnded: boolean,
): WorktreeState {
  if (isEnded) {
    if (worktree.recycledAt !== null) return 'recycled';
    return worktree.problem?.action === 'recycle' ? 'recycle_failed' : 'recycling';
  }
  if (worktree.recycledAt !== null || worktree.observation?.exists === false) return 'missing';
  return 'active';
}

/** Changes the issue's worktree, works its state out again with the issue as it is, and pushes the issue. */
function setWorktree(stage: Stage, issue: Issue, changes: Partial<IssueWorktree>): void {
  const next = { ...issue.run.worktree!, ...changes };
  stage.setIssue(issue, { run: { worktree: { ...next, state: stateOf(next, ended(issue)) } } });
}

/** After the issue's status changed (ended, reopened): its worktree's state follows. */
export function restate(stage: Stage, issue: Issue): void {
  if (issue.run.worktree) setWorktree(stage, issue, {});
}

function held(issue: Issue): IssueWorktree {
  if (!issue.run.worktree) throw apiError({ status: 409, code: 'no_worktree', message: '这个 Issue 没有 worktree' });
  return issue.run.worktree;
}

function masterOnline(stage: Stage, issue: Issue): void {
  if (!stage.world.devices.find((device) => device.id === stage.project(issue.projectId).deviceId)?.online)
    throw apiError({ status: 503, code: 'dispatcher_offline', message: 'Dispatcher 不在线' });
}

/** The session is at work: a turn under way or a background task, as the server counts it. */
/**
 * Nothing goes on in a worktree whose directory is missing (S3, KI-118): no resume, plan executed,
 * message, answer or annotations. Simplified: every session of the issue counts as running in it.
 */
export function checkPresent(issue: Issue): void {
  const fault = worktreeFault(issue);
  if (fault) throw apiError({ status: 409, code: 'worktree_missing', message: FAULT_TEXT[fault] });
}

function look(stage: Stage, issue: Issue, worktree: IssueWorktree): void {
  const before = worktree.observation ?? fresh(worktree.baseCommit, worktree.createdAt);
  setWorktree(stage, issue, {
    observation: { ...before, checkedAt: stage.now() },
    problem: worktree.problem?.action === 'observe' ? null : worktree.problem,
  });
}

/** A worktree just made from `commit`: nothing of its own, nothing changed. */
function fresh(commit: string, at: string): Omit<WorktreeObservation, 'checkedAt'> & { checkedAt: string } {
  return {
    checkedAt: at,
    exists: true,
    branchExists: true,
    head: { commit, subject: 'Release 1.4', committedAt: at },
    mergeBase: commit,
    ahead: 0,
    behind: 0,
    dirty: 0,
    wouldConflict: false,
    integrated: true,
  };
}

// ---- making it, at the first start ----

/**
 * Where a worktree issue's session runs, made at its first start (S1): on the master, at
 * `<worktree_root>/<repo>/vibench-<issueId>`, branched off the branch the project directory is on,
 * and looked at once. An issue that has one already uses it, unless its directory is missing.
 */
export function placeWorktree(stage: Stage, issue: Issue, switching = false): StartResult['startError'] {
  if (issue.run.workspace !== 'worktree') return null;
  if (issue.run.worktree) {
    const fault = worktreeFault(issue);
    return fault ? { code: 'worktree_missing', message: FAULT_TEXT[fault] } : null;
  }
  if (issue.run.session && !switching) return null;
  const project = stage.project(issue.projectId);
  const at = stage.now();
  const baseCommit = '4f1c2a9e7b30d5c18a2e6f0b9c3d7e1a5b8c2f40';
  const repo = project.path.split('/').at(-1);
  const made: IssueWorktree = {
    path: `/Users/me/.vibench/worktrees/${repo}/${issue.run.taskBranch.split('/').at(-1)}`,
    branch: issue.run.taskBranch,
    target: project.currentBranch ?? 'main',
    baseCommit,
    deviceId: project.deviceId,
    createdAt: at,
    recycledAt: null,
    branchDeleted: null,
    preservedPath: null,
    observation: fresh(baseCommit, stage.now()),
    problem: null,
    state: 'active',
  };
  issue.run.worktree = made;
  return null;
}

// ---- merging ----

/** The worktree a merge starts in: the issue is open and its worktree is there. */
function mergeable(stage: Stage, issue: Issue): IssueWorktree {
  checkUnended(stage, issue.id);
  const worktree = held(issue);
  checkPresent(issue);
  return worktree;
}

/** Where claude keeps a session's transcript: its directory named after the session's cwd. */
export function transcriptPath(cwd: string, claudeSessionId: string): string {
  return `/Users/me/.claude/projects/${cwd.replace(/[^A-Za-z0-9-]/g, '-')}/${claudeSessionId}.jsonl`;
}

/**
 * Merging the issue's worktree now (the server's mergeInput): the current session's transcript is the
 * previous one; the user's own merge prompt (saved on the prompts page), or the default. An issue
 * without a worktree is refused (409 no_worktree). A merge session already started keeps what it was sent.
 */
export function mergeInput(stage: Stage, issue: Issue): MergeInput {
  const worktree = held(issue);
  const previous = issue.run.session?.agentSessionId;
  return {
    kind: 'merge',
    issue: {
      id: issue.id,
      number: issue.number,
      title: issue.title,
      description: issue.description,
      extraRequirements: issue.run.extraRequirements,
    },
    worktree: { path: worktree.path, branch: worktree.branch, target: worktree.target },
    projectPath: stage.project(issue.projectId).path,
    previousTranscript: previous ? transcriptPath(worktree.path, previous) : null,
    template: stage.world.prompts?.merge?.content,
  };
}

/** The merge prompt as the server renders it for the issue now, in pieces too: what the preview shows and the merge sends unchanged. */
function mergePrompt(stage: Stage, issue: Issue): { text: string; segments: PromptSegment[] } {
  const { text, segments } = composeLaunch({ message: mergeInput(stage, issue) });
  return { text, segments: segments ?? [] };
}

/** What a merge or rebase sends: the user's change of the prompt as written, marked edited when it differs. */
function firstMessage(rendered: string, prompt: string | undefined): { text: string; edited: boolean } {
  return prompt === undefined ? { text: rendered, edited: false } : { text: prompt, edited: prompt !== rendered };
}

/**
 * 合并 (worktree PRD「合并」): the current session stops, and a merge session (name and source merge) starts
 * in the worktree; its first message is the merge prompt, exactly as the preview showed it, marked
 * `origin: merge`. While the current session works the user confirms first (409 issue_busy). An issue
 * in To Merge keeps its marker: running, still in To Merge. What its merge turns come to (the
 * Reporter, git, the issue ending) is not played; a story sets the outcome it shows.
 */
function merge(stage: Stage, issue: Issue, input: MergeIssueInput): StartResult {
  const worktree = mergeable(stage, issue);
  const current = issue.run.session;
  if (!current)
    throw apiError({ status: 409, code: 'issue_not_mergeable', message: 'Issue 还没有启动过，没有可以合并的工作' });
  masterOnline(stage, issue);
  if (agentBusy(stage, current) && !input.interrupt)
    throw apiError({ status: 409, code: 'issue_busy', message: 'Agent 正在工作，确认后会先打断再合并' });
  checkNotQueued(issue);
  // The merge takes the project directory: others holding it, it queues when asked (fake-server/queue.ts).
  const blockers = placeCheck(stage, issue, input, true);
  if (blockers) {
    queueUp(stage, issue, 'merge', stage.project(issue.projectId).deviceId, blockers);
    return { issue: structuredClone(issue), startError: null };
  }
  // A start that fails (the answer's startError) still makes the merge session, as the server's launch.
  const answer = stage.world.answers.mergeIssue;
  return takeOver(stage, issue, worktree, input, {
    name: 'merge',
    title: `合并 ${worktree.branch} 到 ${worktree.target}`,
    ...firstMessage(mergePrompt(stage, issue).text, input.prompt),
    startError: answer && 'startError' in answer ? answer.startError : null,
  });
}

/**
 * The current session stops and a merge or rebase session (name, source and origin `kind.name`)
 * starts in the worktree, its first message `kind.text`; a failed start (`kind.startError`) still makes it.
 */
function takeOver(
  stage: Stage,
  issue: Issue,
  worktree: IssueWorktree,
  input: MergeIssueInput | RebaseIssueInput,
  kind: {
    name: 'merge' | 'rebase';
    title: string;
    text: string;
    edited: boolean;
    startError: StartResult['startError'];
  },
): StartResult {
  const current = issue.run.session;
  const { text, startError } = kind;
  const refused = providerFailure(stage, input, stage.project(issue.projectId).deviceId);
  if (refused) throw apiError({ status: 409, ...refused });
  if (current && isAlive(current)) {
    settle(stage, current.id);
    stage.addItem(current.id, { kind: 'session_ended', seq: current.lastSeq + 1, reason: 'stopped', exitCode: 0 });
    endSession(stage, current, {
      status: 'ended',
      endReason: 'stopped',
      exitCode: 0,
      canResume: resumable(current),
      usageLimit: null,
    });
  } else if (current) stage.setSession(current, { usageLimit: null });

  const now = stage.now();
  const next: Session = {
    id: stage.newSessionId(),
    issueId: issue.id,
    status: 'starting',
    busy: true,
    backgroundStop: null,
    planMode: false,
    name: kind.name,
    writesCode: true,
    title: kind.title,
    goal: null,
    source: kind.name,
    purpose: null,
    sessionNote: null,
    turns: 0,
    report: null,
    summary: null,
    verification: null,
    review: null,
    agentSessionId: null,
    waitingForUser: null,
    waitingRequestId: null,
    paused: false,
    lastSeq: 0,
    endReason: null,
    exitCode: null,
    errorMessage: null,
    errorDetail: null,
    canResume: false,
    createdAt: now,
    updatedAt: now,
    startedAt: null,
    endedAt: null,
    previousSessionId: current?.id ?? null,
    deviceId: worktree.deviceId,
    systemAppend: null,
    delivery: null,
    agent: input.agent,
    provider: providerOf(input) ?? null,
    authSource: null,
    authMismatch: false,
    ...openedOn(stage, input),
    claudeRuntime: sessionRuntime(stage, issue, input.agent),
    observedModel: null,
    usageLimit: null,
    contextUsage: null,
    retrying: null,
    promptCacheExpiresAt: null,
    compaction: null,
    readOnly: null,
    pendingInputs: [],
  };
  stage.world.items[next.id] = [];
  stage.setIssue(issue, {
    run: {
      session: next,
      sessions: [...stage.sessionsOf(issue), next],
      ...(issue.run.status !== 'running' && { status: 'running', errorText: null }),
    },
  });
  clearAttention(stage, issue);
  record(
    stage,
    issue.id,
    'session_started',
    {
      name: next.name,
      trigger: 'start',
      agent: next.agent ?? 'claude',
      model: next.model ?? null,
      effort: next.effort ?? null,
    },
    next.id,
  );
  const first = stage.addItem(next.id, {
    kind: 'user_message',
    seq: null,
    text,
    delivery: 'pending',
    origin: kind.name,
    ...(kind.edited && { edited: true }),
  });
  if (startError) {
    stage.updateItem(first, { delivery: 'failed', error: startError.detail ?? startError.message });
    endSession(stage, next, {
      status: 'failed',
      endReason: 'failed',
      errorMessage: startError.message,
      errorDetail: startError.detail ?? null,
      canResume: false,
    });
    stage.setIssue(issue, { run: { status: 'error', errorText: startError.detail ?? startError.message } });
    return { issue, startError };
  }
  stage.received.push(text);
  stage.laterFor(next.id, 300, () => stage.updateItem(first, { delivery: 'delivered' }));
  stage.laterFor(next.id, 700, () => ready(stage, next, { resumed: false, busy: true }));
  stage.laterFor(next.id, 900, () => reply(stage, next));
  return { issue, startError: null };
}

// ---- catching up with the target (Issue #77) ----

/** The rebase prompt as the server renders it for the issue now, in pieces too: what the preview shows and the rebase sends unchanged. */
function rebasePrompt(stage: Stage, issue: Issue): { text: string; segments: PromptSegment[] } {
  // The same facts as the merge prompt's (the server's worktreeTakeOver).
  const input: RebaseInput = {
    ...mergeInput(stage, issue),
    kind: 'rebase',
    template: stage.world.prompts?.rebase?.content,
  };
  const { text, segments } = composeLaunch({ message: input });
  return { text, segments: segments ?? [] };
}

/**
 * Rebase: the current session stops and a rebase session (name, source and origin rebase) starts in
 * the worktree, as a merge does, without the project directory: never queued. Its turns are not
 * played; a story pushes what git found after.
 */
function rebase(stage: Stage, issue: Issue, input: RebaseIssueInput): StartResult {
  const worktree = mergeable(stage, issue);
  const current = issue.run.session;
  if (!current) throw apiError({ status: 409, code: 'issue_not_startable', message: 'Issue 还没启动过，不能 rebase' });
  masterOnline(stage, issue);
  if (agentBusy(stage, current) && !input.interrupt)
    throw apiError({ status: 409, code: 'issue_busy', message: 'Agent 正在工作，确认后会先打断再 rebase' });
  checkNotQueued(issue);
  const answer = stage.world.answers.rebaseIssue;
  return takeOver(stage, issue, worktree, input, {
    name: 'rebase',
    title: `Rebase ${worktree.branch} 到 ${worktree.target}`,
    ...firstMessage(rebasePrompt(stage, issue).text, input.prompt),
    startError: answer && 'startError' in answer ? answer.startError : null,
  });
}

/** The target's head after it moved on, where a fast-forward takes the task branch. */
const TARGET_HEAD = { commit: 'c7d2e9f04a1b8365e0f9d4c2b7a1e6f3d8c05b92', subject: 'Release 1.5' };

/**
 * 快进 (the server's fastForward): no agent, no session. Local commits or uncommitted changes
 * prevent fast-forwarding. The
 * branch moves to the target, the worktree's base with it. Not while an agent works (a question or a
 * plan waiting is not work).
 */
function fastForward(stage: Stage, issue: Issue): Issue {
  checkUnended(stage, issue.id);
  const worktree = held(issue);
  checkPresent(issue);
  masterOnline(stage, issue);
  if (
    stage
      .sessionsOf(issue)
      .some((one) => agentBusy(stage, one) && one.waitingForUser !== 'question' && one.waitingForUser !== 'plan')
  )
    throw apiError({
      status: 409,
      code: 'worktree_busy',
      message: 'Agent 正在工作或 Reporter 正在整理，请等它停下来再快进',
    });
  const seen = worktree.observation ?? fresh(worktree.baseCommit, worktree.createdAt);
  if ((seen.dirty ?? 0) > 0)
    throw apiError({
      status: 409,
      code: 'worktree_dirty',
      message: 'worktree 里有未提交的改动，不能快进，开一条 rebase 会话',
    });
  if ((seen.ahead ?? 0) > 0)
    throw apiError({
      status: 409,
      code: 'worktree_not_fast_forward',
      message: `任务分支上有自己的提交，不能快进到 ${worktree.target}，开一条 rebase 会话`,
    });
  const commits = seen.behind ?? 0;
  if (commits === 0) return issue;
  const now = stage.now();
  const head = { ...TARGET_HEAD, committedAt: now };
  record(stage, issue.id, 'worktree_fast_forwarded', {
    target: worktree.target,
    from: seen.head?.commit ?? worktree.baseCommit,
    to: head.commit,
    commits,
  });
  setWorktree(stage, issue, {
    baseCommit: head.commit,
    observation: { ...seen, head, mergeBase: head.commit, ahead: 0, behind: 0, integrated: true, checkedAt: now },
  });
  return issue;
}

// ---- ending, recycling, rebuilding ----

/**
 * The work not merged into the target, from what git said the last time (the server's unmergedWork):
 * commits on the branch the target does not have, or uncommitted changes, in words; null when there
 * is none; undefined when git was never asked.
 */
export function unmergedWork(issue: Issue): string | null | undefined {
  const worktree = issue.run.worktree;
  if (!worktree) return null;
  const seen = worktree.observation;
  if (!seen) return undefined;
  const ahead = !seen.integrated ? (seen.ahead ?? 0) : 0;
  const dirty = seen.dirty ?? 0;
  if (ahead === 0 && dirty === 0) return null;
  return [
    ahead > 0 && `任务分支上有 ${ahead} 个提交没有合并到 ${worktree.target}`,
    dirty > 0 && `worktree 里有 ${dirty} 处改动没有提交`,
  ]
    .filter(Boolean)
    .join('，');
}

/**
 * Ending a worktree issue with work not merged asks first (409 worktree_unmerged). `acknowledgeUnmerged`
 * goes on.
 */
export function checkUnmerged(issue: Issue, input: EndIssueInput): void {
  if (input.acknowledgeUnmerged) return;
  const message = unmergedWork(issue);
  if (message) throw apiError({ status: 409, code: 'worktree_unmerged', message });
}

/**
 * Recycling once the issue ended (worktree PRD「结束后立即回收」): tmp/ copied to the project's
 * tmp/<date>-<branch>/, the directory removed, the branch too once merged. Uncommitted changes stop
 * it unless forced; so does the master being offline.
 */
export function queueRecycle(stage: Stage, issue: Issue, force: boolean): void {
  stage.later(QUEUE_MS, () => {
    const worktree = issue.run.worktree;
    if (!worktree || !ended(issue)) return;
    const project = stage.project(issue.projectId);
    const online = stage.world.devices.find((device) => device.id === project.deviceId)?.online;
    const dirty = worktree.observation?.dirty ?? 0;
    const problem = !online
      ? { code: 'dispatcher_offline', message: '主设备离线，没有回收' }
      : dirty > 0 && !force
        ? { code: 'worktree_dirty', message: 'worktree 里有未提交的改动，没有回收', detail: DIRTY_FILES }
        : undefined;
    if (problem) {
      setWorktree(stage, issue, { problem: { action: 'recycle', ...problem, at: stage.now() } });
      return;
    }
    const at = stage.now();
    const branchDeleted = worktree.observation?.integrated === true;
    const before = worktree.observation ?? fresh(worktree.baseCommit, worktree.createdAt);
    // The server looks again once the command is back: the directory is gone, and the branch with it once merged.
    const observation: WorktreeObservation = {
      ...before,
      checkedAt: stage.now(),
      exists: false,
      dirty: null,
      ...(branchDeleted && {
        branchExists: false,
        head: null,
        ahead: null,
        behind: null,
        wouldConflict: null,
        integrated: null,
      }),
    };
    setWorktree(stage, issue, {
      recycledAt: at,
      branchDeleted,
      preservedPath: `${project.path}/tmp/${at.slice(0, 10)}-${worktree.branch.replaceAll('/', '-')}`,
      problem: null,
      observation,
    });
  });
}

/**
 * Reopened (S3): a recycled worktree is made again at its path; one whose recycling failed is still
 * there, and only the failure is cleared.
 */
export function reopenWorktree(stage: Stage, issue: Issue): void {
  const worktree = issue.run.worktree;
  if (!worktree) return;
  restate(stage, issue);
  if (worktree.recycledAt) queueRebuild(stage, issue);
  else if (worktree.problem?.action === 'recycle') setWorktree(stage, issue, { problem: null });
}

/**
 * Making the worktree again at its path (reopening, or 重建 on the card): on the branch when it is
 * still there, from the target where it was deleted (merged), which leaves nothing of its own.
 */
function queueRebuild(stage: Stage, issue: Issue): void {
  stage.later(QUEUE_MS, () => {
    const worktree = issue.run.worktree;
    if (!worktree || ended(issue)) return;
    const before = worktree.observation;
    const at = stage.now();
    const observation =
      worktree.branchDeleted || !before
        ? fresh(worktree.baseCommit, at)
        : { ...before, exists: true, branchExists: true, dirty: 0, checkedAt: at };
    setWorktree(stage, issue, {
      recycledAt: null,
      branchDeleted: null,
      preservedPath: null,
      problem: null,
      observation,
    });
  });
}

export function switchWorktree(stage: Stage, issue: Issue, acknowledgeDirty = false): Issue {
  checkUnended(stage, issue.id);
  if (issue.run.status === 'draft')
    throw apiError({ status: 409, code: 'issue_not_editable', message: '草稿请在表单里修改工作区' });
  if (issue.run.worktree) return issue;
  if (issue.run.workspace !== 'main')
    throw apiError({ status: 409, code: 'issue_not_editable', message: '不能切换工作区' });
  const project = stage.project(issue.projectId);
  if (issue.run.session?.deviceId !== project.deviceId)
    throw apiError({ status: 409, code: 'issue_device_locked', message: '旧会话仅供查看' });
  const block = switchBlock(issue, project.deviceId, true);
  if (block) throw apiError({ status: 409, code: 'worktree_busy', message: block });
  masterOnline(stage, issue);
  if (stage.world.masterDirty && !acknowledgeDirty)
    throw apiError({
      status: 409,
      code: 'master_dirty',
      message: '项目目录里有未提交的改动，这些改动不会带到 worktree 里',
    });
  issue.run.workspace = 'worktree';
  issue.run.deviceId = null;
  placeWorktree(stage, issue, true);
  stage.setIssue(issue, { run: { workspace: 'worktree', worktree: issue.run.worktree } });
  record(stage, issue.id, 'edited', { changes: [{ field: 'workspace', before: 'main', after: 'worktree' }] });
  return structuredClone(issue);
}
