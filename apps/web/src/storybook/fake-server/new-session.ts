import { requireGit } from './project-git.ts';
import type { ApiClient } from '@/lib/api/client.ts';
import type { CreateSessionInput, Issue, Session, StartResult } from '@/lib/api/types.ts';
import { isBlank } from '@/lib/forms.ts';
import { providerOf } from '@/lib/claude-provider.ts';
import { providerFailure } from './claude-api.ts';
import { clearAttention, record } from './activities.ts';
import { composeLaunch } from '@vibench/prompts';
import { systemInput } from './prompts.ts';
import { lineProblem } from './session-templates.ts';
import { NAME_MAX, nextName } from './session-names.ts';
import { ISSUE_DEVICE_LOCKED, agentBusy, endSession, ready, reply, resumable, settle } from './sessions.ts';
import { apiError, isAlive, openedOn, type Stage } from './stage.ts';
import { designSkillsOn, sessionRuntime, withDesignSkills } from './claude-runtime.ts';
import { checkUnended } from './workbench.ts';
import { checkPresent } from './worktrees.ts';
import { checkNotQueued, placeCheck, queueUp } from './queue.ts';

// Adding a session to an issue (kb/docs/server-api.md「新建会话」, S1's createSession): checked in the
// server's order; the main session's process stopped (only with `interrupt` while it works, which a
// turn that waits for an answer counts as); the new session the main one, where the main session ran,
// its name, Goal and first message exactly as sent (a name left out numbered by its template, as the
// server's session-names.ts does; the title it no longer takes not kept), source from kind (otherwise
// manual), its note from the user's session_note prompt with the issue's materials as they are now.
// Older sessions go on as they are; whatever the issue waited for ends.
// The new session's first message is the user's: no origin. A startError of world.answers.createSession
// leaves the new session failed and the issue in error, as a start that failed does; retrying it
// (startIssue) sends the same first message. `purpose: 'planning'` (the 规划 template) makes a
// planning session, in plan mode (session-kinds spec A「新建会话的「规划」模板」). `purpose: 'design'`
// (the 设计 template, kb/plans/2026-11-10-new-session-design-template.md) makes a design session
// without plan mode; with `designSkills` (the issue's setting when left out) and Claude, only this
// session's snapshot carries the design skills (withDesignSkills), the issue's setting is not changed.

export function newSessionCalls(stage: Stage): Pick<ApiClient, 'createSession'> {
  return {
    createSession: (issueId, input) => {
      stage.sessionCreates.push({ issueId, input: structuredClone(input) });
      return stage.answer('createSession', () => create(stage, stage.issue(issueId), input));
    },
  };
}

