import { projectRuns, runOf } from '../issue-sessions/runs.ts';
import { revisionOf } from '../issues/changes.ts';
import type { AgentArtifact, AgentComment, AgentFile, AgentIssue, AgentIssueListItem, AgentMessage, AgentPlan, AgentSessionDetail, AgentSessionSummary, AgentSubmission, AgentTurn, AgentUserMessage } from '@vibench/http';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { vibenchPaths } from '@vibench/home';
import { vibenchHomeOf } from '../devices.ts';
import { and, asc, count as rowCount, desc, eq, gt, inArray } from 'drizzle-orm';
import type { Tx } from '../../db/client.ts';
import { type SubmissionRow, devices, files, issueItems, issueItemVersions, issueWorktrees, sessionReports, submissionFiles, submissions } from '../../db/schema.ts';
import { AppError } from '../../errors.ts';
import { AttachmentDeliveryError } from '../attachment-delivery.ts';
import { agentComment, commentsOf } from '../issues/comments.ts';
import { fileText } from '../files.ts';
import { firstSentence } from '../first-sentence.ts';
import { findPlanItem, versionViews } from '../issue-sessions/issue-items.ts';
import { factsOf } from '../issue-sessions/facts.ts';
import { itemData, itemTable } from '../issue-sessions/items.ts';
import { dependenciesOf, issueByNumber, sessionsOfIssue } from '../queries.ts';
import { shownTitle } from '@vibench/prompts';
import type { ItemData } from '@vibench/sessions';
import { type SessionRow, toSessionSummary } from '../views.ts';

// What /agent/v1 answers the command line with (kb/docs/server-api.md, "Agent 命令行"): the issue of
// the session the credential belongs to, or another issue in its project. Sessions are numbered from 1
// over the issue's sessions, as the session note numbers them; side agents' sessions are not among them.

const MESSAGE_KINDS = ['user_message', 'assistant_text', 'tool_call'] as const;

export interface AgentScope {
  projectId: string;
  issueId: string | null;
  sessionId: string | null;
  deviceId: string | null;
}

export function agentIssueId(tx: Tx, scope: AgentScope, number: number): string {
  const { projectId } = scope;
  const issue = issueByNumber(tx, projectId, number);
  if (!issue) throw new AppError(404, 'issue_not_found', `这个项目没有 #${number}`);
  return issue.id;
}

export function agentIssues(tx: Tx, scope: AgentScope): AgentIssueListItem[] {
  const { projectId } = scope;
  return projectRuns(tx, projectId, 'number')
    .map(issue => ({ number: issue.number, title: issue.title, status: issue.status, current: issue.id === scope.issueId,
      attention: issue.attentionReason, updatedAt: revisionOf(tx, issue) }));
}

export function agentIssue(tx: Tx, issueId: string): AgentIssue {
  const issue = runOf(tx, issueId);
  const worktree = tx.select().from(issueWorktrees).where(eq(issueWorktrees.issueId, issue.id)).get();
  return {
    id: issue.id,
    number: issue.number,
    dependsOn: dependenciesOf(tx, issueId).map((id) => {
      const dependency = runOf(tx, id);
      return { number: dependency.number, title: dependency.title, status: dependency.status };
    }),
    title: issue.title,
    description: issue.description,
    extraRequirements: issue.extraRequirements,
    status: issue.status,
    workspace: issue.workspace,
    worktree: worktree ? { branch: worktree.branch, target: worktree.target, path: worktree.path } : null,
    comments: commentsOf(tx, issueId).length,
  };
}

/** The issue's comments, oldest first: an agent's with its session's number in its own issue, null once deleted. */
export function agentComments(tx: Tx, issueId: string): AgentComment[] {
  const indexes = new Map<string, Map<string, number>>();
  const indexIn = (author: { issueId: string; sessionId: string }) => {
    if (!indexes.has(author.issueId)) indexes.set(author.issueId, new Map(sessionsOfIssue(tx, author.issueId).map((row, at) => [row.id, at + 1])));
    return indexes.get(author.issueId)!.get(author.sessionId) ?? null;
  };
  return commentsOf(tx, issueId).map((row) => agentComment(row.createdAt, row.data, indexIn));
}

/** The issue's sessions, oldest first, with the main one and the one asking marked. */
export function agentSessions(tx: Tx, scope: AgentScope, issueId: string): AgentSessionSummary[] {
  const all = sessionsOfIssue(tx, issueId);
  return all.map((row, at) => summaryOf(tx, row, at + 1, all.length, scope));
}

