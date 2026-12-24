import { ApiError } from '@/lib/api/client.ts';
import { switchWorktree } from './worktrees.ts';
import type { ApiClient } from '@/lib/api/client.ts';
import type {
  DeletePlanVersionResponse,
  ExecutePlanInput,
  ExecuteResult,
  Issue,
  IssueItemVersion,
  PlanReview,
  RequestItem,
  Session,
  ToolCallItem,
} from '@/lib/api/types.ts';
import {
  agentBusy,
  endSession,
  notRunning,
  passOn,
  placeSession,
  ready,
  resumable,
  reply,
  settle,
  ISSUE_DEVICE_LOCKED,
} from './sessions.ts';
import { apiError, isAlive, openedOn, type Stage } from './stage.ts';
import { sessionRuntime } from './claude-runtime.ts';
import type { HeldIssueItem, HeldVersion, VersionRef } from './world.ts';
import { clearAttention, ended, record } from './activities.ts';
import { planTitle } from '@/lib/plan-review.ts';
import { checkNotCompacting, checkUnended, checkWritable } from './workbench.ts';
import { checkPresent } from './worktrees.ts';
import { followUpSelection } from './submissions.ts';
import { providerOf } from '@/lib/claude-provider.ts';
import { providerFailure } from './claude-api.ts';
import { composeLaunch, composeReply } from '@vibench/prompts';
import { agentOf, executeInput, planningTranscript } from './prompts.ts';
import { checkNotQueued, placeCheck, queueUp } from './queue.ts';

// The plan review. A plan is an item of its issue: every ExitPlanMode request whose plan can be read
// becomes a version of it, numbered over the issue, and the request points at its version (stage.ts
// keeps the two together), and so does the request the Reporter's plan file makes (spec B, not
// native). The version holds the review; its state follows what the user did with it and how the
// request stands. Sent back, claude says it revised the plan and asks again with the plan and a line
// more, which is the next version; a plan the Reporter handed in goes back as a message, and once
// the turn ends the Reporter hands in the file again; executed, the planning session ends and a new
// session of the issue starts with the first message the server would compose. The messages sent
// back are the server's (composeReply of @vibench/prompts).

export function planCalls(
  stage: Stage,
): Pick<
  ApiClient,
  'listIssueItems' | 'getItemVersion' | 'saveReview' | 'revisePlan' | 'executePlan' | 'deletePlan' | 'deletePlanVersion'
> {
  return {
    listIssueItems: (issueId) =>
      stage.answer('listIssueItems', () => {
        stage.issue(issueId);
        return stage.world.issueItems
          .filter((item) => item.issueId === issueId)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          .map((item) => stage.itemView(item));
      }),
    getItemVersion: (issueId, itemId, version) =>
      stage.answer('getItemVersion', () => {
        const held = stage.version({ issueId, itemId, version: Number(version) });
        return { ...stage.versionView(held), content: held.content };
      }),
    saveReview: (issueId, itemId, version, review) => saveReview(stage, { issueId, itemId, version }, review),
    revisePlan: (issueId, itemId, version, review) => revisePlan(stage, { issueId, itemId, version }, review),
    executePlan: (issueId, itemId, version, selection) => executePlan(stage, { issueId, itemId, version }, selection),
    deletePlan: (issueId, itemId) => deletePlan(stage, issueId, itemId),
    deletePlanVersion: (issueId, itemId, version) => deletePlanVersion(stage, { issueId, itemId, version }),
  };
}

/**
 * The issue's plan is deleted with all its versions (kb/plans/2026-11-11-plan-as-issue-data.md): the
 * requests on the timeline point at nothing any more and those still waiting are cancelled, the
 * plan's activities go and one records the deletion, a wait for the plan ends. Refused while a live
 * process waits for an answer to one of them (409 plan_busy).
 */
async function deletePlan(stage: Stage, issueId: string, itemId: string) {
  await stage.wait();
  stage.deletedPlans.push({ issueId, itemId });
  const issue = stage.issue(issueId);
  const how = stage.world.answers.deletePlan;
  if (how && 'hang' in how) return new Promise<never>(() => undefined);
  if (how && 'fail' in how) throw apiError(how.fail);
  removePlan(stage, issue, planItem(stage, issueId, itemId));
  return structuredClone(issue);
}

/**
 * One version of the plan is deleted (kb/plans/2026-11-24-delete-plan-version-and-artifact-batch.md),
 * its number not used again: its request points at nothing any more and is cancelled if it still
 * waits, its activities go and one records the deletion, a wait for the plan ends when no other
 * version waits. Refused while a live process waits for an answer to this version (409 plan_busy);
 * the others do not matter. The only version left takes the whole plan, as deletePlan.
 */
