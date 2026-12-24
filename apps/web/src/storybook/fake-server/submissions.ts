import type { AgentId, ClaudeProvider } from '@vibench/http';
import { knownProvider, providerOf } from '@/lib/claude-provider.ts';
import type { ApiClient } from '@/lib/api/client.ts';
import type {
  VerificationSubmission,
  VerificationVerdict,
  AgentDefaultKind,
  ArtifactSubmission,
  AttentionReason,
  DeleteArtifactsResponse,
  FollowUpKind,
  Issue,
  IssueRun,
  IssueActivity,
  Item,
  ReviewSubmission,
  Session,
  Submission,
  SubmissionKind,
  TurnEndItem,
  UserMessageItem,
} from '@/lib/api/types.ts';
import { BUILT_IN_EXECUTION } from '@/lib/agent-picker.ts';
import { isBlank } from '@/lib/forms.ts';
import { EMPTY_REPORT } from '../report-fixture.ts';
import { attend, clearAttention, ended, record } from './activities.ts';
import { addVersion, type FileIds, holdFile, refOf } from './files.ts';
import { composeLaunch } from '@vibench/prompts';
import { verificationInput, CLI_PATH, reviewInput, workdirOf } from './prompts.ts';
import { endSession, ready, resumable, settle } from './sessions.ts';
import { apiError, isAlive, openedOn, type Stage } from './stage.ts';
import { checkUnended } from './workbench.ts';
import { sessionRuntime } from './claude-runtime.ts';
import { providerFailure } from './claude-api.ts';
import { nextName } from './session-names.ts';
import type { VerificationSubmit, ReviewSubmit, SubmittedFile } from './world.ts';

// The submissions (kb/docs/server-api.md「提交」): a verification, a Code Review, a batch of artifacts,
// what the follow-ups ask for and start, and what comes of a verdict. Reporter makes them on the real
// server; here a story or a scene does: `submit`, `submitReview`, `uploadArtifacts` and `handoff`
// stand in for the commands sessions used before Reporter (POST /agent/v1/submissions, …/reviews,
// …/artifacts, …/handoff), kept to make the data in the stories' own steps; their answers are no
// part of the contract any more. Not HTTP fields of the issue: the follow-up request is local state
// to time the follow-ups.

const VERIFICATION_TITLE = '按需求和 plan 验证';

/** The title of a Code Review session, as the server gives it. */
const REVIEW_TITLE = 'Code Review';

/** How long after the requesting session's turn the follow-up starts. */
const START_MS = 100;

export function submissionCalls(stage: Stage): Pick<ApiClient, 'listSubmissions' | 'deleteArtifacts'> {
  return {
    listSubmissions: (issueId) =>
      stage.answer('listSubmissions', () => structuredClone(submissionsOf(stage, stage.issue(issueId)))),
    deleteArtifacts: (issueId, submissionId) => {
      return stage.answer('deleteArtifacts', () => deleteArtifacts(stage, issueId, submissionId));
    },
  };
}

/**
 * A batch of artifacts the agent submitted is deleted (kb/plans/2026-11-24-delete-plan-version-and-artifact-batch.md)
 * with the artifact versions it brought: an artifact left without a version goes as a whole, the
 * others keep the rest and their numbers are not used again. Its 交了产物 goes and one records the
 * deletion; its session's report no longer lists it. A verification or a Code Review is 422; an ended
 * issue 409. The files on the device stay.
 */