export function agentSession(tx: Tx, scope: AgentScope, issueId: string, index: number): AgentSessionDetail {
  const { row, count } = sessionAt(tx, issueId, index);
  return {
    ...summaryOf(tx, row, index, count, scope),
    prompt: row.prompt,
    ...recallOf(tx, row.id),
    summary: toSessionSummary(row),
    report: tx.select({ conclusion: sessionReports.conclusion, at: sessionReports.appliedAt, development: sessionReports.development, verification: sessionReports.verification, verdict: sessionReports.verdict }).from(sessionReports)
      .where(and(eq(sessionReports.sessionId, row.id), eq(sessionReports.status, 'applied')))
      .orderBy(desc(sessionReports.appliedAt), desc(sessionReports.id)).limit(1).get() as { conclusion: string; at: string } | undefined ?? null,
    cwd: row.cwd,
    createdAt: row.createdAt,
    startedAt: factsOf(tx, row).startedAt,
    endedAt: factsOf(tx, row).endedAt,
  };
}

/** The last `last` messages of a session, oldest first: what was sent to the agent, its text and its tool calls. */
export function agentMessages(tx: Tx, scope: AgentScope, issueId: string, index: number, last: number): AgentMessage[] {
  const { row } = sessionAt(tx, issueId, index);
  const table = itemTable(tx, row.id);
  const items = tx
    .select({ data: itemData(table), createdAt: table.createdAt })
    .from(table)
    .where(and(eq(table.sessionId, row.id), inArray(table.kind, [...MESSAGE_KINDS])))
    .orderBy(desc(table.id))
    .limit(last)
    .all();
  return items.reverse().flatMap((item) => messageOf(item.data, item.createdAt));
}

/** The whole conversation of a session, by turn: what was sent to the agent, its text and its tool calls (kb/docs/server-api.md, "回合"). */
export function agentTranscript(tx: Tx, scope: AgentScope, issueId: string, index: number): AgentTurn[] {
  const { row } = sessionAt(tx, issueId, index);
  const table = itemTable(tx, row.id);
  const items = tx
    .select({ data: itemData(table), createdAt: table.createdAt })
    .from(table)
    .where(and(eq(table.sessionId, row.id), inArray(table.kind, [...MESSAGE_KINDS])))
    .orderBy(asc(table.id))
    .all();
  return turnsOf(items.flatMap((item) => messageOf(item.data, item.createdAt)));
}

/**
 * The one rule that divides a conversation into turns: every message sent to the agent begins a turn,
 * and what comes before the first one (normally nothing) counts toward turn 1. A conversation without
 * any message sent but with other items is one turn. recallOf reads the same rule from the rows.
 */
function turnsOf(messages: AgentMessage[]): AgentTurn[] {
  const turns: AgentTurn[] = [];
  let before: AgentMessage[] = [];
  for (const message of messages) {
    if (message.kind === 'user_message') {
      turns.push({ index: turns.length + 1, messages: [...before, message] });
      before = [];
    } else if (turns.length) turns.at(-1)!.messages.push(message);
    else before.push(message);
  }
  if (!turns.length && before.length) turns.push({ index: 1, messages: before });
  return turns;
}

/**
 * A session's number of turns and its last turn, read from the rows without loading the conversation
 * (the (sessionId, id) index): the messages sent to the agent are counted, the last one is the one
 * that began the last turn, and the reply is the agent's last text after it. lastTurn is null when
 * nothing was sent. Agrees with turnsOf.
 */
function recallOf(tx: Tx, sessionId: string): Pick<AgentSessionDetail, 'turns' | 'lastTurn'> {
  const items = itemTable(tx, sessionId);
  const own = eq(items.sessionId, sessionId);
  const sent = tx
    .select({ id: items.id, data: itemData(items), createdAt: items.createdAt })
    .from(items)
    .where(and(own, eq(items.kind, 'user_message')))
    .orderBy(desc(items.id))
    .limit(1)
    .get();
  if (!sent) {
    const other = tx.select({ id: items.id }).from(items).where(and(own, inArray(items.kind, [...MESSAGE_KINDS]))).limit(1).get();
    return { turns: other ? 1 : 0, lastTurn: null };
  }
  const { turns } = tx.select({ turns: rowCount() }).from(items).where(and(own, eq(items.kind, 'user_message'))).get()!;
  const reply = tx
    .select({ data: items.data, createdAt: items.createdAt })
    .from(items)
    .where(and(own, eq(items.kind, 'assistant_text'), gt(items.id, sent.id)))
    .orderBy(desc(items.id))
    .limit(1)
    .get();
  return {
    turns,
    lastTurn: {
      index: turns,
      message: messageOf(sent.data, sent.createdAt)[0] as AgentUserMessage,
      reply: reply?.data.kind === 'assistant_text' ? { text: reply.data.text, at: reply.createdAt } : null,
    },
  };
}

/**
 * The numbers there are, for a version that is not: numbers only go up and a deleted version leaves a
 * gap, so they are named rather than counted.
 */