async function deletePlanVersion(stage: Stage, ref: VersionRef): Promise<DeletePlanVersionResponse> {
  await stage.wait();
  checkUnended(stage, ref.issueId);
  const issue = stage.issue(ref.issueId);
  const how = stage.world.answers.deletePlanVersion;
  if (how && 'hang' in how) return new Promise<never>(() => undefined);
  if (how && 'fail' in how) throw apiError(how.fail);
  const item = planItem(stage, ref.issueId, ref.itemId);
  const held = item.versions.find((version) => version.version === ref.version);
  if (!held) throw apiError({ status: 404, code: 'not_found', message: '版本不存在' });
  if (item.versions.length === 1) {
    removePlan(stage, issue, item);
    return { issue: structuredClone(issue), deleted: { itemIds: [item.id], versionIds: [] } };
  }
  const request = held.requestId === null ? undefined : stage.requestOf(held);
  if (request && waitsAlive(stage, request))
    throw apiError({ status: 409, code: 'plan_busy', message: '有会话还在等这一版 plan 的回复，先打断它' });
  item.versions = item.versions.filter((version) => version !== held);
  item.updatedAt = stage.now();
  stage.push({ type: 'issue.item.versions.deleted', issueId: issue.id, versionIds: [held.id] });
  stage.pushIssueItem(item.id);
  if (request)
    stage.updateItem(request, { issueItemVersionId: null, ...(request.state === 'pending' && { state: 'cancelled' }) });
  stage.world.activities = stage.world.activities?.filter(
    (activity) =>
      !(
        ['plan_version', 'plan_executed'].includes(activity.kind) &&
        (activity.data as Record<string, unknown>).versionId === held.id
      ),
  );
  const stillWaits = item.versions.some((version) => stage.stateOf(version) === 'pending');
  if (issue.run.attention?.reason === 'plan' && !stillWaits) clearAttention(stage, issue);
  record(stage, issue.id, 'plan_version_deleted', { itemId: item.id, versionId: held.id, version: held.version }, null);
  return { issue: structuredClone(issue), deleted: { itemIds: [], versionIds: [held.id] } };
}

/** The issue's plan, the item the address names: 404 when there is none, 422 when it is no plan. */
function planItem(stage: Stage, issueId: string, itemId: string): HeldIssueItem {
  const item = stage.world.issueItems.find((held) => held.id === itemId && held.issueId === issueId);
  if (!item) throw apiError({ status: 404, code: 'not_found', message: 'item 不存在' });
  if (item.type !== 'plan') throw apiError({ status: 422, code: 'invalid_request', message: '只能删除 plan' });
  return item;
}

/** A process claude runs in still waits for the answer to this plan's request. */
function waitsAlive(stage: Stage, request: RequestItem): boolean {
  return (
    request.state === 'pending' &&
    request.request.kind === 'plan' &&
    request.request.native &&
    !request.detached &&
    isAlive(stage.session(request.sessionId))
  );
}

/** The plan goes with all its versions; refused while a process waits for one of them. */
function removePlan(stage: Stage, issue: Issue, item: HeldIssueItem): void {
  const requests = item.versions.flatMap((version) => (version.requestId === null ? [] : [stage.requestOf(version)]));
  if (requests.some((request) => waitsAlive(stage, request)))
    throw apiError({ status: 409, code: 'plan_busy', message: '有会话还在等这一版 plan 的回复，先打断它' });
  stage.world.issueItems = stage.world.issueItems.filter((held) => held !== item);
  stage.push({ type: 'issue.item.deleted', issueId: issue.id, itemId: item.id });
  for (const request of requests)
    stage.updateItem(request, { issueItemVersionId: null, ...(request.state === 'pending' && { state: 'cancelled' }) });
  stage.world.activities = stage.world.activities?.filter(
    (activity) =>
      !(
        ['plan_version', 'plan_executed'].includes(activity.kind) &&
        (activity.data as Record<string, unknown>).itemId === item.id
      ),
  );
  if (issue.run.attention?.reason === 'plan') clearAttention(stage, issue);
  record(stage, issue.id, 'plan_deleted', { itemId: item.id, versions: item.versions.length }, null);
}

