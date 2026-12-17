import { runOf } from './issue-sessions/runs.ts';
import { posix } from 'node:path';
import type { InitialKind, PromptKey } from '@vibench/http';
import type { AgentId } from '@vibench/protocol';
import {
  type VerificationInput,
  type Delivered,
  type ExecuteInput,
  type FollowUpUsage,
  type InitialInput,
  type IssueFacts,
  LOCATOR_REPLIES,
  LOCATOR_TOOLS,
  type MergeInput,
  type RebaseInput,
  type ReporterInput,
  type Requester,
  type ReviewInput,
  type SessionFacts,
  type SystemInput,
  type TemplateFacts,
} from '@vibench/prompts';
import { and, asc, count, desc, eq, gt, lt, lte } from 'drizzle-orm';
import type { Tx } from '../db/client.ts';
import { type SessionSource, devices, issueWorktrees, prompts, sessionReports, sessions, submissions } from '../db/schema.ts';
import type { CliLocator } from './agent-access.ts';
import { designSkillsOn } from './claude-runtime.ts';
import { commentsOf } from './issues/comments.ts';
import { fileText } from './files.ts';
import { factsOf, withFacts } from './issue-sessions/facts.ts';
import { itemTable } from './issue-sessions/items.ts';
import { latestPlanOf, latestPlanVersion } from './issue-sessions/issue-items.ts';
import { WHOLE_TREE, issueTree } from './issue-materials.ts';
import { findSessionOfIssue, requireProject, sessionsOfIssue, turnBounds } from './queries.ts';
import { canSubmitPlan } from './issue-sessions/report-decision.ts';
import { planRoots } from './issue-sessions/plan-files.ts';
import { nameType, namedSessions } from './session-names.ts';
import { fileInRole } from './issue-sessions/submissions.ts';
import { type IssueRow, type SessionRow, versionState } from './views.ts';
import { noWorktree } from './issue-sessions/worktrees.ts';

// What the server sends an agent is put together by @vibench/prompts (kb/docs/agent-messages.md); here
// is what each kind of text is filled in with, read from the data (取值): the issue, its sessions,
// plan, reports and submissions, the user's own prompt where they saved one, and the server's own
// judgements (whether a design session carries the design skills, whether a session may submit a
// plan, where the command line is). Each function returns the input of the package's entry that
// puts that text together; the callers (sessions/launch.ts, the previews, the session templates,
// the follow-ups, the Reporter) only call these and the entry.

/** The text of a prompt the user saved; undefined for one they did not, which the package renders by default. */
function savedPrompt(tx: Tx, userId: string, key: PromptKey): string | undefined {
  return tx.select({ content: prompts.content }).from(prompts).where(and(eq(prompts.userId, userId), eq(prompts.key, key))).get()?.content;
}

function issueFacts(issue: IssueRow): IssueFacts {
  return { id: issue.id, number: issue.number, title: issue.title, description: issue.description, extraRequirements: issue.extraRequirements };
}

function sessionFacts(tx: Tx, session: SessionRow): SessionFacts {
  return { name: session.name, title: session.title, goal: session.goal, prompt: session.prompt, transcriptPath: factsOf(tx, session).transcriptPath, cwd: session.cwd };
}

/** The values of a session template for the issue as it is now; the main session is the one a session made now takes over from. */
export function templateFacts(tx: Tx, issueId: string): TemplateFacts {
  const issue = runOf(tx, issueId);
  const main = findSessionOfIssue(tx, issueId);
  return {
    issue: issueFacts(issue),
    planVersion: latestPlanVersion(tx, issueId),
    main: main ? sessionFacts(tx, main) : null,
    projectPath: requireProject(tx, issue.projectId).path,
    lastVerificationReport: latestVerificationReport(tx, issueId),
    reworkNumber: reworksOf(tx, issueId) + 1,
  };
}

/** A new issue's form, before it is saved: nothing but what the form has. */
const UNSAVED: TemplateFacts = {
  issue: { id: '', number: null, title: '', description: '', extraRequirements: null },
  planVersion: null,
  main: null,
  projectPath: null,
  lastVerificationReport: null,
  reworkNumber: 1,
};

/**
 * The issue's sessions made from the rework template (its id is rework), told apart as their names are
 * numbered; one the user added before templates were kept (API 74) does not say so and is not counted.
 */
function reworksOf(tx: Tx, issueId: string): number {
  return namedSessions(tx, issueId).filter((session) => nameType(session) === 'rework').length;
}

/** The report of the issue's latest verification as it was submitted, else its conclusion; null when it has none. */
function latestVerificationReport(tx: Tx, issueId: string): string | null {
  const row = tx.select({ id: submissions.id, conclusion: submissions.conclusion }).from(submissions)
    .where(and(eq(submissions.issueId, issueId), eq(submissions.kind, 'verification')))
    .orderBy(desc(submissions.number)).limit(1).get();
  if (!row) return null;
  const report = fileInRole(tx, row.id, 'report');
  return (report === undefined ? null : fileText(tx, report)) ?? row.conclusion;
}

