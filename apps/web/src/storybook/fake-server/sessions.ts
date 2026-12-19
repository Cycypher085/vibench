import { requireGit } from './project-git.ts';
import type { ApiClient, ApiError, ItemsQuery } from '@/lib/api/client.ts';
import type {
  Issue,
  Item,
  ItemPage,
  RequestItem,
  Session,
  StartResult,
  ToolCallItem,
  UserMessageItem,
  SendMessageResult,
} from '@/lib/api/types.ts';
import { canCompactSession } from '@/lib/session-state.ts';
import { isBlank } from '@/lib/forms.ts';
import { coordinatorSessionItems } from './coordinators.ts';
import { apiError, isAlive, notFound, type Stage } from './stage.ts';
import { sessionRuntime, withDesignSkills } from './claude-runtime.ts';
import { clearAttention, clearInput, attend, ended, record } from './activities.ts';
import { composeLaunch } from '@vibench/prompts';
import { initialInput } from './prompts.ts';
import { checkNotCompacting, checkUnended, checkWritable } from './workbench.ts';
import { checkPresent, placeWorktree } from './worktrees.ts';
import { checkNotQueued, placeCheck, queueUp } from './queue.ts';
import { providerOf } from '@/lib/claude-provider.ts';
import { providerFailure } from './claude-api.ts';

// Sessions: starting an issue (or retrying it from the beginning with the same text), resuming,
// sending, interrupting, changing a session's title, and reading a session and its timeline. Below
// them, claude's side of it, which the answers and the plan review use too: claude gets ready,
// replies "收到。", and a turn is over. Every session of an issue can be sent to, interrupted and
// resumed, the older ones too; only the main session (the newest) changes the issue's state and
// what it waits on (server-api「主会话与旧会话」). Continuing after the usage limit is the main
// session's alone (usage-limit.ts): the older ones answer 409 session_superseded there.
//
// A story needing a 409 while resuming or deciding permissions arranges it with world.answers.

/** The server's default page size. */
const PAGE_LIMIT = 50;

/** The kinds of item that end a block, which the server counts the turns by (TURN_ENDING_KINDS). */
const TURN_ENDING_KINDS = new Set(['turn_end', 'session_ended', 'session_interrupted']);

/** Besides the ends, the kinds of item that are no turn's content (the server's NOT_CONTENT_KINDS). */
const NOT_CONTENT_KINDS = new Set([
  'session_started',
  'interrupt',
  'background_stopped',
  'context_cleared',
  'compaction',
]);

const isContent = (item: Item) => !TURN_ENDING_KINDS.has(item.kind) && !NOT_CONTENT_KINDS.has(item.kind);

/**
 * How many turns come before the first one a page from this item on holds content of, as the
 * server counts them: the blocks with content that end before that content.
 */
function turnsBefore(items: Item[], firstId: number): number {
  const bound = items.find((item) => item.id >= firstId && isContent(item))?.id ?? Infinity;
  let turns = 0;
  let content = false;
  for (const item of items) {
    if (item.id >= bound) continue;
    if (TURN_ENDING_KINDS.has(item.kind)) {
      if (content) turns += 1;
      content = false;
    } else if (isContent(item)) content = true;
  }
  return turns;
}

export function sessionCalls(
  stage: Stage,
): Pick<
  ApiClient,
  | 'startIssue'
  | 'getSession'
  | 'updateSessionTitle'
  | 'listItems'
  | 'getItem'
  | 'compact'
  | 'sendMessage'
  | 'interrupt'
  | 'resumeSession'