/** The draft is replaced as a whole and pushed with its item; the request on the register does not change. */
async function saveReview(stage: Stage, ref: VersionRef, review: PlanReview): Promise<IssueItemVersion> {
  await stage.wait();
  checkUnended(stage, ref.issueId);
  stage.receivedReviews.push(structuredClone({ ...ref, review }));
  const held = stage.version(ref);
  const how = stage.world.answers.saveReview;
  if (how && 'hang' in how) return new Promise(() => undefined);
  if (how && 'fail' in how) throw apiError(how.fail);
  checkWaits(stage, held);
  hold(held, review);
  stage.touch(held);
  return structuredClone(stage.versionView(held));
}

/**
 * The version is sent back with the review; claude says it revised the plan and asks again in
 * the same turn, with the plan and a line more: the next version. A failure leaves the version as
 * it was: when the server voids the request on the way (request_not_found), the story says so.
 */
async function revisePlan(stage: Stage, ref: VersionRef, review: PlanReview): Promise<IssueItemVersion> {
  await stage.wait();
  checkUnended(stage, ref.issueId);
  checkPresent(stage.issue(ref.issueId));
  stage.receivedRevisions.push(structuredClone({ ...ref, review }));
  const held = stage.version(ref);
  const how = stage.world.answers.revisePlan;
  if (how && 'hang' in how) return new Promise(() => undefined);
  if (how && 'fail' in how) throw apiError(how.fail);
  checkWaits(stage, held);
  if (held.requestId === null)
    throw apiError({
      status: 409,
      code: 'plan_source_removed',
      message: '交这一版的会话已删除，不能发回；可以执行这一版，或者新开会话修订 plan',
    });
  const item = stage.requestOf(held);
  const session = stage.session(item.sessionId);
  checkWritable(session);
  checkNotCompacting(session);
  // The Reporter's plan: nothing waits for it but the user; the review goes to the session as a message.
  if (item.request.kind === 'plan' && !item.request.native) return reviseHandedIn(stage, held, item, review);
  if (!item.detached && !isAlive(session)) throw notRunning();
  // A plan claude no longer waits for: the annotations go to it as a message.
  const revision = composeReply({
    kind: 'revision',
    agent: agentOf(session.agent),
    native: true,
    detached: true,
    review,
  });
  const delay = item.detached ? passOn(stage, session, revision, 'plan_review') : 0;
  // What was sent is what arrived, not the draft that was held.
  hold(held, review);
  Object.assign(held, { decision: 'revise', decidedAt: stage.now() });
  stage.updateItem(item, { state: 'answered' });
  if (!item.detached) finishCall(stage, item);
  stage.laterFor(session.id, delay + 300, () =>
    stage.addItem(item.sessionId, {
      kind: 'assistant_text',
      seq: session.lastSeq + 1,
      text: '改好了，plan 已经按你的批注更新。',
    }),
  );
  stage.laterFor(session.id, delay + 600, () => {
    if (ended(stage.issue(ref.issueId))) return;
    const input = { ...item.input, plan: revisedPlan(held.content) };
    const call = stage.addItem(item.sessionId, {
      kind: 'tool_call',
      seq: session.lastSeq + 1,
      toolUseId: `toolu_${stage.peekId()}`,
      name: 'ExitPlanMode',
      summary: '',
      state: 'running',
    }) as ToolCallItem;
    stage.addItem(item.sessionId, {
      kind: 'request',
      seq: session.lastSeq + 1,
      requestId: `req_${stage.peekId()}`,
      toolName: 'ExitPlanMode',
      toolUseId: call.toolUseId,
      state: 'pending',
      input,
    });
  });
  return structuredClone(stage.versionView(held));
}

/** The plan as the agent revised it: a line more under its first. */
function revisedPlan(plan: string): string {
  const lineEnd = plan.indexOf('\n');
  return lineEnd === -1 ? `${plan}\n\n（第二版）\n` : `${plan.slice(0, lineEnd)}\n\n（第二版）\n${plan.slice(lineEnd)}`;
}

/**
 * A plan the Reporter handed in is sent back (spec B「审阅、发回、执行」): the review goes to the
 * planning session as a message of the server's making (`plan_review`), resuming it when its process
 * is gone. The agent revises the file and ends its turn; the Reporter hands it in again, the next
 * version, at the same path.
 */