/**
 * The issue's first session as it would start: from the issue as saved (a start), or as the new-issue
 * form has it (the preview, with issueId undefined for an issue not saved yet and the form's text in
 * place of what is saved). The start and the preview both come here, so they make the same choices.
 */
export interface InitialFields {
  issueId: string | undefined;
  initialKind: InitialKind;
  planMode: boolean;
  /** The agent the session runs with, and the issue's design skills switch. */
  agent: AgentId;
  designSkills: boolean;
  description: string;
  title?: string;
  extraRequirements?: string | null;
}

/** attachments: the issue's attachments as delivered to the session's device; a preview has none. */
export function initialInput(tx: Tx, userId: string, fields: InitialFields, attachments: Delivered[] = []): InitialInput {
  const facts = fields.issueId === undefined ? UNSAVED : templateFacts(tx, fields.issueId);
  return {
    kind: 'initial',
    initialKind: fields.initialKind,
    planMode: fields.planMode,
    facts: {
      ...facts,
      issue: {
        ...facts.issue,
        description: fields.description,
        ...(fields.title === undefined ? {} : { title: fields.title }),
        ...(fields.extraRequirements === undefined ? {} : { extraRequirements: fields.extraRequirements }),
      },
    },
    attachments,
    designSkills: designSkillsOn(fields.agent, fields.designSkills),
    templates: { planning: savedPrompt(tx, userId, 'planning'), design: savedPrompt(tx, userId, 'design') },
  };
}

/** Executing plan, a version's content; transcriptPath: the submitting session's, when it can be read where the execution runs. */
export function executeInput(tx: Tx, userId: string, issue: IssueRow, plan: string, transcriptPath: string | null): ExecuteInput {
  return { kind: 'execute', issue: issueFacts(issue), plan, transcriptPath, template: savedPrompt(tx, userId, 'execute') };
}

/** Merging the issue's worktree now, taking over from its current session. */
export function mergeInput(tx: Tx, userId: string, issueId: string): MergeInput {
  return { kind: 'merge', ...worktreeTakeOver(tx, issueId), template: savedPrompt(tx, userId, 'merge') };
}

/** Rebasing the issue's task branch onto its target now, taking over from its current session. */
export function rebaseInput(tx: Tx, userId: string, issueId: string): RebaseInput {
  return { kind: 'rebase', ...worktreeTakeOver(tx, issueId), template: savedPrompt(tx, userId, 'rebase') };
}

/** What a session that takes over in the issue's worktree is told: the merge and rebase prompts' values. */
function worktreeTakeOver(tx: Tx, issueId: string): Omit<MergeInput, 'kind' | 'template'> {
  const issue = runOf(tx, issueId);
  const worktree = tx.select().from(issueWorktrees).where(eq(issueWorktrees.issueId, issueId)).get();
  if (!worktree) throw noWorktree();
  return {
    issue: issueFacts(issue),
    worktree: { path: worktree.path, branch: worktree.branch, target: worktree.target },
    projectPath: requireProject(tx, issue.projectId).path,
    previousTranscript: transcriptOfMain(tx, issueId),
  };
}

function transcriptOfMain(tx: Tx, issueId: string): string | null {
  const main = findSessionOfIssue(tx, issueId);
  return main ? factsOf(tx, main).transcriptPath : null;
}

/**
 * A Code Review of the issue asked for by requester (null: a preview for an issue that has no session
 * yet); reviewNumber counts the Code Review sessions so far, plus this one.
 */
export function reviewInput(tx: Tx, userId: string, issueId: string, requester: SessionRow | null, cli: CliLocator): ReviewInput {
  const issue = runOf(tx, issueId);
  const reviews = tx.select({ n: count() }).from(sessions)
    .where(and(eq(sessions.issueId, issueId), eq(sessions.source, 'review'))).get()?.n ?? 0;
  const worktree = tx.select({ baseCommit: issueWorktrees.baseCommit }).from(issueWorktrees)
    .where(eq(issueWorktrees.issueId, issueId)).get();
  return {
    kind: 'review',
    issue: issueFacts(issue),
    baseCommit: worktree?.baseCommit ?? null,
    number: reviews + 1,
    requester: requester && requesterOf(tx, requester, cli),
    template: savedPrompt(tx, userId, 'review'),
  };
}