function deleteArtifacts(stage: Stage, issueId: string, submissionId: string): DeleteArtifactsResponse {
  checkUnended(stage, issueId);
  const issue = stage.issue(issueId);
  const submission = submissionsOf(stage, issue).find((held) => held.id === submissionId);
  if (!submission) throw apiError({ status: 404, code: 'not_found', message: '提交不存在' });
  if (submission.kind !== 'artifacts')
    throw apiError({ status: 422, code: 'invalid_request', message: '只能删除产物批次' });
  const fileIds = new Set(submission.files.map((file) => file.id));
  const brought = (version: { file: { id: string } | null }) => version.file !== null && fileIds.has(version.file.id);
  const touched = stage.world.issueItems.filter(
    (item) => item.issueId === issueId && item.type === 'artifact' && item.versions.some(brought),
  );
  const emptied = touched.filter((item) => item.versions.every(brought));
  const kept = touched.filter((item) => !emptied.includes(item));
  const versionIds = kept.flatMap((item) => item.versions.filter(brought).map((version) => version.id));
  for (const item of kept) item.versions = item.versions.filter((version) => !brought(version));
  stage.world.issueItems = stage.world.issueItems.filter((item) => !emptied.includes(item));
  stage.world.submissions = stage.world.submissions?.filter((held) => held.id !== submissionId);
  for (const id of fileIds) {
    delete stage.world.files?.[id];
    stage.goneFiles.add(id);
  }
  stage.world.activities = stage.world.activities?.filter(
    (activity) =>
      !(
        activity.kind === 'artifacts_submitted' &&
        (activity.data as Record<string, unknown>).submissionId === submissionId
      ),
  );
  if (versionIds.length) stage.push({ type: 'issue.item.versions.deleted', issueId, versionIds });
  for (const item of emptied) stage.push({ type: 'issue.item.deleted', issueId, itemId: item.id });
  for (const item of kept) {
    item.updatedAt = stage.now();
    stage.pushIssueItem(item.id);
  }
  const session = stage.session(submission.sessionId);
  if (session.report?.submissions.some((noted) => noted.id === submissionId))
    stage.setSession(session, {
      report: {
        ...session.report,
        submissions: session.report.submissions.filter((noted) => noted.id !== submissionId),
      },
    });
  record(stage, issueId, 'artifacts_deleted', { submissionId, title: submission.title, count: fileIds.size }, null);
  return { issue: structuredClone(issue), deleted: { itemIds: emptied.map((item) => item.id), versionIds } };
}

/** The issue's submissions, all kinds or one, oldest first. */
export function submissionsOf(stage: Stage, issue: Issue): Submission[];
export function submissionsOf<K extends SubmissionKind>(
  stage: Stage,
  issue: Issue,
  kind: K,
): Extract<Submission, { kind: K }>[];
export function submissionsOf(stage: Stage, issue: Issue, kind?: SubmissionKind): Submission[] {
  const sessions = new Set(stage.sessionsOf(issue).map((session) => session.id));
  return (stage.world.submissions ?? [])
    .filter((held) => sessions.has(held.sessionId) && (kind === undefined || held.kind === kind))
    .toSorted((a, b) => Date.parse(a.submittedAt) - Date.parse(b.submittedAt));
}

/** What `handoff` answers: the request registered now, or the one there already. */
export interface HandoffResult {
  registered: boolean;
  requestedAt: string;
  next: FollowUpKind;
}

// ---- the request for the next follow-up ----

/**
 * The next follow-up after a session of `source`, in the order Code Review then verification, as the
 * issue's settings say now (the server's nextFollowUp): a session that does the work looks from the
 * start, a Code Review session only at verification, the others have none.
 */
function nextFollowUp(
  issue: Pick<IssueRun, 'autoReview' | 'verificationMode'>,
  source: Session['source'],
): FollowUpKind | null {
  if (['start', 'execute', 'manual'].includes(source)) {
    if (issue.autoReview) return 'review';
    if (issue.verificationMode === 'auto') return 'verification';
  }
  if (source === 'review' && issue.verificationMode === 'auto') return 'verification';
  return null;
}

/** The session hands off to the next follow-up, as its command line does; already registered, the request there is. */
export function handoff(stage: Stage, sessionId: string): HandoffResult {
  const session = stage.session(sessionId);
  const issue = stage.issue(session.issueId);
  const refused = handoffRefusal(stage, issue, session);
  if (refused) throw apiError(refused);
  return requestFollowUp(stage, issue, session);
}

/** Why the session cannot hand off, in the server's order and words (handoffRefusal); nothing when it can. */
function handoffRefusal(
  stage: Stage,
  issue: Issue,
  session: Session,
): { status: number; code: string; message: string } | undefined {
  if (ended(issue)) return { status: 409, code: 'issue_ended', message: 'Issue 已结束，不能申请接力' };
  if (issue.run.session?.id !== session.id)
    return { status: 409, code: 'session_superseded', message: '只有主会话可以申请接力：这条会话已经被后面的会话接替' };
  if (session.planMode) return { status: 409, code: 'planning_session', message: '规划会话不参与接力，请先执行 plan' };
  if (session.source === 'review' && !session.review)
    return {
      status: 409,
      code: 'review_session',
      message: `请用 ${CLI_PATH} review submit --report <report.md> 交报告，交上即申请下一环`,
    };
  if (session.source === 'verification')
    return {
      status: 409,
      code: 'verification_session',
      message: `验证会话不能申请接力，用 ${CLI_PATH} verification submit 交上结论`,
    };
  if (session.source === 'merge' || session.source === 'summary')
    return { status: 403, code: 'not_submitting_session', message: '合并和Reporter会话不参与接力' };
  if (nextFollowUp(issue.run, session.source) === null)
    return {
      status: 409,
      code: 'no_follow_up',
      message: `当前没有下一环，请改为自我验证，用 ${CLI_PATH} verification submit --verdict pass|fail --report <report.md> [--file <file>]... 交结论和产物`,
    };
  void stage;
  return undefined;
}