> {
  return {
    startIssue: (issueId, input) => {
      stage.starts.push({ issueId, ...(input ? { input: structuredClone(input) } : {}) });
      return stage.answer('startIssue', () => {
        const issue = stage.issue(issueId);
        if (input?.expectedRevision !== undefined) stage.checkRevision(issue, input.expectedRevision);
        return start(stage, issue, 'startIssue');
      });
    },
    getSession: (sessionId) => stage.answer('getSession', () => stage.session(sessionId)),
    updateSessionTitle: (sessionId, title) => {
      return stage.answer('updateSessionTitle', () => retitle(stage, sessionId, title));
    },
    listItems: (sessionId, query) => stage.answer('listItems', () => listItems(stage, sessionId, query)),
    getItem: (sessionId, itemId) =>
      stage.answer('getItem', () => {
        const item = itemsOfSession(stage, sessionId).find((held) => held.id === itemId);
        if (!item) throw notFound();
        // The server finds a detail by session and item: a Coordinator's sessions number their items on their own.
        const detail = sessionId.startsWith('as_')
          ? stage.world.sessionDetails?.[sessionId]?.[itemId]
          : stage.world.details[itemId];
        return { ...item, detail: detail ?? null };
      }),
    compact: async (id) => {
      const session = stage.session(id);
      checkUnended(stage, session.issueId);
      checkWritable(session);
      checkPresent(stage.issue(session.issueId));
      if (!canCompactSession(session))
        throw apiError({ status: 409, code: 'session_not_idle', message: '会话现在不能压缩上下文' });
      if (session.paused) ready(stage, session, { resumed: true, busy: false });
      const since = stage.now();
      stage.setSession(session, {
        busy: true,
        paused: false,
        compaction: { since },
      });
      const line = stage.addItem(id, {
        kind: 'compaction',
        state: 'running',
        trigger: 'manual',
        seq: session.lastSeq + 1,
        preTokens: null,
        postTokens: null,
        durationMs: null,
      });
      stage.laterFor(id, 4000, () => {
        stage.updateItem(line, {
          state: 'done',
          ...(session.agent === 'claude' && {
            preTokens: session.contextUsage?.usedTokens ?? null,
            postTokens: 9300,
            durationMs: 4000,
          }),
        });
        stage.addItem(id, { kind: 'turn_end', outcome: 'completed', seq: session.lastSeq + 1 });
        stage.setSession(session, { busy: false, compaction: null, contextUsage: null, promptCacheExpiresAt: null });
      });
      return { session: { ...session }, startError: null };
    },
    sendMessage: (sessionId, text) => sendMessage(stage, sessionId, text),
    interrupt: (sessionId) => interrupt(stage, sessionId),
    resumeSession: (sessionId, text) => stage.answer('resumeSession', () => resume(stage, sessionId, text)),
  };
}

/**
 * Starting, or retrying from the beginning with the same text. The answer `startError` of
 * the call that started it decides what happens, as described in "启动的结果". The session runs
 * on the project device.
 * A worktree issue's first start makes its worktree before the session (worktrees.ts).
 */