/** A verification of the issue asked for by requester (null: a preview); its number counts the verifications so far, plus this one. */
export function verificationInput(tx: Tx, userId: string, issueId: string, requester: SessionRow | null, cli: CliLocator): VerificationInput {
  const issue = runOf(tx, issueId);
  const verifications = tx.select({ n: count() }).from(submissions)
    .where(and(eq(submissions.issueId, issueId), eq(submissions.kind, 'verification'))).get()?.n ?? 0;
  return {
    kind: 'verification',
    issue: issueFacts(issue),
    planVersion: latestPlanVersion(tx, issueId),
    number: verifications + 1,
    reviewReport: requester?.source === 'review' ? reviewReportOf(tx, requester.id) : null,
    requester: requester && requesterOf(tx, requester, cli),
    template: savedPrompt(tx, userId, 'verification'),
  };
}

/**
 * The session that asked. Its summary is mostly not found yet when the follow-up starts: the side
 * agent looks for it once the session is taken over, and the session's number says how to read it then.
 */
function requesterOf(tx: Tx, session: SessionRow, cli: CliLocator): Requester {
  return {
    ...sessionFacts(tx, session),
    report: latestReportConclusion(tx, session.id),
    summaryPath: session.summaryPath === null ? null : posix.join(session.cwd, session.summaryPath),
    index: sessionsOfIssue(tx, session.issueId).findIndex((each) => each.id === session.id) + 1,
    cli: cli(tx, session.deviceId),
  };
}

/** The report text of the Code Review the session submitted; null when there is none. */
function reviewReportOf(tx: Tx, sessionId: string): string | null {
  const review = tx.select({ id: submissions.id }).from(submissions)
    .where(and(eq(submissions.sessionId, sessionId), eq(submissions.kind, 'review'))).get();
  const report = review ? fileInRole(tx, review.id, 'report') : undefined;
  return report === undefined ? null : fileText(tx, report);
}

function latestReportConclusion(tx: Tx, sessionId: string): string | null {
  return tx.select({ conclusion: sessionReports.conclusion }).from(sessionReports)
    .where(and(eq(sessionReports.sessionId, sessionId), eq(sessionReports.status, 'applied')))
    .orderBy(desc(sessionReports.appliedAt), desc(sessionReports.id)).limit(1).get()?.conclusion ?? null;
}

/**
 * The Reporter's prompt for a session (null: a preview for an issue that has no session yet). Its
 * completed turn is what came after the turn before it ended and before it ended: the user's
 * messages, and its last replies and tool calls, oldest first. cli: where the command line runs on
 * the session's device, null when it cannot (only a preview gets that far).
 */
export function reporterInput(
  tx: Tx,
  userId: string,
  issueId: string,
  session: SessionRow | null,
  cli: string | null,
  changes?: ReporterInput['changes'],
): ReporterInput {
  const issue = runOf(tx, issueId);
  return {
    kind: 'reporter',
    changes,
    issue: issueFacts(issue),
    planVersion: latestPlanVersion(tx, issueId),
    session: session && {
      ...sessionFacts(tx, session),
      source: session.source,
      purpose: session.purpose === 'planning' || session.purpose === 'design' ? session.purpose : null,
      canSubmitPlan: canSubmitPlan(session),
      planRoots: canSubmitPlan(session)
        ? planRoots(tx.select().from(devices).where(eq(devices.id, session.deviceId)).get(), issueId)
        : [],
      turn: completedTurn(tx, session),
    },
    projectPath: requireProject(tx, issue.projectId).path,
    cli,
    template: savedPrompt(tx, userId, 'reporter'),
  };
}

export function turnWindow(tx: Tx, sessionId: string, { after, end } = turnBounds(tx, sessionId)) {
  if (end === undefined) return null;
  const items = itemTable(tx, sessionId);
  const range = and(eq(items.sessionId, sessionId), gt(items.id, after), lte(items.id, end));
  const first = tx
    .select({ at: items.createdAt })
    .from(items)
    .where(range)
    .orderBy(asc(items.id))
    .limit(1)
    .get()!;
  const last = tx.select({ at: items.createdAt }).from(items).where(and(eq(items.sessionId, sessionId), eq(items.id, end))).get()!;
  return {
    from: new Date(Math.floor(Date.parse(first.at) / 1000) * 1000).toISOString().replace('.000', ''),
    to: new Date(Math.ceil(Date.parse(last.at) / 1000) * 1000).toISOString().replace('.000', ''),
  };
}