/**
 * The request is registered on the issue, one at a time, its activity of the follow-up next now; the
 * issue says what is next whenever it is read (`followUpRequest.next`).
 */
function requestFollowUp(stage: Stage, issue: Issue, session: Session): HandoffResult {
  const next = nextFollowUp(issue.run, session.source)!;
  if (stage.world.followUps?.[issue.id])
    return { registered: false, requestedAt: stage.world.followUps![issue.id]!.requestedAt, next };
  const requestedAt = stage.now();
  record(stage, issue.id, next === 'review' ? 'review_requested' : 'verification_requested', {}, session.id);
  (stage.world.followUps ??= {})[issue.id] = { sessionId: session.id, requestedAt, next };
  return { registered: true, requestedAt, next };
}

/** The request is gone without a follow-up: the activity it was registered with says what cancelled it. */
function cancelRequest(stage: Stage, issue: Issue, cause: 'user' | 'turn_failed' | 'settings_changed'): void {
  const request = stage.world.followUps?.[issue.id];
  if (!request) return;
  const activity = (stage.world.activities ?? []).findLast(
    (held) =>
      held.issueId === issue.id &&
      (held.kind === 'verification_requested' || held.kind === 'review_requested') &&
      held.sessionId === request.sessionId,
  );
  if (activity) {
    activity.data = { cancelled: cause };
    stage.setActivity(activity);
  }
  delete stage.world.followUps?.[issue.id];
}

/**
 * A turn of the session that asked is over: ended normally with nothing waiting on the user, the
 * follow-up starts; anything else cancels the request. Something still waits: the next turn decides.
 */
export function requestAfterTurn(stage: Stage, session: Session, turn: TurnEndItem): void {
  const issue = stage.issue(session.issueId);
  if (stage.world.followUps?.[issue.id]?.sessionId !== session.id) return;
  if (turn.outcome !== 'completed') return cancelRequest(stage, issue, 'turn_failed');
  if (session.waitingForUser) return;
  stage.later(START_MS, () => startWhenIdle(stage, issue, session));
}

/** The session that asked ended or failed: no turn of it will end. */
export function requestAfterEnd(stage: Stage, session: Session, previous: Session): void {
  if (session.status === previous.status || (session.status !== 'ended' && session.status !== 'failed')) return;
  const issue = stage.issue(session.issueId);
  if (stage.world.followUps?.[issue.id]?.sessionId === session.id) cancelRequest(stage, issue, 'turn_failed');
}

function startWhenIdle(stage: Stage, issue: Issue, session: Session): void {
  if (stage.world.followUps?.[issue.id]?.sessionId !== session.id || ended(issue)) return;
  // Taken up again meanwhile (a message, a question): the turn that ends next decides.
  if (session.busy || session.waitingForUser || stage.world.sessionWork?.[session.id]?.backgroundTasks) return;
  startFollowUp(stage, issue);
}

// ---- the follow-up session ----

/** A follow-up session's title; its name is numbered as a new session's of its built-in template (session-names.ts). */
const FOLLOW_UP_TITLE: Record<FollowUpKind, string> = {
  review: REVIEW_TITLE,
  verification: VERIFICATION_TITLE,
};

/**
 * What a session of a row runs on, the first there of (the server's followUpSelection): the issue's
 * own choice for the row (any of the three set; an agent or model left null is the base's, its
 * effort as set), the prompts page's default, the base. The execute row's base is the built-in
 * default as it is, which a session makes a model as it opens (openedOn); the other rows' is what the
 * execute row runs on. Never the initial session's configuration.
 */