function reviseHandedIn(stage: Stage, held: HeldVersion, item: RequestItem, review: PlanReview): IssueItemVersion {
  const session = stage.session(item.sessionId);
  const revision = composeReply({
    kind: 'revision',
    agent: agentOf(session.agent),
    native: false,
    detached: false,
    review,
  });
  const delay = passOn(stage, session, revision, 'plan_review');
  hold(held, review);
  Object.assign(held, { decision: 'revise', decidedAt: stage.now() });
  stage.updateItem(item, { state: 'answered' });
  stage.laterFor(session.id, delay + 300, () => {
    if (ended(stage.issue(session.issueId))) return;
    stage.addItem(session.id, {
      kind: 'assistant_text',
      seq: session.lastSeq + 1,
      text: '改好了，plan 文件已经按你的批注更新。',
    });
    stage.addItem(session.id, {
      kind: 'turn_end',
      seq: session.lastSeq + 1,
      outcome: 'completed',
      subtype: 'success',
      durationMs: 2100,
      numTurns: 1,
    });
    stage.setSession(session, { busy: false });
  });
  stage.laterFor(session.id, delay + 600, () => {
    if (ended(stage.issue(session.issueId))) return;
    stage.handInPlan(session.id, revisedPlan(held.content), held.filePath ?? '');
  });
  return structuredClone(stage.versionView(held));
}

/**
 * The version is executed: the planning session ends (stopped) and a new session of the issue
 * starts with full permissions, as its main session. When the plan is an older session's, the main
 * session must not be at work (409 main_session_busy, no interrupt offered) and is stopped first. As on the server, the version says so before the new session is
 * there (`executionSessionId` still null), and names the session once the planning session is
 * stopped and the new one made, before the issue is pushed with both. The first message is
 * composed the way the server composes it; this is only for showing, it is not what the web sends.
 */
