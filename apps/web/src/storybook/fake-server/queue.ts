import { ApiError, type ApiClient } from '@/lib/api/client.ts';
import type { BranchHolder, Issue, IssueQueue, IssueRun, QueueKind } from '@/lib/api/types.ts';
import { releaseBlock } from '@/lib/main-branch.ts';
import { apiError, type Stage } from './stage.ts';

// The main branch in the stories (kb/docs/server-api.md「主分支持有与排队」), simplified: an issue
// holds it when the world says so (`mainHold`), the queue is the project's issues 排队中 (status
// waiting with a queue that did not fail). Nothing is admitted on its own: 立即开始 starts at once,
// a story that wants the queue to move sets the world itself.

/** What is in the way of a request of `issue` that changes code: the holders, then the queue. */
function blockersOf(stage: Stage, issue: Issue): BranchHolder[] {
  const others = stage.world.issues.filter((other) => other.id !== issue.id && other.projectId === issue.projectId);
  const holders = others
    .filter((other) => other.run.mainHold !== null)
    .sort((a, b) => a.number - b.number)
    .map((other) => holderOf(other, false));
  const queued = others
    .filter((other) => other.run.status === 'waiting' && other.run.queue && !other.run.queue.failure)
    .sort((a, b) => Date.parse(a.run.queue!.since) - Date.parse(b.run.queue!.since))
    .map((other) => holderOf(other, true));
  return [...holders, ...queued];
}

function holderOf(issue: Issue, queued: boolean): BranchHolder {
  return { id: issue.id, number: issue.number, title: issue.title, status: issue.run.status, queued };
}

/** 409 main_branch_busy with what is in the way. */
function mainBranchBusy(blockers: BranchHolder[]): ApiError {
  return new ApiError(409, 'main_branch_busy', '主分支被其他 Issue 占用', undefined, undefined, undefined, blockers);
}

/**
 * A request of a main-branch issue that changes code: undefined when it may go ahead; the blockers when
 * it asked to queue; else 409 main_branch_busy. `ask` carries the request's queue and acknowledgeMainBusy.
 */
export function placeCheck(
  stage: Stage,
  issue: Issue,
  ask: { queue?: boolean; acknowledgeMainBusy?: boolean },
  merging = false,
): BranchHolder[] | undefined {
  if (ask.queue && ask.acknowledgeMainBusy) throw apiError({ status: 400, code: 'invalid_request', message: 'queue 和 acknowledgeMainBusy 不能同时带' });
  // A merge takes the project directory whatever the issue's workspace; other requests only on the main branch.
  if ((!merging && (issue.run.workspace !== 'main' || issue.run.worktree)) || issue.run.mainHold || ask.acknowledgeMainBusy) return undefined;
  const blockers = blockersOf(stage, issue);
  if (!blockers.length) return undefined;
  if (ask.queue) return blockers;
  throw mainBranchBusy(blockers);
}

/** Refuses a request of an issue in the queue already (409 issue_queued). */
export function checkNotQueued(issue: Issue): void {
  if (issue.run.status === 'waiting') throw apiError({ status: 409, code: 'issue_queued', message: '已在排队，先取消排队或立即开始' });
}

/**
 * The issue queues behind `blockers` for the place on `deviceId`, where it runs: 排队中, nothing waits
 * on the user meanwhile. The place's directory is the project's path, whatever the device.
 */
export function queueUp(stage: Stage, issue: Issue, kind: QueueKind, deviceId: string, blockers: BranchHolder[], task: Partial<IssueQueue> = {}): Issue {
  const queue: IssueQueue = {
    kind, deviceId, cwd: stage.project(issue.projectId).path, since: stage.now(), auto: false, version: null, sessionName: null,
    position: blockers.filter((holder) => holder.queued).length + 1, blockers, failure: null, ...task,
  };
  restoreOf.set(issue.id, { status: issue.run.status, attention: issue.run.attention });
  stage.setIssue(issue, { run: { status: 'waiting', attention: null, queue } });
  return issue;
}