export function followUpSelection(
  stage: Stage,
  issue: Issue,
  kind: AgentDefaultKind,
): { agent: AgentId; model: string; effort: string | null; provider: ClaudeProvider | null } {
  const base =
    kind === 'execute'
      ? { ...BUILT_IN_EXECUTION, provider: 'subscription' as const }
      : followUpSelection(stage, issue, 'execute');
  const own = {
    agent: issue.run[`${kind}Agent`],
    model: issue.run[`${kind}Model`],
    effort: issue.run[`${kind}Effort`],
    provider: issue.run[`${kind}Provider`],
  };
  if (own.agent !== null || own.model !== null || own.effort !== null || own.provider !== null) {
    const agent = own.agent ?? base.agent;
    const model = own.model ?? (agent === base.agent ? base.model : '');
    const provider = knownProvider(
      providerOf({ agent, provider: own.provider ?? (agent === base.agent ? base.provider : null) }),
    );
    return { agent, model, effort: own.effort, provider };
  }
  const saved = stage.world.followUpAgentSettings?.[kind];
  return saved ? { ...saved, effort: saved.effort ?? null, provider: knownProvider(providerOf(saved)) } : base;
}

/**
 * The next follow-up takes over from the main session, as a new session does, chosen as the issue's
 * settings say now: none left (both turned off since), the request is cancelled and the turn ends as
 * any other; otherwise the request is used up, the main session stops, the new one runs where it ran
 * with what `followUpSelection` gives, its first message the user's prompt for it rendered for the
 * session that asked.
 */
function startFollowUp(stage: Stage, issue: Issue): void {
  const main = issue.run.session!;
  const kind = nextFollowUp(issue.run, main.source);
  if (kind === null) {
    cancelRequest(stage, issue, 'settings_changed');
    const reply = (stage.world.activities ?? []).findLast(
      (held) => held.kind === 'agent_reply' && held.sessionId === main.id,
    );
    attend(stage, issue, 'turn_end', reply, null, main.report?.id ?? null);
    return;
  }
  // Rendered for the session that asked, before it gives way.
  const prompt = composeLaunch({
    message: kind === 'review' ? reviewInput(stage, issue, main) : verificationInput(stage, issue, main),
  }).text;
  delete stage.world.followUps?.[issue.id];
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
  }
  const selection = followUpSelection(stage, issue, kind);
  const { agent, provider } = selection;
  const { model, effort } = openedOn(stage, selection);
  const refused = providerFailure(stage, { agent, provider }, main.deviceId);
  const name = nextName(stage, issue, kind);
  const now = stage.now();
  const next: Session = {
    id: stage.newSessionId(),
    issueId: issue.id,
    status: 'starting',
    busy: true,
    backgroundStop: null,
    planMode: false,
    name,
    title: FOLLOW_UP_TITLE[kind],
    goal: null,
    // A verification changes code (it may fix what it checks), a Code Review does not.
    writesCode: kind === 'verification',
    source: kind,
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
    previousSessionId: main.id,
    deviceId: main.deviceId,
    systemAppend: main.systemAppend,
    delivery: null,
    agent,
    provider,
    authSource: null,
    authMismatch: false,
    model,
    effort,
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
  stage.setIssue(issue, {
    run: {
      session: next,
      sessions: [...stage.sessionsOf(issue), next],
      status: 'running',
      errorText: null,
      toMergeAt: null,
    },
  });
  clearAttention(stage, issue);
  record(stage, issue.id, 'session_started', { name: next.name, trigger: 'start', agent, model, effort }, next.id);
  const first = stage.addItem(next.id, {
    kind: 'user_message',
    seq: null,
    text: prompt,
    delivery: 'pending',
    origin: kind,
  });
  if (refused) {
    stage.updateItem(first, { delivery: 'failed', error: refused.message });
    endSession(stage, next, {
      status: 'failed',
      endReason: 'failed',
      errorMessage: refused.message,
      canResume: false,
    });
    stage.setIssue(issue, { run: { status: 'error', errorText: refused.message } });
    return;
  }
  stage.received.push(prompt);
  stage.laterFor(next.id, 300, () => stage.updateItem(first, { delivery: 'delivered' }));
  stage.laterFor(next.id, 700, () => ready(stage, next, { resumed: false, busy: true }));
  if (kind === 'review') {
    const planned = stage.world.reviewSubmits?.shift() ?? null;
    stage.laterFor(next.id, 900, () => review(stage, next, planned));
  } else {
    const planned = stage.world.verificationSubmits?.shift() ?? null;
    stage.laterFor(next.id, 900, () => check(stage, next, planned));
  }
}