function create(stage: Stage, issue: Issue, input: CreateSessionInput): StartResult {
  requireGit(stage, issue.projectId);
  body(input);
  checkUnended(stage, issue.id);
  checkNotQueued(issue);
  const main = issue.run.session;
  if (!main) throw apiError({ status: 409, code: 'issue_not_startable', message: 'Issue 还没有启动过，先启动它' });
  checkPresent(issue);
  const deviceId = stage.project(issue.projectId).deviceId;
  if (main.deviceId !== deviceId) throw apiError({ status: 409, code: 'issue_device_locked', message: ISSUE_DEVICE_LOCKED });
  const device = stage.world.devices.find((held) => held.id === deviceId);
  if (!device?.online) throw apiError({ status: 503, code: 'dispatcher_offline', message: 'Dispatcher 不在线' });
  if (agentBusy(stage, main) && !input.interrupt)
    throw apiError({ status: 409, code: 'issue_busy', message: 'Agent 正在工作，确认后会先打断再新建会话' });
  if (input.agent === 'claude' && device.claudeGuard && device.claudeGuard.state !== 'clear')
    throw apiError({ status: 409, code: 'claude_halted', message: 'Claude 已暂停，等待保护解除后手动恢复' });
  // A session that changes code on the main branch waits for it (fake-server/queue.ts).
  const writesCode = input.kind === 'verification' || (input.kind === undefined && input.writesCode === true);
  const blockers = writesCode ? placeCheck(stage, issue, input) : undefined;
  const name = input.name ?? nextName(stage, issue, input.templateId);
  if (blockers) {
    if (agentBusy(stage, main))
      throw apiError({ status: 409, code: 'issue_busy', message: 'Agent 正在工作，等它停下或打断后再排队' });
    queueUp(stage, issue, 'session', deviceId, blockers, { sessionName: name });
    return { issue: structuredClone(issue), startError: null };
  }
  const answer = stage.world.answers.createSession;
  const refused = providerFailure(stage, input, deviceId);
  if (refused) throw apiError({ status: 409, ...refused });
  const startError = answer && 'startError' in answer ? answer.startError : null;

  // Only the main session stops; a turn under way ends unfinished, as an interrupt leaves it.
  if (isAlive(main)) {
    settle(stage, main.id);
    stage.addItem(main.id, { kind: 'session_ended', seq: main.lastSeq + 1, reason: 'stopped', exitCode: 0 });
    endSession(stage, main, {
      status: 'ended',
      endReason: 'stopped',
      exitCode: 0,
      canResume: resumable(main),
      usageLimit: null,
    });
  } else stage.setSession(main, { usageLimit: null });

  // Its first message is what the user wrote; the note is put together with it (@vibench/prompts).
  const { sessionNote } = composeLaunch({
    message: { kind: 'manual', text: input.prompt },
    system: systemInput(stage, issue, null, {
      name,
      title: null,
      goal: input.goal,
      deviceId,
      source: input.kind ?? 'manual',
      planMode: input.planMode ?? false,
    }),
  });
  const now = stage.now();
  const next: Session = {
    id: stage.newSessionId(),
    issueId: issue.id,
    status: 'starting',
    busy: true,
    backgroundStop: null,
    planMode: input.planMode ?? false,
    name,
    writesCode: input.kind === 'verification' || (input.kind === undefined && input.writesCode === true),
    title: null,
    goal: input.goal,
    source: input.kind ?? 'manual',
    purpose: input.purpose ?? null,
    sessionNote,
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
    previousSessionId: main.id,
    deviceId,
    systemAppend: main.systemAppend,
    delivery: null,
    agent: input.agent,
    provider: providerOf(input) ?? null,
    authSource: null,
    authMismatch: false,
    ...openedOn(stage, input),
    claudeRuntime: appendRuntime(stage, issue, input),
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
  (stage.world.sessionTemplateIds ??= {})[next.id] = input.templateId;
  stage.setIssue(issue, {
    run: {
      session: next,
      sessions: [...stage.sessionsOf(issue), next],
      status: 'running',
      errorText: null,
      // A new session (rework too) takes the issue out of To Merge, back to In Progress.
      toMergeAt: null,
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
      agent: next.agent,
      model: next.model,
      effort: next.effort,
    },
    next.id,
  );
  const first = stage.addItem(next.id, { kind: 'user_message', seq: null, text: input.prompt, delivery: 'pending' });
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
  stage.received.push(input.prompt);
  stage.laterFor(next.id, 300, () => stage.updateItem(first, { delivery: 'delivered' }));
  stage.laterFor(next.id, 700, () => ready(stage, next, { resumed: false, busy: true }));
  stage.laterFor(next.id, 900, () => reply(stage, next));
  return { issue, startError: null };
}

/** The snapshot of a new session; a design session with the design skills also carries them. */
function appendRuntime(stage: Stage, issue: Issue, input: CreateSessionInput) {
  const runtime = sessionRuntime(stage, issue, input.agent);
  return input.purpose === 'design' && designSkillsOn(input.agent, input.designSkills ?? issue.run.designSkills)
    ? withDesignSkills(runtime)
    : runtime;
}

/** What the server takes as a template's id (its createSessionBody's TEMPLATE_ID). */
const TEMPLATE_ID = /^(?:blank|planning|design|rework|verification|review|stp_[0-9A-HJKMNP-TV-Z]{26})$/;

/** The server's longest Goal (SESSION_GOAL_MAX), characters as seen. */
const GOAL_MAX = 2000;

/**
 * The request schema's checks, as the server's route makes them (zod, then sessionNameError): each
 * field's own, all of them, the agent's, the model's, the effort's and the switches' too. A field of the
 * wrong type or with a value not among the allowed ones stops
 * there; one with the wrong content (blank, empty, too long, not one line, not an id's shape) lets the request
 * as a whole be checked too: plan mode where it does not go, the template, kind and purpose saying the
 * same (API 75: 验证 and Code Review their kind, 规划 and 设计 their purpose, the others neither),
 * designSkills only with 设计. The code is picked by what is among them all: the Goal 422
 * invalid_session_goal, else the name 422 invalid_session_name, else plan mode 422 invalid_request,
 * else 400 invalid_request.
 */
function body(input: CreateSessionInput): void {
  const goal = goalProblem(input.goal);
  const name =
    input.name === undefined
      ? undefined
      : textProblem('name', input.name, (text) => lineProblem('name', text, NAME_MAX, 'name'));
  const fields = [
    goal,
    name,
    textProblem('templateId', input.templateId, (text) =>
      TEMPLATE_ID.test(text)
        ? undefined
        : '✖ templateId 是 blank、内置模板的 id 或自己模板的 stp_ id\n  → at templateId',
    ),
    input.kind !== undefined && input.kind !== 'verification' && input.kind !== 'review'
      ? { message: '✖ 未知的会话 kind\n  → at kind', stops: true }
      : undefined,
    input.purpose !== undefined && input.purpose !== 'planning' && input.purpose !== 'design'
      ? { message: '✖ 未知的会话 purpose\n  → at purpose', stops: true }
      : undefined,
    input.title === undefined || input.title === null
      ? undefined
      : textProblem('title', input.title, (text) =>
          isBlank(text) ? undefined : lineProblem('title', text, 200, 'title'),
        ),
    textProblem('prompt', input.prompt, (text) =>
      isBlank(text) ? '✖ 第一条消息不能为空或只有空白\n  → at prompt' : undefined,
    ),
    input.agent !== 'claude' && input.agent !== 'codex' && input.agent !== 'agy'
      ? { message: '✖ 未知的 agent\n  → at agent', stops: true }
      : undefined,
    textProblem('model', input.model, (text) => filledProblem('model', text)),
    input.effort === undefined || input.effort === null
      ? undefined
      : textProblem('effort', input.effort, (text) => filledProblem('effort', text)),
    ...SWITCHES.map((path) => switchProblem(path, input[path])),
  ].filter((problem) => problem !== undefined);
  const checked = !fields.some((problem) => problem.stops);
  const planMode = checked
    ? [
        !input.purpose && input.kind && input.planMode
          ? '✖ 验证和 Code Review 会话不能使用 plan mode\n  → at planMode'
          : undefined,
        input.purpose === 'design' && input.planMode ? '✖ 设计会话不用 plan mode\n  → at planMode' : undefined,
      ].filter((problem) => problem !== undefined)
    : [];
  const whole = checked
    ? [
        input.purpose && input.kind ? '✖ 规划和设计会话不能同时指定 kind' : undefined,
        templateAgrees(input)
          ? undefined
          : '✖ templateId 和 kind、purpose 不一致：验证、Code Review 模板带同名的 kind，规划、设计模板带同名的 purpose，其他模板两个都不带\n  → at templateId',
        input.designSkills !== undefined && input.purpose !== 'design' ? '✖ designSkills 只用于设计会话' : undefined,
      ].filter((problem) => problem !== undefined)
    : [];
  const problems = [...fields.map((problem) => problem.message), ...whole, ...planMode];
  if (problems.length) {
    const code = goal ? 'invalid_session_goal' : name ? 'invalid_session_name' : 'invalid_request';
    throw apiError({ status: goal || name || planMode.length ? 422 : 400, code, message: problems.join('\n') });
  }
  if (input.writesCode && (input.planMode || input.purpose !== undefined || input.kind === 'review'))
    throw apiError({
      status: 400,
      code: 'invalid_request',
      message: '改代码的会话不能是 plan mode、规划、设计或 Code Review',
    });
}

/** What a field's own check says, and whether it stops the request's own checks (a value of the wrong type). */
interface FieldProblem {
  message: string;
  stops: boolean;
}

/** A field that must be a string: not one stops the checks; one is checked by `content`, which does not. */
function textProblem(
  path: string,
  value: unknown,
  content: (text: string) => string | undefined,
): FieldProblem | undefined {
  if (typeof value !== 'string')
    return {
      message: `✖ Invalid input: expected string, received ${value === null ? 'null' : typeof value}\n  → at ${path}`,
      stops: true,
    };
  const message = content(value);
  return message === undefined ? undefined : { message, stops: false };
}

/** The request's switches: true or false when given. */
const SWITCHES = ['designSkills', 'planMode', 'interrupt', 'writesCode', 'queue', 'acknowledgeMainBusy'] as const;

/** A switch given as something else than true or false stops the checks. */
function switchProblem(path: string, value: unknown): FieldProblem | undefined {
  if (value === undefined || typeof value === 'boolean') return undefined;
  return {
    message: `✖ Invalid input: expected boolean, received ${value === null ? 'null' : typeof value}\n  → at ${path}`,
    stops: true,
  };
}

/** A string that must not be empty (the model, the effort): the wrong content, which does not stop the checks. */
function filledProblem(path: string, text: string): string | undefined {
  return text === '' ? `✖ Too small: expected string to have >=1 characters\n  → at ${path}` : undefined;
}

/** The Goal as the schema has it: there, not blank, at most GOAL_MAX characters as seen. */
function goalProblem(goal: unknown): FieldProblem | undefined {
  return textProblem('goal', goal, (text) => {
    if (isBlank(text)) return '✖ Goal不能为空或只有空白\n  → at goal';
    if ([...text].length > GOAL_MAX) return `✖ Goal不能超过 ${GOAL_MAX} 个字符\n  → at goal`;
    return undefined;
  });
}

/** The kind and purpose the template makes (the server's templateMakes) are the ones asked for. */
function templateAgrees(input: CreateSessionInput): boolean {
  const { templateId } = input;
  const kind = templateId === 'verification' || templateId === 'review' ? templateId : undefined;
  const purpose = templateId === 'planning' || templateId === 'design' ? templateId : undefined;
  return input.kind === kind && input.purpose === purpose;
}