/** How an issue stood before it queued: a new session's queue goes back to it once cancelled. */
const restoreOf = new Map<string, Pick<IssueRun, 'status' | 'attention'>>();

export function withdraw(stage: Stage, issue: Issue): Partial<IssueRun> {
  const issueId = issue.id;
  const since = stage.now();
  const before = restoreOf.get(issueId);
  restoreOf.delete(issueId);
  const back: Partial<IssueRun> =
    issue.run.queue!.kind === 'start'
      ? { status: 'draft', attention: null }
      : issue.run.queue!.kind === 'merge'
        ? { status: 'pending_merge', attention: { reason: 'merge_ready', since, note: null, reportId: null } }
        : issue.run.queue!.kind === 'execute'
          ? { status: 'running', attention: { reason: 'plan', since, note: null, reportId: null } }
          : { status: before?.status ?? 'running', attention: before?.attention ?? null };
  return { ...back, queue: null };
}

export function queueCalls(stage: Stage): Pick<ApiClient, 'releaseMainBranch' | 'cancelQueue' | 'runQueuedNow'> {
  return {
    releaseMainBranch: (issueId) =>
      stage.answer('releaseMainBranch', () => {
        const issue = stage.issue(issueId);
        if (!issue.run.mainHold) throw apiError({ status: 409, code: 'not_holding', message: '这个 Issue 没有占用主分支' });
        const block = releaseBlock(issue);
        if (block) throw apiError({ status: 409, code: 'main_release_busy', message: block });
        const place = { deviceId: issue.run.mainHold.deviceId, cwd: issue.run.mainHold.cwd };
        stage.setIssue(issue, { run: { mainHold: null, mainReleasedAt: stage.now() } });
        admitNext(stage, issue.projectId, place);
        return structuredClone(issue);
      }),
    cancelQueue: (issueId) =>
      stage.answer('cancelQueue', () => {
        const issue = stage.issue(issueId);
        if (issue.run.status !== 'waiting' || !issue.run.queue)
          throw apiError({ status: 409, code: 'not_queued', message: '这个 Issue 没有在排队' });
        stage.setIssue(issue, { run: withdraw(stage, issue) });
        return structuredClone(issue);
      }),
    runQueuedNow: (issueId) =>
      stage.answer('runQueuedNow', () => {
        const issue = stage.issue(issueId);
        if (issue.run.status !== 'waiting' || !issue.run.queue) throw apiError({ status: 409, code: 'not_queued', message: '这个 Issue 没有在排队' });
        restoreOf.delete(issueId);
        const { deviceId, cwd } = issue.run.queue;
        stage.setIssue(issue, { run: { status: 'running', queue: null, mainHold: { since: stage.now(), queuedBehind: 0, deviceId, cwd } } });
        return { issue: structuredClone(issue), startError: null };
      }),
  };
}

/**
 * Once nobody holds the place, the first issue queued for it starts and holds it, as the server's
 * QueuePump does on its next round; the others move up.
 */
function admitNext(stage: Stage, projectId: string, place: { deviceId: string; cwd: string }): void {
  const at = (other: Issue) => other.projectId === projectId && other.run.queue?.deviceId === place.deviceId && other.run.queue.cwd === place.cwd;
  const holders = stage.world.issues.filter((other) => other.projectId === projectId && other.run.mainHold?.deviceId === place.deviceId && other.run.mainHold.cwd === place.cwd);
  if (holders.length) return;
  const queued = stage.world.issues
    .filter((other) => at(other) && other.run.status === 'waiting' && other.run.queue!.position !== null)
    .sort((a, b) => a.run.queue!.position! - b.run.queue!.position!);
  const [next, ...rest] = queued;
  if (!next) return;
  restoreOf.delete(next.id);
  stage.setIssue(next, { run: { status: 'running', queue: null, mainHold: { since: stage.now(), queuedBehind: rest.length, ...place } } });
  rest.forEach((other, index) =>
    stage.setIssue(other, {
      run: {
        queue: { ...other.run.queue!, position: index + 1, blockers: [holderOf(next, false), ...rest.slice(0, index).map((before) => holderOf(before, true))] },
      },
    }),
  );
}