/** The Code Review session's first turn: it reviews, submits the report the world says (if any) and ends its turn. */
function review(stage: Stage, session: Session, planned: ReviewSubmit | null): void {
  if (ended(stage.issue(session.issueId))) return;
  stage.laterFor(session.id, 300, () => {
    if (ended(stage.issue(session.issueId))) return;
    if (planned) submitReview(stage, session.id, planned);
    stage.addItem(session.id, {
      kind: 'assistant_text',
      seq: session.lastSeq + 1,
      text: planned ? '审完了这个 Issue 的改动，修了有把握的问题并提交，报告已经交上。' : '审完了这个 Issue 的改动。',
    });
  });
  stage.laterFor(session.id, 600, () => {
    if (ended(stage.issue(session.issueId))) return;
    stage.addItem(session.id, {
      kind: 'turn_end',
      seq: session.lastSeq + 1,
      outcome: 'completed',
      subtype: 'success',
      durationMs: 212_000,
      numTurns: 11,
    });
    stage.setSession(session, { busy: false });
  });
}

/** The verification session's first turn: it checks, submits what the world says (if anything) and ends its turn. */
function check(stage: Stage, session: Session, planned: VerificationSubmit | null): void {
  if (ended(stage.issue(session.issueId))) return;
  stage.laterFor(session.id, 300, () => {
    if (ended(stage.issue(session.issueId))) return;
    if (planned) {
      submit(stage, session.id, planned);
    }
    stage.addItem(session.id, {
      kind: 'assistant_text',
      seq: session.lastSeq + 1,
      text: planned ? '对照需求和 plan 逐条核对完了，结论和报告已经交上。' : '对照需求和 plan 逐条核对完了。',
    });
  });
  stage.laterFor(session.id, 600, () => {
    if (ended(stage.issue(session.issueId))) return;
    stage.addItem(session.id, {
      kind: 'turn_end',
      seq: session.lastSeq + 1,
      outcome: 'completed',
      subtype: 'success',
      durationMs: 184_000,
      numTurns: 9,
    });
    stage.setSession(session, { busy: false });
  });
}

/**
 * What a session submits as its verification, refused in the server's order and words: the report
 * goes as verification-report.md, the files are its evidence, and it is the issue's next verification.
 * A verification session submits once; a session with no follow-up after it checks its own work and
 * submits as often as it likes, its latest verification taking effect when its turn ends. Pushed as the
 * server pushes it: the session, the activity.
 */
function checkSubmission(stage: Stage, sessionId: string): { session: Session; issue: Issue } {
  const session = stage.session(sessionId);
  const issue = stage.issue(session.issueId);
  if (session.source === 'merge' || session.source === 'summary')
    throw apiError({ status: 403, code: 'not_submitting_session', message: 'Reporter和合并会话不能交验证结论' });
  if (session.source === 'verification' && session.verification)
    throw apiError({
      status: 409,
      code: 'verification_already_submitted',
      message: '这条验证会话已经交过结论，每条验证会话只能交一次',
    });
  if (ended(issue)) throw apiError({ status: 409, code: 'issue_ended', message: 'Issue 已结束，不能再交验证结论' });
  if (issue.run.session?.id !== session.id)
    throw apiError({
      status: 409,
      code: 'session_superseded',
      message: '只有主会话可以交验证结论：这条验证会话已经被后面的会话接替',
    });
  return { session, issue };
}

function checkEvidence(stage: Stage, issue: Issue, files: SubmittedFile[]): void {
  for (const file of files) {
    if (['verification-list.md', 'verification-report.md', 'review-report.md'].includes(file.name))
      throw apiError({
        status: 422,
        code: 'invalid_file_name',
        message: `${workdirOf(stage, issue)}/tmp/verification/${file.name} 的文件名 ${file.name} 是保留名：证据文件不能使用 verification-list.md、verification-report.md 或 review-report.md`,
      });
  }
}

/** The next number of the issue's submissions of a kind. */
function nextNumber(stage: Stage, issue: Issue, kind: SubmissionKind): number {
  return Math.max(0, ...submissionsOf(stage, issue, kind).map((held) => held.number)) + 1;
}