async function executePlan(stage: Stage, ref: VersionRef, selection?: ExecutePlanInput): Promise<ExecuteResult> {
  await stage.wait();
  checkUnended(stage, ref.issueId);
  stage.executed.push({ ...ref, ...(selection ? { selection } : {}) });
  const held = stage.version(ref);
  // Null once the session that submitted the version was deleted: it is carried out after the main session.
  const item = held.requestId === null ? undefined : stage.requestOf(held);
  const how = stage.world.answers.executePlan;
  if (how && 'hang' in how) return new Promise(() => undefined);
  if (how && 'fail' in how) throw apiError(how.fail);
  checkWaits(stage, held);
  const issue = stage.issue(ref.issueId);
  const planning = item ? stage.session(item.sessionId) : issue.run.session;
  if (!planning)
    throw apiError({ status: 409, code: 'issue_not_startable', message: 'Issue 还没启动，先启动再执行 plan' });
  // A plan no process waits for can be executed from a session whose process is gone.
  if (item && !item.detached && item.request.kind === 'plan' && item.request.native && !isAlive(planning))
    throw notRunning();
  // An older session's plan waits for the main session (S2 rework): at work, nothing is stopped and
  // there is no interrupt to ask for; idle, it is stopped below, before the planning session.
  const main = issue.run.session && issue.run.session.id !== planning.id ? issue.run.session : undefined;
  if (main && isAlive(main) && agentBusy(stage, main))
    throw apiError({ status: 409, code: 'main_session_busy', message: '主会话正在进行，想要执行，先停止主会话' });
  const switching = selection?.switchToWorktree && issue.run.workspace === 'main' && !issue.run.worktree;
  const master = stage.project(issue.projectId).deviceId;
  const target = selection?.deviceId ?? planning.deviceId;
  if (target !== master || planning.deviceId !== master)
    throw apiError({ status: 409, code: 'issue_device_locked', message: ISSUE_DEVICE_LOCKED });
  checkNotQueued(issue);
  // Others hold the main branch (simplified, fake-server/queue.ts): queued when asked, refused otherwise.
  const blockers = switching ? undefined : placeCheck(stage, issue, selection ?? {});
  if (blockers) {
    queueUp(stage, issue, 'execute', target, blockers, { version: held.version });
    return { issue: structuredClone(issue), startError: null, version: structuredClone(stage.versionView(held)) };
  }
  if (switching) switchWorktree(stage, issue, true);
  checkPresent(issue);
  const placement = placeSession(stage, issue);
  // Not chosen: the issue's execute row as it runs now, not the planning session's (spec A「执行的配置」),
  // merged with what was chosen as the server's executionSelection merges it.
  const execute = followUpSelection(stage, issue, 'execute');
  const agent = selection?.agent ?? execute.agent;
  const changedAgent = agent !== execute.agent;
  const provider = providerOf({ agent, provider: selection?.provider ?? (changedAgent ? null : execute.provider) });
  const model = selection?.model ?? (changedAgent ? '' : execute.model);
  const effort =
    selection?.effort !== undefined
      ? selection.effort
      : changedAgent || model !== execute.model || provider !== execute.provider
        ? null
        : execute.effort;
  const providerError = providerFailure(
    stage,
    { agent, provider: selection?.provider ?? provider },
    placement.deviceId,
  );
  if (providerError) throw apiError({ status: 409, ...providerError });
  Object.assign(held, { decision: 'execute', decidedAt: stage.now() });
  if (item) stage.updateItem(item, { state: 'answered' });
  else stage.touch(held);
  if (main && isAlive(main)) stopSession(stage, main);
  // Stopping the planning session: the call claude asked with never gets its result.
  if (isAlive(planning)) stopSession(stage, planning);
  else {
    // Its process was gone already: nothing to stop. The new session takes over from it; it can still be resumed.
    stage.setSession(planning, { usageLimit: null });
  }

  const now = stage.now();
  const next: Session = {
    id: stage.newSessionId(),
    issueId: issue.id,
    status: 'starting',
    busy: true,
    backgroundStop: null,
    planMode: false,
    name: 'execution',
    writesCode: true,
    title: planTitle(held.content) ?? issue.title,
    goal: null,
    source: 'execute',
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
    previousSessionId: planning.id,
    deviceId: placement.deviceId,
    systemAppend: placement.systemAppend,
    delivery: null,
    agent,
    provider: provider ?? null,
    authSource: null,
    authMismatch: false,
    ...openedOn(stage, { agent, provider, model, effort }),
    // Resolved again for the execution, not the planning session's (plan「方案」6).
    claudeRuntime: sessionRuntime(stage, issue, agent),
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
  held.executionSessionId = next.id;
  stage.touch(held);
  // A plan of an older planning session: the main session, stopped or gone, is an older one now, and
  // whatever it waited for of the usage limit is over (server-api「主会话与旧会话」).
  if (main?.usageLimit) stage.setSession(main, { usageLimit: null });
  stage.setIssue(issue, {
    run: {
      session: next,
      sessions: [...stage.sessionsOf(issue), next],
      // Executing a plan is work going on: out of To Merge too.
      ...((issue.run.status === 'usage_limited' || issue.run.toMergeAt !== null) && {
        status: 'running',
        errorText: null,
        toMergeAt: null,
      }),
    },
  });
  clearAttention(stage, issue);
  record(
    stage,
    issue.id,
    'plan_executed',
    {
      versionId: held.id,
      itemId: held.issueItemId,
      version: held.version,
      agent: next.agent,
      model: next.model,
      effort: next.effort,
    },
    next.id,
  );
  // From the user's execute prompt; on another device than the planning one, without its transcript.
  const prompt = composeLaunch({
    message: executeInput(stage, issue, held.content, planningTranscript(planning)),
  }).text;
  stage.received.push(prompt);
  const first = stage.addItem(next.id, {
    kind: 'user_message',
    seq: null,
    text: prompt,
    delivery: 'pending',
    origin: 'execute',
  });
  stage.laterFor(next.id, 300, () => stage.updateItem(first, { delivery: 'delivered' }));
  stage.laterFor(next.id, 700, () => ready(stage, next, { resumed: false, busy: true }));
  stage.laterFor(next.id, 900, () => reply(stage, next));
  return { issue: structuredClone(issue), startError: null, version: structuredClone(stage.versionView(held)) };
}

/** A session's process is stopped: what was running never finishes, and it can be resumed later. */
function stopSession(stage: Stage, session: Session): void {
  settle(stage, session.id);
  stage.addItem(session.id, { kind: 'session_ended', seq: session.lastSeq + 1, reason: 'stopped', exitCode: 0 });
  endSession(stage, session, {
    status: 'ended',
    endReason: 'stopped',
    exitCode: 0,
    canResume: resumable(session),
    usageLimit: null,
  });
}

/** claude has the answer to the call it asked with. */
function finishCall(stage: Stage, item: RequestItem): void {
  const call = stage
    .items(item.sessionId)
    .findLast(
      (held) => held.kind === 'tool_call' && (held as ToolCallItem).name === item.toolName && held.id < item.id,
    );
  if (call && (call as ToolCallItem).state === 'running') stage.updateItem(call, { state: 'done' });
}

/** The review the version holds is replaced as a whole; no comment means none is held. */
function hold(version: HeldVersion, review: PlanReview): void {
  version.annotations = structuredClone(review.annotations);
  if (review.comment === undefined) delete version.comment;
  else version.comment = review.comment;
}

/** The write calls of the plan review take only a version that still waits. */
function checkWaits(stage: Stage, version: HeldVersion): void {
  if (stage.stateOf(version) === 'pending') return;
  throw apiError({ status: 409, code: 'version_not_pending', message: '这一版 plan 已经发送、执行过，或者已作废' });
}
