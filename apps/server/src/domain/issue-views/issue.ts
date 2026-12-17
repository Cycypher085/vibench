import { placementOf } from '../kanban/categories.ts';
import { projectRuns, runOf } from '../issue-sessions/runs.ts';
import type { AgentId, ClaudeRuntimeOverride as ClaudeRuntimeOverrideView, IssueAttachment, IssueRun, IssueStatus, WaitingForUser, Workspace } from '@vibench/http';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { WebEvent } from '../../bus.ts';
import type { Tx } from '../../db/client.ts';
import { type IssueWorktreeRow, issueDependencies, kanbanPlacements, sessions } from '../../db/schema.ts';
import { attachmentsOf } from '../issues/attachments.ts';
import { revisionOf, type IssueChange } from '../issues/changes.ts';
import { dependenciesOf } from '../issues/core.ts';
import { factsOfMany, type SessionFacts } from '../issue-sessions/facts.ts';
import { pendingInputsFor } from '../issue-sessions/pending.ts';
import { mainHoldOf } from '../issue-sessions/main-branch.ts';
import { requireProject, sessionsOfIssue, worktreesOf } from '../queries.ts';
import { queueEntries, queueView } from '../issue-sessions/queue.ts';
import { latestSubmissionsOf } from '../issue-sessions/submissions.ts';
import { type IssueRow, type IssueView, type MainView, type SessionRow, type SessionSubmissions, type SessionView, isEnded, toIssueWorktreeView, toSessionView } from '../views.ts';
import { SessionWaiting, waitingForSessions } from '../waiting.ts';

export function issueUpdated(tx: Tx, issueId: string, _timestamp: string, what: IssueChange): WebEvent[] {
  if (what === 'created' || (typeof what === 'object' && what.deferView)) return [];
  return [{ type: 'issue.updated', issue: issueView(tx, issueId) }];
}

export function issueView(tx: Tx, issueId: string): IssueView {
  const issue = runOf(tx, issueId);
  const sessions = sessionsOfIssue(tx, issueId);
  const worktree = worktreesOf(tx, [issueId]).get(issueId) ?? null;
  const facts = factsOfMany(tx, sessions);
  return toIssueView(tx, issue, placementOf(tx, issueId).categoryId, dependenciesOf(tx, issueId), sessions.map(session => ({ ...session, ...facts.get(session.id)! })), worktree, waitingForSessions(tx, sessions, facts), latestSubmissionsOf(tx, sessions), attachmentsOf(tx, [issueId]).get(issueId), mainViewOf(tx, issue, sessions, worktree, undefined, facts), pendingInputsFor(tx, sessions));
}

/**
 * Issue.run.queue and Issue.run.mainHold (domain/issue-sessions/queue.ts, domain/issue-sessions/main-branch.ts). A list passes the queue it
 * read once (queueEntries) for all its issues.
 */
export function mainViewOf(tx: Tx, issue: IssueRow, sessions: SessionRow[], worktree: IssueWorktreeRow | null, entries = queueEntries(tx), facts?: Map<string, SessionFacts>): MainView {
  return { queue: queueView(tx, issue, entries, sessions), mainHold: mainHoldOf(tx, issue, sessions, worktree, entries, facts) };
}

export function listByProject(tx: Tx, projectId: string): IssueView[] {
  requireProject(tx, projectId);
  const rows = projectRuns(tx, projectId, 'recent');
  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  // The issues' own sessions: a side agent's (finding a summary) is not one of them.
  const allSessions = tx
    .select()
    .from(sessions)
    .where(and(inArray(sessions.issueId, ids), eq(sessions.role, 'coding')))
    .orderBy(asc(sessions.createdAt), asc(sql`rowid`))
    .all();
  const byIssue = new Map<string, SessionRow[]>();
  for (const session of allSessions) {
    const group = byIssue.get(session.issueId) ?? [];
    group.push(session);
    byIssue.set(session.issueId, group);
  }
  // Read for all the sessions at once: the list's statements do not grow with them (review rl-p6-rev8 B3).
  const facts = factsOfMany(tx, allSessions);
  const waiting = waitingForSessions(tx, allSessions, facts);
  const pending = pendingInputsFor(tx, allSessions);
  // Every Issue has a placement. Include it in the dependency read even for cards with no dependencies.
  const cards = tx
    .select({
      issueId: kanbanPlacements.issueId, categoryId: kanbanPlacements.categoryId,
      dependsOn: issueDependencies.dependsOnIssueId,
    })
    .from(kanbanPlacements)
    .leftJoin(issueDependencies, eq(issueDependencies.issueId, kanbanPlacements.issueId))
    .where(inArray(kanbanPlacements.issueId, ids))
    .orderBy(issueDependencies.dependsOnIssueId)
    .all();
  const byIssueId = new Map<string, { categoryId: string; dependsOn: string[] }>();
  for (const { issueId, categoryId, dependsOn } of cards) {
    const card = byIssueId.get(issueId) ?? { categoryId, dependsOn: [] };
    if (dependsOn !== null) card.dependsOn.push(dependsOn);
    byIssueId.set(issueId, card);
  }
  const worktrees = worktreesOf(tx, ids);
  const submissions = latestSubmissionsOf(tx, allSessions);
  const attachments = attachmentsOf(tx, ids);
  const entries = queueEntries(tx);
  return rows.map((row) =>
    toIssueView(
      tx,
      row,
      byIssueId.get(row.id)!.categoryId,
      byIssueId.get(row.id)!.dependsOn,
      (byIssue.get(row.id) ?? []).map((session) => ({ ...session, ...facts.get(session.id)! })),
      worktrees.get(row.id) ?? null,
      waiting,
      submissions,
      attachments.get(row.id),
      mainViewOf(tx, row, byIssue.get(row.id) ?? [], worktrees.get(row.id) ?? null, entries, facts),
      pending,
    ),
  );
}