export function submit(stage: Stage, sessionId: string, planned: VerificationSubmit): VerificationSubmission {
  const { session, issue } = checkSubmission(stage, sessionId);
  checkEvidence(stage, issue, planned.files ?? []);
  const report = submittedFile(stage, issue, session, {
    name: 'verification-report.md',
    mime: 'text/markdown',
    text: planned.report,
  });
  const files = (planned.files ?? []).map((file) => submittedFile(stage, issue, session, file));
  const number = nextNumber(stage, issue, 'verification');
  const submittedAt = stage.now();
  const submission: VerificationSubmission = {
    kind: 'verification',
    id: `sub_${stage.newId()}`,
    number,
    sessionId,
    verdict: planned.verdict,
    submittedAt,
    report,
    conclusion: planned.report,
    confirmItems: planned.confirmItems ?? [],
    verificationPlan: null,
    files,
    invalidatedAt: null,
  };
  (stage.world.submissions ??= []).push(submission);
  intoReport(stage, submission);
  if (session.source !== 'verification') ((stage.world.unsettled ??= {})[session.id] ??= []).push(number);
  stage.setSession(session, { verification: { number, verdict: planned.verdict, submittedAt } });
  record(stage, issue.id, 'verification_submitted', { number, verdict: planned.verdict }, session.id);
  return structuredClone(submission);
}

/** The longest title of a batch of artifacts, in characters. */
const UPLOAD_TITLE_CHARS = 80;

/**
 * A batch of artifacts a session submits on its own, refused in the server's order and words: its
 * files the next versions of the artifacts of their names, the submission, and its activity. Nothing
 * else changes: not the session, the issue's status or its attention. Pushed as the server pushes it:
 * the items, the activity.
 */
export function uploadArtifacts(
  stage: Stage,
  sessionId: string,
  title: string,
  files: SubmittedFile[],
): ArtifactSubmission {
  const session = stage.session(sessionId);
  const issue = stage.issue(session.issueId);
  if (['summary', 'merge', 'verification'].includes(session.source))
    throw apiError({ status: 403, code: 'not_submitting_session', message: 'Reporter、合并和验证会话不能交产物' });
  if (session.planMode) throw apiError({ status: 409, code: 'planning_session', message: '规划会话不能交产物' });
  if (ended(issue)) throw apiError({ status: 409, code: 'issue_ended', message: 'Issue 已结束，不能再交产物' });
  if (issue.run.session?.id !== session.id)
    throw apiError({ status: 409, code: 'session_superseded', message: '只有主会话可以交产物' });
  if (isBlank(title) || /[\r\n]/.test(title) || [...title].length > UPLOAD_TITLE_CHARS)
    throw apiError({
      status: 422,
      code: 'invalid_file_name',
      message: '这批产物的标题不能为空或只有空白、不能有换行，最多 80 个字符',
    });
  if (files.length === 0)
    throw apiError({ status: 422, code: 'invalid_file_name', message: '一批产物至少要有 1 个文件' });
  checkEvidence(stage, issue, files);
  const refs = files.map((file) => {
    const held = holdFile(stage.world, stageIds(stage), file, originOf(stage, issue, session, file.name));
    stage.touch(addVersion(stage.world, stageIds(stage), held, session.id, stage.now()));
    return refOf(stage.world, held);
  });
  const submission: ArtifactSubmission = {
    kind: 'artifacts',
    id: `sub_${stage.newId()}`,
    number: nextNumber(stage, issue, 'artifacts'),
    title,
    sessionId,
    submittedAt: stage.now(),
    files: refs,
  };
  (stage.world.submissions ??= []).push(submission);
  intoReport(stage, submission);
  record(
    stage,
    issue.id,
    'artifacts_submitted',
    { submissionId: submission.id, title, count: refs.length },
    session.id,
  );
  return structuredClone(submission);
}

/**
 * What a Code Review session submits, refused in the server's order and words: once, its report and
 * evidence as the issue's next Code Review. Submitting asks for the next follow-up when the issue has
 * one (verification ticked): the request is registered and, the session idle already, the verification
 * starts. Pushed as the server pushes it.
 */