function existingVersions(versions: { version: number }[]): string {
  return `现有的版本：${versions.map((v) => v.version).join('、')}`;
}

/** A version of the issue's plan, the highest number unless one is asked for, and what became of every version. */
export function agentPlan(tx: Tx, scope: AgentScope, issueId: string, version: number | undefined): AgentPlan {
  const item = findPlanItem(tx, issueId);
  if (!item) throw new AppError(404, 'not_found', `issue #${runOf(tx, issueId).number} 还没有 plan`);
  const versions = versionViews(tx, eq(issueItemVersions.issueItemId, item.id));
  const number = version ?? Math.max(...versions.map((each) => each.version));
  const shown = tx
    .select()
    .from(issueItemVersions)
    .where(and(eq(issueItemVersions.issueItemId, item.id), eq(issueItemVersions.version, number)))
    .get();
  if (!shown) throw new AppError(404, 'not_found', `issue #${runOf(tx, issueId).number} 的 plan 没有第 ${number} 版，${existingVersions(versions)}`);
  const indexes = new Map(sessionsOfIssue(tx, issueId).map((row, at) => [row.id, at + 1]));
  const device = scope.sessionId && scope.deviceId ? tx.select().from(devices).where(eq(devices.id, scope.deviceId)).get() : undefined;
  const home = device ? vibenchHomeOf(device) : null;
  const hashes = new Map(tx.select({ version: issueItemVersions.version, content: issueItemVersions.content })
    .from(issueItemVersions).where(eq(issueItemVersions.issueItemId, item.id)).all()
    .map(each => [each.version, createHash('sha256').update(each.content).digest('hex')]));
  return {
    version: shown.version,
    content: shown.content,
    downloadPath: home ? join(vibenchPaths(home).issues, issueId, 'plan.md') : null,
    versions: versions.map((each) => ({
      version: each.version,
      sha256: hashes.get(each.version)!,
      state: each.state,
      sessionIndex: each.sessionId === null ? null : (indexes.get(each.sessionId) ?? null),
      annotations: each.annotations.map(({ quote, comment }) => ({ quote, comment })),
      comment: each.comment ?? null,
      decision: each.decision,
      decidedAt: each.decidedAt,
      createdAt: each.createdAt,
    })),
  };
}

function sessionAt(tx: Tx, issueId: string, index: number): { row: SessionRow; count: number } {
  const all = sessionsOfIssue(tx, issueId);
  const row = all[index - 1];
  if (!row) throw new AppError(404, 'not_found', `issue #${runOf(tx, issueId).number} 没有第 ${index} 条会话，一共 ${all.length} 条`);
  return { row, count: all.length };
}

function summaryOf(tx: Tx, row: SessionRow, index: number, count: number, asking: AgentScope): AgentSessionSummary {
  const facts = factsOf(tx, row);
  return {
    index,
    id: row.id,
    name: row.name,
    title: shownTitle(row),
    status: facts.status,
    summaryFirstSentence: firstSentence(row.summary),
    transcriptPath: facts.transcriptPath,
    main: index === count,
    current: row.id === asking.sessionId,
  };
}

function messageOf(data: ItemData, at: string): AgentMessage[] {
  if (data.kind === 'user_message')
    return [{ kind: data.kind, text: data.text, ...(data.origin ? { origin: data.origin } : {}), at }];
  if (data.kind === 'assistant_text') return [{ kind: data.kind, text: data.text, at }];
  if (data.kind === 'tool_call') return [{ kind: data.kind, name: data.name, summary: data.summary, at }];
  return [];
}


/** Delivery is supplied by the route's session service; all reads use the requesting device. */
export type DeliverAgentFile = (deviceId: string | null, issueId: string, fileId: string) => Promise<string>;

async function agentFile(tx: Tx, scope: AgentScope, issueId: string, fileId: string, deliver: DeliverAgentFile): Promise<AgentFile> {
  const file = tx.select({ name: files.name, mime: files.mime, size: files.size }).from(files)
    .where(and(eq(files.id, fileId), eq(files.issueId, issueId))).get();
  if (!file) throw new AppError(404, 'not_found', '文件不存在');
  const outcome = await deliver(scope.deviceId, issueId, fileId).then(
    path => ({ path, unavailable: null }),
    (error: unknown) => ({ path: null, unavailable: deliveryReason(error) }),
  );
  return { ...file, ...outcome };
}

function deliveryReason(error: unknown): string {
  if (error instanceof AttachmentDeliveryError) return error.error.detail ?? error.error.message;
  return error instanceof Error ? error.message : String(error);
}