export function start(
  stage: Stage,
  issue: Issue,
  call: 'createIssue' | 'startIssue' | 'moveIssue',
  targetCategoryId?: string,
): StartResult {
  requireGit(stage, issue.projectId);
  checkUnended(stage, issue.id);
  checkNotQueued(issue);
  if (!['draft', 'error', 'usage_limited'].includes(issue.run.status))
    throw apiError({ status: 409, code: 'issue_not_startable', message: '只有草稿、出错和等待额度的 Issue 可以启动' });
  if (isBlank(issue.description)) {
    throw apiError({ status: 409, code: 'issue_not_startable', message: '描述是空的，写好描述才能启动' });
  }
  if (wrongDevice(stage, issue.projectId, issue.run.deviceId) || wrongDevice(stage, issue.projectId, issue.run.session?.deviceId))
    return { issue, startError: { code: 'issue_device_locked', message: ISSUE_DEVICE_LOCKED } };
  const deviceId = stage.project(issue.projectId).deviceId;
  const provider = providerFailure(stage, issue.run.session ?? issue.run, deviceId);
  if (provider) return { issue, startError: provider };
  // 直接执行 on the main branch waits for it, never asked (fake-server/queue.ts); a retry does not.
  if (!issue.run.session && issue.run.initialKind === 'default') {
    const blockers = placeCheck(stage, issue, { queue: true });
    if (blockers) {
      if (targetCategoryId) issue.board.categoryId = targetCategoryId;
      return { issue: queueUp(stage, issue, 'start', deviceId, blockers), startError: null };
    }
  }
  const placement = placeSession(stage, issue);
  const answer = stage.world.answers[call];
  const startError = answer && 'startError' in answer ? answer.startError : null;
  if (
    startError &&
    [
      'dispatcher_offline',
      'agent_not_found',
      'agent_not_authenticated',
      'unsupported_agent_version',
      'model_unavailable',
      'effort_unsupported',
      'capability_unavailable',
      // Creating the worktree before the first session (S1): nothing is started, the issue stays.
      'worktree_no_target',
      'worktree_branch_exists',
      'worktree_path_exists',
      'issue_device_locked',
      'worktree_missing',
    ].includes(startError.code)
  )
    return { issue, startError };
  // A worktree issue's first start makes its worktree (S1); one whose directory is gone does not start.
  const lost = placeWorktree(stage, issue);
  if (lost) return { issue, startError: lost };

  // Starting again is from the beginning with the same first message, made the way it was made
  // (a merge session's from the merge prompt, `origin: merge`). The first time, it is put together by
  // @vibench/prompts from the issue as saved, the way the new-issue preview puts it together from the
  // form (projects.ts): a design session is sent the design prompt with the description in it, a
  // planning session without plan mode the planning prompt, the others the description.
  const opening = issue.run.session ? openingMessage(stage, issue.run.session.id) : undefined;
  const composed = opening
    ? undefined
    : composeLaunch({
        message: initialInput(stage, {
          issue,
          initialKind: issue.run.initialKind,
          planMode: issue.run.initialKind === 'planning' && issue.run.planMode,
          agent: issue.run.agent,
          designSkills: issue.run.designSkills,
          description: issue.description,
        }),
      });
  const prompt = opening?.text ?? composed!.text;
  const origin = opening ? opening.origin : (composed!.origin ?? undefined);
  const trigger = issue.run.session ? 'retry' : 'start';
  const session = launch(stage, issue, placement);
  record(
    stage,
    issue.id,
    'session_started',
    {
      name: session.name,
      trigger,
      agent: session.agent ?? 'claude',
      model: session.model ?? null,
      effort: session.effort ?? null,
    },
    session.id,
  );
  if (targetCategoryId) stage.setIssue(issue, { board: { categoryId: targetCategoryId } });
  session.startedAt = null;
  // From the beginning, with an empty context: what the last run had in it is gone.
  session.contextUsage = null;
  const first = stage.addItem(session.id, {
    kind: 'user_message',
    seq: null,
    text: prompt,
    delivery: 'pending',
    ...(origin != null && { origin }),
  });
  if (startError) {
    stage.updateItem(first, { delivery: 'failed', error: startError.detail ?? startError.message });
    endSession(stage, session, {
      status: 'failed',
      endReason: 'failed',
      errorMessage: startError.message,
      errorDetail: startError.detail ?? null,
      canResume: false,
    });
    stage.setIssue(issue, { run: { status: 'error', errorText: startError.detail ?? startError.message } });
    return { issue, startError };
  }
  stage.received.push(prompt);
  stage.laterFor(session.id, 300, () => stage.updateItem(first, { delivery: 'delivered' }));
  stage.laterFor(session.id, 700, () => ready(stage, session, { resumed: false, busy: true }));
  stage.laterFor(session.id, 900, () => reply(stage, session));
  return { issue, startError: null };
}

/** The first message a session was given, whoever made it. */
function openingMessage(stage: Stage, sessionId: string): UserMessageItem | undefined {
  return stage.items(sessionId).find((item): item is UserMessageItem => item.kind === 'user_message');
}

export const ISSUE_DEVICE_LOCKED = 'Issue 只能在主设备上运行';

export function wrongDevice(
  stage: Stage,
  projectId: string,
  deviceId: string | null | undefined,
): boolean {
  return deviceId != null && deviceId !== stage.project(projectId).deviceId;
}

export function placeSession(stage: Stage, issue: Issue) {
  return { deviceId: stage.project(issue.projectId).deviceId, systemAppend: null };
}

/**
 * What the session is said to do, as the server checks it: one line of at most 200 characters,
 * blank being none. Any session's, an ended issue's too: it is only a description.
 */