/**
 * sessions: the issue's sessions, oldest first, the last one the main session. waiting: what each of
 * them waits for. worktree: its row in issue_worktrees, null when it has none (a main-branch issue,
 * or a worktree issue that has not started). submissions: what its sessions submitted, by session
 * (latestSubmissionsOf in submissions.ts).
 */
export function toIssueView(
  tx: Tx,
  row: IssueRow,
  categoryId: string,
  dependsOn: string[],
  sessions: SessionRow[],
  worktree: IssueWorktreeRow | null,
  waiting: Map<string, WaitingForUser> = new Map(),
  submissions: Map<string, SessionSubmissions> = new Map(),
  attachments: IssueAttachment[] = [],
  main: MainView = { queue: null, mainHold: null },
  pending: Map<string, SessionView['pendingInputs']> = new Map(),
): IssueView {
  const ended = isEnded(row);
  const views = sessions.map(session =>
    toSessionView(session, ended, waiting.get(session.id) ?? null, submissions.get(session.id), pending.get(session.id),
      waiting instanceof SessionWaiting ? waiting.questions.get(session.id) : null));
  const run: Required<IssueRun> = {
    taskBranch: row.taskBranch,
    deviceId: row.deviceId,
    agent: row.agent,
    provider: row.agent === 'claude' ? (row.provider ?? 'subscription') : null,
    model: row.model,
    effort: row.effort,
    planMode: row.planMode,
    workspace: row.workspace satisfies Workspace,
    extraRequirements: row.extraRequirements,
    verificationMode: row.verificationMode,
    verificationProvider: row.verificationProvider,
    verificationAgent: row.verificationAgent satisfies AgentId | null,
    verificationModel: row.verificationModel,
    verificationEffort: row.verificationEffort,
    autoReview: row.autoReview,
    initialKind: row.initialKind,
    designSkills: row.designSkills,
    executeProvider: row.executeProvider,
    executeAgent: row.executeAgent,
    executeModel: row.executeModel,
    executeEffort: row.executeEffort,
    reviewProvider: row.reviewProvider,
    reviewAgent: row.reviewAgent,
    reviewModel: row.reviewModel,
    reviewEffort: row.reviewEffort,
    toMergeAt: row.toMergeAt,
    mergeProvider: row.mergeProvider,
    mergeAgent: row.mergeAgent,
    mergeModel: row.mergeModel,
    mergeEffort: row.mergeEffort,
    autoMerge: row.autoMerge,
    queue: main.queue,
    mainHold: main.mainHold,
    mainReleasedAt: row.mainReleasedAt,
    claudeRuntimeOverride: row.claudeRuntimeOverride satisfies ClaudeRuntimeOverrideView | null,
    status: row.status satisfies IssueStatus,
    errorText: row.errorText,
    attention:
      row.attentionReason && row.attentionSince
        ? { reason: row.attentionReason, since: row.attentionSince, note: row.attentionNote, reportId: row.attentionReportId }
        : null,
    shelf: row.shelvedReason && row.shelvedAt ? { reason: row.shelvedReason, at: row.shelvedAt } : null,
    endedAt: row.endedAt,
    delivery: views.findLast(session => session.delivery !== null)?.delivery ?? null,
    worktree: worktree && toIssueWorktreeView(worktree, ended),
    session: views.at(-1) ?? null,
    sessions: views,
  };
  const revision = revisionOf(tx, row);
  return {
    id: row.id,
    projectId: row.projectId,
    number: row.number,
    title: row.title,
    description: row.description,
    attachments,
    dependsOn,
    state: row.state,
    planned: row.planned,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    endedAt: row.issueEndedAt,
    run,
    board: { categoryId },
    revision,
  };
}