/** A verification or a Code Review of the issue: the latest, or its 第 N 次; null when there is none. */
export async function agentSubmission(tx: Tx, scope: AgentScope, issueId: string, kind: 'verification' | 'review', number: number | undefined, deliver: DeliverAgentFile): Promise<AgentSubmission | null> {
  const all = tx.select().from(submissions).where(and(eq(submissions.issueId, issueId), eq(submissions.kind, kind)))
    .orderBy(asc(submissions.number)).all();
  const shown = number === undefined ? all.at(-1) : all.find(row => row.number === number);
  if (!shown) {
    if (number !== undefined) throw new AppError(404, 'not_found', `${kind} 没有第 ${number} 次，一共 ${all.length} 次`);
    return null;
  }
  const sessions = sessionsOfIssue(tx, issueId);
  const indexOf = (id: string) => { const index = sessions.findIndex(row => row.id === id); return index < 0 ? null : index + 1; };
  const source = sessions.find(row => row.id === shown.sessionId);
  const links = tx.select().from(submissionFiles).where(eq(submissionFiles.submissionId, shown.id))
    .orderBy(asc(submissionFiles.position)).all();
  const reportId = links.find(link => link.role === 'report')?.fileId;
  const report = reportId ? { ...await agentFile(tx, scope, issueId, reportId, deliver), content: fileText(tx, reportId) } : null;
  // Only verifications from before Reporter have one.
  const planId = links.find(link => link.role === 'verification_plan')?.fileId;
  const verificationPlan = planId ? await agentFile(tx, scope, issueId, planId, deliver) : null;
  const evidence: AgentFile[] = [];
  for (const link of links.filter(each => each.role === 'evidence')) evidence.push(await agentFile(tx, scope, issueId, link.fileId, deliver));
  const verdictOf = (row: SubmissionRow) => kind === 'verification' ? row.verdict : null;
  return {
    kind, number: shown.number, latest: shown.number === all.at(-1)!.number,
    verdict: verdictOf(shown), conclusion: shown.conclusion,
    confirmItems: kind === 'verification' ? shown.confirmItems ?? [] : [],
    sessionIndex: indexOf(shown.sessionId), sessionName: source?.name ?? null, sessionSource: source?.source ?? null,
    submittedAt: shown.createdAt, invalidatedAt: shown.invalidatedAt,
    report, verificationPlan, files: evidence,
    submissions: all.map(row => ({ number: row.number, verdict: verdictOf(row),
      sessionIndex: indexOf(row.sessionId), submittedAt: row.createdAt, invalidatedAt: row.invalidatedAt, conclusion: row.conclusion })),
  };
}

export async function agentArtifacts(tx: Tx, scope: AgentScope, issueId: string, deliver: DeliverAgentFile): Promise<AgentArtifact[]> {
  const items = tx.select().from(issueItems).where(and(eq(issueItems.issueId, issueId), eq(issueItems.type, 'artifact'))).orderBy(issueItems.createdAt, issueItems.id).all();
  const result: AgentArtifact[] = [];
  for (const item of items) {
    const artifact = await agentArtifact(tx, scope, issueId, item.name ?? '', undefined, deliver);
    if (artifact) result.push(artifact);
  }
  return result;
}

export async function agentArtifact(tx: Tx, scope: AgentScope, issueId: string, name: string, version: number | undefined, deliver: DeliverAgentFile): Promise<AgentArtifact | null> {
  const item = tx.select().from(issueItems).where(and(eq(issueItems.issueId, issueId), eq(issueItems.type, 'artifact'), eq(issueItems.name, name))).get();
  // A version's file is in at most one artifacts submission (submission_files.file_id is unique).
  const rows = item ? tx.select({ version: issueItemVersions, submissionTitle: submissions.title }).from(issueItemVersions)
    .leftJoin(submissionFiles, and(eq(submissionFiles.fileId, issueItemVersions.fileId), eq(submissionFiles.role, 'artifact')))
    .leftJoin(submissions, eq(submissions.id, submissionFiles.submissionId))
    .where(eq(issueItemVersions.issueItemId, item.id)).orderBy(issueItemVersions.version).all() : [];
  const shown = version === undefined ? rows.at(-1) : rows.find(row => row.version.version === version);
  if (!shown) {
    if (version !== undefined) throw new AppError(404, 'not_found', `产物 ${name} 没有第 ${version} 版，${existingVersions(rows.map((row) => row.version))}`);
    return null;
  }
  const indexes = new Map(sessionsOfIssue(tx, issueId).map((row, at) => [row.id, at + 1]));
  return { name, version: shown.version.version,
    versions: rows.map(({ version: row, submissionTitle }) => ({ version: row.version, submissionTitle, sessionIndex: row.sessionId ? indexes.get(row.sessionId) ?? null : null, createdAt: row.createdAt })),
    file: await agentFile(tx, scope, issueId, shown.version.fileId ?? '', deliver) };
}

export { agentActivity } from './activities.ts';