function retitle(stage: Stage, sessionId: string, title: string | null): Session {
  const session = stage.session(sessionId);
  if (title !== null && !isBlank(title)) {
    if (/[\r\n\u2028\u2029]/.test(title))
      throw apiError({ status: 400, code: 'invalid_request', message: 'title只能是一行' });
    if ([...title].length > 200)
      throw apiError({ status: 400, code: 'invalid_request', message: 'title不能超过 200 个字符' });
  }
  stage.setSession(session, { title: title === null || isBlank(title) ? null : title });
  return { ...session };
}

function resume(stage: Stage, sessionId: string, text: string | undefined): StartResult {
  const session = stage.session(sessionId);
  const issue = stage.issue(session.issueId);
  checkUnended(stage, issue.id);
  checkWritable(session);
  if (!session.canResume) {
    throw apiError({ status: 409, code: 'session_not_resumable', message: '会话正在运行，不能恢复' });
  }
  // Not in a worktree whose directory is gone (S3): rebuild it first.
  checkPresent(issue);
  const refused = providerFailure(stage, session, session.deviceId);
  if (refused) return { issue, startError: refused };
  const answer = stage.world.answers.resumeSession;
  if (answer && 'startError' in answer) {
    // The issue goes into error only when its main session could not be resumed.
    if (answer.startError.code !== 'dispatcher_offline' && isMain(stage, session)) {
      stage.setIssue(issue, {
        run: { status: 'error', errorText: answer.startError.detail ?? answer.startError.message },
      });
    }
    return { issue, startError: answer.startError };
  }
  restart(stage, session);
  clearInput(stage, session.id, 'resume');
  record(
    stage,
    issue.id,
    'session_started',
    {
      name: session.name,
      trigger: 'resume',
      agent: session.agent ?? 'claude',
      model: session.model ?? null,
      effort: session.effort ?? null,
      ...(text === undefined ? {} : { text: text.slice(0, 300) }),
    },
    session.id,
  );
  stage.laterFor(session.id, 600, () => ready(stage, session, { resumed: true, busy: text !== undefined }));
  if (text !== undefined) {
    stage.received.push(text);
    const message = stage.addItem(sessionId, { kind: 'user_message', seq: null, text, delivery: 'pending' });
    stage.laterFor(session.id, 700, () => stage.updateItem(message, { delivery: 'delivered' }));
    stage.laterFor(session.id, 900, () => reply(stage, session));
  }
  return { issue, startError: null };
}

async function sendMessage(stage: Stage, sessionId: string, text: string): Promise<SendMessageResult> {
  await stage.wait();
  const session = stage.session(sessionId);
  checkUnended(stage, session.issueId);
  checkWritable(session);
  if (!isAlive(session))
    throw apiError({ status: 409, code: 'session_not_running', message: '会话的进程不在了，先恢复' });
  checkPresent(stage.issue(session.issueId));
  checkNotCompacting(session);
  const answer = stage.world.answers.sendMessage;
  if (answer && 'hang' in answer) return new Promise(() => undefined);
  if (answer && 'fail' in answer && answer.fail.refused) throw apiError(answer.fail);
  // The user's own message takes over: the wait for the usage limit is over.
  if (session.usageLimit) stage.setSession(session, { usageLimit: null });
  const message = stage.addItem(sessionId, { kind: 'user_message', seq: null, text, delivery: 'pending' });
  if (answer && 'fail' in answer) {
    stage.laterFor(session.id, 200, () =>
      stage.updateItem(message, { delivery: 'failed', error: answer.fail.detail ?? answer.fail.message }),
    );
    throw apiError(answer.fail);
  }
  stage.received.push(text);
  stage.laterFor(session.id, 300, () => {
    stage.updateItem(message, { delivery: 'delivered' });
    voidWaitingPlans(stage, session.id);
    stage.setSession(session, { busy: true });
    const issue = stage.issue(session.issueId);
    // A message the main session took clears the issue's error, or takes it back from waiting for
    // verification or a merge; an older session's leaves the issue alone. Only a merge session's keeps
    // the issue in To Merge.
    if (
      isMain(stage, session) &&
      ['error', 'usage_limited', 'pending_acceptance', 'pending_merge'].includes(issue.run.status)
    )
      stage.setIssue(issue, {
        board: { categoryId: stage.firstCategory(issue.projectId, 'in_progress').id },
        run: { status: 'running', errorText: null, ...(session.source !== 'merge' && { toMergeAt: null }) },
      });
  });
  stage.laterFor(session.id, 500, () => reply(stage, session));
  return { item: { ...(message as UserMessageItem) } };
}