function completedTurn(tx: Tx, session: SessionRow): NonNullable<ReporterInput['session']>['turn'] {
  // The same completed work (turnBounds: back over turns that ended with background tasks running)
  // bounds every kind of context; prior work is background only.
  const sessionId = session.id;
  const { after, end } = turnBounds(tx, sessionId);
  const items = itemTable(tx, sessionId);
  const bounds = [gt(items.id, after), ...(end === undefined ? [] : [lt(items.id, end)])];
  const last = (kind: 'assistant_text' | 'tool_call', limit: number) =>
    tx
      .select({ data: items.data })
      .from(items)
      .where(and(eq(items.sessionId, sessionId), eq(items.kind, kind), ...bounds))
      .orderBy(desc(items.id))
      .limit(limit)
      .all()
      .reverse()
      .map((item) => item.data);
  const replies = last('assistant_text', LOCATOR_REPLIES).flatMap((data) =>
    data.kind === 'assistant_text' ? [data.text] : [],
  );
  const tools = last('tool_call', LOCATOR_TOOLS).flatMap((data) =>
    data.kind === 'tool_call' ? [{ name: data.name, summary: data.summary }] : [],
  );
  const userRows = tx
    .select({ id: items.id, data: items.data })
    .from(items)
    .where(and(eq(items.sessionId, sessionId), eq(items.kind, 'user_message'), ...bounds))
    .orderBy(asc(items.id))
    .all();
  const messages = userRows.flatMap((row) => (row.data.kind === 'user_message' ? [row.data.text] : []));
  const own = eq(items.sessionId, sessionId);
  const through = userRows[0]?.id ?? end;
  const sent = tx
    .select({ n: count() })
    .from(items)
    .where(
      and(
        own,
        eq(items.kind, 'user_message'),
        through === undefined ? undefined : lte(items.id, through),
      ),
    )
    .get()!;
  const toolCount = tx
    .select({ n: count() })
    .from(items)
    .where(and(own, eq(items.kind, 'tool_call'), ...bounds))
    .get()!.n;
  return {
    messages,
    replies,
    tools,
    toolCount,
    timeWindow: turnWindow(tx, sessionId, { after, end }),
    transcript: {
      session: sessionsOfIssue(tx, session.issueId).findIndex((row) => row.id === sessionId) + 1,
      turn: Math.max(1, sent.n),
    },
  };
}

/** The session a note is for, before it is written down. */
export interface NoteSubject {
  name: string;
  title: string | null;
  /** Its Goal, which stands in for a missing title; null for a session without one. */
  goal: string | null;
  /** Where it runs: the transcripts of earlier sessions elsewhere cannot be read from there. */
  deviceId: string;
  /** Where it runs the vibench command line, as AgentAccess.cliPath has it; null when it cannot use it. */
  cli: string | null;
  /** Why this session is created. */
  source: SessionSource;
  planMode: boolean;
  /** Its working directory. */
  cwd: string;
}

/**
 * The system instructions of a session about to be added to the issue: its placement note as it will
 * keep it, and its session note, read before it is written down, so every session of the issue so far
 * comes before it (earlier: those sessions, when the caller has read them in this transaction).
 */
export function systemInput(tx: Tx, userId: string, issueId: string, placement: string | null, subject: NoteSubject, earlier = sessionsOfIssue(tx, issueId)): SystemInput {
  const issue = runOf(tx, issueId);
  return {
    placement,
    note: {
      issue: issueFacts(issue),
      project: { name: requireProject(tx, issue.projectId).name },
      session: { name: subject.name, title: subject.title, goal: subject.goal, deviceId: subject.deviceId },
      earlier: earlier.map((session) => withFacts(tx, session)),
      cli: subject.cli,
      usage: followUpUsage(tx, issue, subject),
      // As they are now: the note is kept, so a retry or a resume sends this tree, not a later one.
      materials: issueTree(tx, issueId, WHOLE_TREE),
      template: savedPrompt(tx, userId, 'session_note'),
    },
  };
}

/**
 * An issue with comments tells every new session how many and when the latest was written, never
 * their text. Plan mode sessions keep the reminder that Vibench saves their plan. A session whose
 * Reporter may submit a plan learns the latest version and where it stands (an executed one with the
 * number of its execution session, as the note lists it), so it reads an approved plan and revises
 * one only when asked.
 */
function followUpUsage(tx: Tx, issue: IssueRow, subject: Pick<NoteSubject, 'source' | 'planMode' | 'cwd'>): FollowUpUsage {
  const comments = commentsOf(tx, issue.id);
  const commented = comments.length ? { comments: { count: comments.length, latestAt: comments.at(-1)!.createdAt } } : {};
  if (subject.planMode) return { ...commented, planMode: true };
  if (!canSubmitPlan({ role: 'coding', ...subject })) return commented;
  const latest = latestPlanOf(tx, issue.id);
  if (!latest) return commented;
  const state = versionState(latest.decision, latest.endedAs, 'plan');
  if (state !== 'executed') return { ...commented, latestPlan: { version: latest.version, state } };
  const index = sessionsOfIssue(tx, issue.id).findIndex(row => row.id === latest.executionSessionId);
  return { ...commented, latestPlan: { version: latest.version, state, executedIn: index < 0 ? null : index + 1 } };
}