export function submitReview(stage: Stage, sessionId: string, planned: ReviewSubmit): ReviewSubmission {
  const session = stage.session(sessionId);
  const issue = stage.issue(session.issueId);
  if (session.source !== 'review')
    throw apiError({ status: 409, code: 'not_review_session', message: '只有 Code Review 会话可以交审查报告' });
  if (ended(issue)) throw apiError({ status: 409, code: 'issue_ended', message: 'Issue 已结束，不能再交审查报告' });
  if (issue.run.session?.id !== session.id)
    throw apiError({ status: 409, code: 'session_superseded', message: '只有主会话可以交审查报告' });
  if (session.review)
    throw apiError({
      status: 409,
      code: 'review_already_submitted',
      message: '这条 Code Review 会话已经交过报告，每条只能交一次',
    });
  checkEvidence(stage, issue, planned.files ?? []);
  const report = submittedFile(stage, issue, session, {
    name: 'review-report.md',
    mime: 'text/markdown',
    text: planned.report,
  });
  const files = (planned.files ?? []).map((file) => submittedFile(stage, issue, session, file));
  const number = nextNumber(stage, issue, 'review');
  const submittedAt = stage.now();
  const submission: ReviewSubmission = {
    kind: 'review',
    id: `sub_${stage.newId()}`,
    number,
    sessionId,
    submittedAt,
    report,
    files,
    conclusion: planned.report,
  };
  (stage.world.submissions ??= []).push(submission);
  intoReport(stage, submission);
  stage.setSession(session, { review: { number, submittedAt } });
  record(stage, issue.id, 'review_submitted', { number }, session.id);
  if (nextFollowUp(issue.run, 'review') !== null) {
    requestFollowUp(stage, issue, session);
    if (!session.busy) stage.later(START_MS, () => startWhenIdle(stage, issue, session));
  }
  return structuredClone(submission);
}

/** A submission goes into the report of its session's turn (`turnReport`). */
function intoReport(stage: Stage, submission: Submission): void {
  ((stage.world.turnReport ??= {})[submission.sessionId] ??= []).push({
    id: submission.id,
    kind: submission.kind,
    number: submission.number,
  });
}

/**
 * The report of a main session's turn that ended normally, handed in at once as the Reporter would:
 * what the session submitted in the turn, on its report under a new id, with the verification's
 * conclusion, verdict and items to confirm (or the Code Review's conclusion). The id, for the
 * attention the turn raises. A turn that submitted nothing has no report: null, and the session
 * keeps its latest one.
 */
export function reportTurn(stage: Stage, session: Session): string | null {
  const submitted = stage.world.turnReport?.[session.id];
  if (!submitted?.length) return null;
  const held = (stage.world.submissions ?? []).filter((submission) =>
    submitted.some((noted) => noted.id === submission.id),
  );
  const verification = held.find(
    (submission): submission is VerificationSubmission => submission.kind === 'verification',
  );
  const review = held.find((submission): submission is ReviewSubmission => submission.kind === 'review');
  const id = `rep_${stage.newId()}`;
  stage.setSession(session, {
    report: {
      ...EMPTY_REPORT,
      turnItemId: stage.items(session.id).findLast((item) => item.kind === 'turn_end')?.id ?? null,
      status: 'reported',
      error: null,
      at: stage.now(),
      id,
      submissions: [...submitted],
      conclusion: verification?.conclusion ?? review?.conclusion ?? null,
      verification: verification ? 'done' : 'none',
      verdict: (verification?.verdict as VerificationVerdict | undefined) ?? null,
      confirmItems: verification?.confirmItems ?? [],
    },
  });
  return id;
}

/** The pretend server's ids: new each time. */
function stageIds(stage: Stage): FileIds {
  return {
    file: () => `fil_${stage.newId()}`,
    item: () => `ii_${stage.newId()}`,
    version: () => `iiv_${stage.newId()}`,
  };
}

/** Where a session's file was submitted from: its device, under the issue's workdir. */
function originOf(stage: Stage, issue: Issue, session: Session, name: string) {
  return {
    issueId: issue.id,
    deviceId: session.deviceId,
    path: `${workdirOf(stage, issue)}/tmp/verification/${name}`,
    at: stage.now(),
  };
}

/** A file of a verification or a Code Review (its report, its evidence): only a file, no artifact. */
function submittedFile(stage: Stage, issue: Issue, session: Session, file: SubmittedFile) {
  return refOf(stage.world, holdFile(stage.world, stageIds(stage), file, originOf(stage, issue, session, file.name)));
}

// ---- the verdict, when the submitting session's turn ends ----