/**
 * A new turn begins: a plan request not native that still waits (the Reporter's, spec B) is void, its
 * version 已作废, as the server's applyAgentPlans cancels it. A native one waits on the agent instead.
 */
function voidWaitingPlans(stage: Stage, sessionId: string): void {
  for (const item of stage.items(sessionId)) {
    if (item.kind !== 'request') continue;
    const { state, request } = item as RequestItem;
    if (state === 'pending' && request.kind === 'plan' && !request.native)
      stage.updateItem(item, { state: 'cancelled' });
  }
}

/** The interrupt line goes up at once; the turn ends when the dispatcher confirms. */
async function interrupt(stage: Stage, sessionId: string): Promise<Session> {
  await stage.wait();
  const session = stage.session(sessionId);
  checkUnended(stage, session.issueId);
  checkWritable(session);
  if (!isAlive(session))
    throw apiError({ status: 409, code: 'session_not_running', message: '会话的进程不在了，先恢复' });
  const line = stage.addItem(sessionId, { kind: 'interrupt', seq: null });
  const answer = stage.world.answers.interrupt;
  if (answer && 'hang' in answer) return new Promise(() => undefined);
  if (answer && 'fail' in answer) {
    stage.updateItem(line, { error: answer.fail.detail ?? answer.fail.message });
    throw apiError(answer.fail);
  }
  if (session.busy) {
    stage.cancelSessionWork(sessionId);
    const compacting = session.compaction;
    if (compacting) {
      const running = stage.items(sessionId).findLast((item) => item.kind === 'compaction');
      if (running) stage.updateItem(running, { state: 'failed', error: '压缩被打断' });
      stage.setSession(session, { compaction: null });
    }
    settle(stage, sessionId);
    stage.addItem(sessionId, {
      kind: 'turn_end',
      seq: session.lastSeq + 1,
      outcome: 'interrupted',
      subtype: 'error_during_execution',
      durationMs: 4210,
      numTurns: 1,
    });
    stage.setSession(session, { busy: false });
    const a = (stage.world.activities ?? []).findLast((a) => a.kind === 'interrupt' && a.sessionItemId === line.id);
    // Only the main session's interrupt is something the issue waits on.
    if (!compacting && isMain(stage, session)) attend(stage, stage.issue(session.issueId), 'interrupted', a);
  }
  return { ...session };
}

/** An Issue session's items, or those of a Coordinator's `as_` session: 404 for one nobody has. */
function itemsOfSession(stage: Stage, sessionId: string): Item[] {
  if (!sessionId.startsWith('as_')) return stage.items(sessionId);
  const items = coordinatorSessionItems(stage, sessionId);
  if (!items) throw notFound();
  return items;
}

export function listItems(stage: Stage, sessionId: string, query: ItemsQuery = {}): ItemPage {
  stage.timelineReads.push({ sessionId, query });
  const limit = query.limit ?? PAGE_LIMIT;
  const all = itemsOfSession(stage, sessionId);
  const page = (items: Item[], hasMore: boolean): ItemPage => {
    const first = items[0];
    return { items, hasMore, turnsBefore: first ? turnsBefore(all, first.id) : 0 };
  };
  if (query.after !== undefined) {
    const later = all.filter((item) => item.id > query.after!);
    return page(later.slice(0, limit), later.length > limit);
  }
  const earlier = query.before === undefined ? all : all.filter((item) => item.id < query.before!);
  return page(earlier.slice(-limit), earlier.length > limit);
}

/**
 * A request claude no longer waits for is answered with a message of the server's making: to the
 * process when it is there, with a resume when it is gone. Returns how long until claude has it.
 */
export function passOn(stage: Stage, session: Session, text: string, origin: string): number {
  checkUnended(stage, session.issueId);
  const resumes = !isAlive(session);
  if (resumes && !session.canResume) throw notRunning();
  if (resumes) {
    const refused = providerFailure(stage, session, session.deviceId);
    if (refused) throw apiError({ status: 409, ...refused });
    restart(stage, session);
    stage.laterFor(session.id, 600, () => ready(stage, session, { resumed: true, busy: true }));
  }
  const message = stage.addItem(session.id, { kind: 'user_message', seq: null, text, delivery: 'pending', origin });
  stage.laterFor(session.id, 300, () => {
    stage.updateItem(message, { delivery: 'delivered' });
    if (!resumes) stage.setSession(session, { busy: true });
  });
  return resumes ? 600 : 300;
}

// ---- what claude does ----

/** claude is ready: busy when a message is on its way, otherwise waiting for one. */
export function ready(stage: Stage, session: Session, { resumed, busy }: { resumed: boolean; busy: boolean }): void {
  if (ended(stage.issue(session.issueId))) return;
  stage.addItem(session.id, {
    kind: 'session_started',
    seq: session.lastSeq + 1,
    resumed,
    model: session.model ?? undefined,
  });
  stage.setSession(session, {
    observedModel: session.model ?? null,
    authSource: session.agent === 'claude' ? (session.provider === 'api' ? 'apiKeyHelper' : 'oauth') : null,
    authMismatch: false,
  });
  stage.setSession(session, { status: 'running', busy, startedAt: session.startedAt ?? stage.now() });
}

export function reply(stage: Stage, session: Session): void {
  if (ended(stage.issue(session.issueId))) return;
  stage.setSession(session, { status: 'running', busy: true });
  stage.laterFor(session.id, 500, () => {
    if (!ended(stage.issue(session.issueId)))
      stage.addItem(session.id, { kind: 'assistant_text', seq: session.lastSeq + 1, text: '收到。' });
  });
  stage.laterFor(session.id, 800, () => {
    if (ended(stage.issue(session.issueId))) return;
    stage.addItem(session.id, {
      kind: 'turn_end',
      seq: session.lastSeq + 1,
      outcome: 'completed',
      subtype: 'success',
      durationMs: 1300,
      numTurns: 1,
    });
    stage.setSession(session, { busy: false });
  });
}

/** A turn is over: calls still running never finish, waiting requests are void. A scene without the session's timeline has none. */
export function settle(stage: Stage, sessionId: string): void {
  for (const item of stage.world.items[sessionId] ?? []) {
    if (item.kind === 'tool_call' && (item as ToolCallItem).state === 'running')
      stage.updateItem(item, { state: 'unfinished' });
    if (item.kind === 'request' && (item as RequestItem).state === 'pending')
      stage.updateItem(item, { state: 'cancelled' });
  }
}

// ---- the session ----