/**
 * What the main session's turn that ended normally, with nothing waiting on the user, waits on the
 * user for, in the server's order (afterIdleTurn). A verification session: passed, the issue waits for
 * verification (In Review) until the user ends it or sends on; failed, a rework can follow; nothing
 * submitted, the user can ask it to; every turn of it ends so. A Code Review session that has not
 * submitted its report: review_missing. A session whose request for its follow-up waits: nothing,
 * the follow-up starts (`wait`). Another session that submitted since its last turn ended: its
 * latest verification takes effect the same way, once (passed, In Review; failed, back in progress);
 * without one, undefined, a turn like any other. The activity that marks the wait: the submission,
 * or claude's last words.
 */
export function afterIdleTurn(
  stage: Stage,
  session: Session,
  issue: Issue,
  reply: IssueActivity | undefined,
): { reason: AttentionReason; activity: IssueActivity | undefined } | 'wait' | undefined {
  if (session.source === 'verification') {
    const verdict = session.verification?.verdict;
    if (verdict === undefined) return { reason: 'verification_missing', activity: reply };
    return applyVerdict(stage, session, issue, verdict);
  }
  if (session.source === 'review' && !session.review) return { reason: 'review_missing', activity: reply };
  if (stage.world.followUps?.[issue.id]?.sessionId === session.id) return 'wait';
  const numbers = stage.world.unsettled?.[session.id];
  if (!numbers?.length) return undefined;
  delete stage.world.unsettled![session.id];
  // Submitted twice in the turn: the latest counts, the others settle with it.
  const latest = submissionsOf(stage, issue, 'verification').find((held) => held.number === Math.max(...numbers))!;
  return applyVerdict(stage, session, issue, latest.verdict);
}

/** Server messages that go on with the same instructions: the same logical turn (the server's isVerificationContinuation). */
const CONTINUATIONS = new Set(['auto_resume', 'usage_limit_auto', 'usage_limit_manual']);

/**
 * What ends a main session's logical turn without its verdict (brief 决定 11、12, kb/docs/server-api.md
 * 「结论生效」): the turn failing or interrupted, the process stopped or failing, or new instructions
 * (any message but the server's continuations). Its verifications not settled yet are voided: they
 * stay in the record with `invalidatedAt`, the issue unchanged, and the session's latest verification
 * goes back to the last one not voided (the server skips voided ones on the session).
 */
export function voidAfter(stage: Stage, item: Item): void {
  const ends =
    (item.kind === 'user_message' && !CONTINUATIONS.has((item as UserMessageItem).origin ?? '')) ||
    (item.kind === 'turn_end' && ['error', 'interrupted'].includes((item as TurnEndItem).outcome)) ||
    (item.kind === 'session_ended' &&
      ['failed', 'stopped', 'halted'].includes(String((item as { reason?: unknown }).reason)));
  if (ends) voidSubmissions(stage, stage.session(item.sessionId));
}

function voidSubmissions(stage: Stage, session: Session): void {
  const numbers = stage.world.unsettled?.[session.id];
  if (!numbers?.length) return;
  delete stage.world.unsettled![session.id];
  const at = stage.now();
  const own = (stage.world.submissions ?? []).filter(
    (held): held is VerificationSubmission => held.kind === 'verification' && held.sessionId === session.id,
  );
  for (const held of own) if (numbers.includes(held.number)) held.invalidatedAt = at;
  const latest = own
    .filter((held) => !held.invalidatedAt)
    .sort((a, b) => a.number - b.number)
    .at(-1);
  stage.setSession(session, {
    verification: latest ? { number: latest.number, verdict: latest.verdict, submittedAt: latest.submittedAt } : null,
  });
}

/** The verdict takes effect: passed, the issue waits for verification; failed, it is in progress again. */
function applyVerdict(
  stage: Stage,
  session: Session,
  issue: Issue,
  verdict: string,
): { reason: AttentionReason; activity: IssueActivity | undefined } {
  const submitted = (stage.world.activities ?? []).findLast(
    (held) => held.kind === 'verification_submitted' && held.sessionId === session.id,
  );
  if (verdict === 'pass' || verdict === 'needs_user') {
    stage.setIssue(issue, { run: { status: 'pending_acceptance' } });
    return {
      reason: verdict === 'needs_user' ? 'verification_needs_user' : 'verification_passed',
      activity: submitted,
    };
  }
  if (issue.run.status === 'pending_acceptance') stage.setIssue(issue, { run: { status: 'running' } });
  return { reason: 'verification_failed', activity: submitted };
}