/** A new session runs where `placement` says, the master unless given; an existing one stays where it was. */
export function launch(
  stage: Stage,
  issue: Issue,
  placement: { deviceId: string; systemAppend: string | null } = placeSession(stage, issue),
): Session {
  if (issue.run.session) stage.cancelSessionWork(issue.run.session.id);
  const now = stage.now();
  const session: Session = issue.run.session ?? {
    id: stage.newSessionId(),
    issueId: issue.id,
    deviceId: placement.deviceId,
    systemAppend: placement.systemAppend,
    delivery: null,
    status: 'starting',
    busy: false,
    backgroundStop: null,
    // Only a planning session plans; it is named, and its purpose is, the initial session's kind.
    planMode: issue.run.initialKind === 'planning' && issue.run.planMode,
    name: issue.run.initialKind,
    // 直接执行 changes code; planning and design do not.
    writesCode: issue.run.initialKind === 'default',
    title: issue.title,
    goal: null,
    source: 'start',
    purpose: issue.run.initialKind,
    sessionNote: null,
    turns: 0,
    report: null,
    summary: null,
    verification: null,
    review: null,
    agent: issue.run.agent,
    provider: providerOf(issue.run) ?? null,
    authSource: null,
    authMismatch: false,
    model: issue.run.model,
    effort:
      issue.run.effort ??
      stage.world.agents
        .find((a) => a.agent === issue.run.agent)
        ?.inspection?.models.find((m) => m.id === issue.run.model)?.defaultEffort ??
      null,
    // A design session with its skills carries them, this session alone (withDesignSkills).
    claudeRuntime:
      issue.run.initialKind === 'design' && issue.run.designSkills
        ? withDesignSkills(sessionRuntime(stage, issue, issue.run.agent))
        : sessionRuntime(stage, issue, issue.run.agent),
    observedModel: null,
    previousSessionId: null,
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
    usageLimit: null,
    contextUsage: null,
    promptCacheExpiresAt: null,
    compaction: null,
    readOnly: null,
    pendingInputs: [],
  };
  stage.world.items[session.id] ??= [];
  Object.assign(session, {
    status: 'starting',
    authSource: null,
    authMismatch: false,
    busy: true,
    backgroundStop: null,
    canResume: false,
    paused: false,
    endReason: null,
    errorMessage: null,
    errorDetail: null,
    endedAt: null,
    // Retrying, resuming or continuing: whatever waited for the usage limit is over.
    usageLimit: null,
    updatedAt: now,
  });
  // A new session goes after the issue's earlier ones, as the server lists them. Work going on in
  // any but a merge session takes the issue out of To Merge.
  stage.setIssue(issue, {
    run: {
      status: 'running',
      errorText: null,
      ...(session.source !== 'merge' && { toMergeAt: null }),
      session,
      sessions: stage.sessionsOf({ ...issue, run: { ...issue.run, session } }),
    },
  });
  if (['error', 'reopened', 'usage_limit'].includes(issue.run.attention?.reason ?? '')) clearAttention(stage, issue);
  return session;
}

/**
 * A session whose process is gone can be resumed once its agent reported the session's id, the
 * older ones of an issue too (server-api「主会话与旧会话」).
 */
export function resumable(session: Session): boolean {
  return session.agentSessionId !== null;
}

/**
 * The agent of the session is at work, as the server tells it before a merge, a new session or the
 * execution of an older session's plan: its turn goes on (waiting for an answer too) or it has
 * background tasks. `world.sessionWork` says which when a story needs it; otherwise `busy`.
 */
export function agentBusy(stage: Stage, session: Session): boolean {
  const work = stage.world.sessionWork?.[session.id];
  return work ? work.turnActive || work.backgroundTasks > 0 : session.busy;
}

/** The issue's main session: the newest, the one its state and what it waits on follow. */
function isMain(stage: Stage, session: Session): boolean {
  return stage.issue(session.issueId).run.session?.id === session.id;
}

/**
 * A session whose process is gone starts again where it was. The main session takes the issue
 * with it, as launch does; an older one does not touch the issue, its main session or what the
 * issue waits on (server-api「主会话与旧会话」).
 */
function restart(stage: Stage, session: Session): void {
  if (isMain(stage, session)) {
    launch(stage, stage.issue(session.issueId));
    return;
  }
  stage.cancelSessionWork(session.id);
  stage.setSession(session, {
    status: 'starting',
    authSource: null,
    authMismatch: false,
    busy: true,
    backgroundStop: null,
    canResume: false,
    paused: false,
    endReason: null,
    errorMessage: null,
    errorDetail: null,
    endedAt: null,
    usageLimit: null,
  });
}

export function endSession(stage: Stage, session: Session, changes: Partial<Session>): void {
  stage.cancelSessionWork(session.id);
  stage.setSession(session, { busy: false, endedAt: stage.now(), ...changes });
}

/** Only the main session (the newest) continues after the usage limit, or has its continue cancelled. */
export function checkNewest(stage: Stage, session: Session): void {
  if (isMain(stage, session)) return;
  throw apiError({
    status: 409,
    code: 'session_superseded',
    message: '已有更新的会话接着做，只有主会话可以这样做',
  });
}

export function notRunning(): ApiError {
  return apiError({ status: 409, code: 'session_not_running', message: '会话的进程不在了，先恢复' });
}
