import { unreleasedRuns, updateMainHold, runOf } from './runs.ts';
import { issueChanged } from '../issues/changes.ts';
import type { BranchHolder, MainHold } from '@vibench/http';
import type { WebEvent } from '../../bus.ts';
import type { Tx } from '../../db/client.ts';
import { type IssueQueueRow, type IssueStatus, type IssueWorktreeRow } from '../../db/schema.ts';
import { AppError } from '../../errors.ts';
import { recordActivity } from './activities.ts';
import { type SessionFacts, factsOf, factsOfMany } from './facts.ts';
import { requireProject, sessionsOfIssue, sessionsOfIssues, worktreesOf } from '../queries.ts';
import { pendingAt, pendingIn } from './queue.ts';
import { isAlive, type IssueRow, type ProjectRow, type SessionRow } from '../views.ts';

// Who holds a place on the main branch (kb/plans/2026-11-09-auto-queue.md「持有」, kb/docs/server-api.md
// 「主分支持有与排队」). An issue holds a place from its first session that writes code there until it
// ends, an Agent verification passes or the user releases it; a session that writes code working again
// takes it back. A worktree issue holds the project directory only while it merges.

export interface Place {
  deviceId: string;
  cwd: string;
}
export interface Hold {
  place: Place;
  /** When this hold began (MainHold.since). */
  since: string;
}

const NOT_HOLDING: readonly IssueStatus[] = ['draft', 'waiting', 'done', 'cancelled'];

const samePlace = (a: Place, b: Place) => a.deviceId === b.deviceId && a.cwd === b.cwd;
export const projectPlace = (project: Pick<ProjectRow, 'deviceId' | 'path'>): Place => ({ deviceId: project.deviceId, cwd: project.path });

/** It started there, or its start is under way: a session whose start failed holds nothing. */
const ran = (facts: SessionFacts) => facts.startedAt !== null || facts.status === 'starting';

/**
 * Every place the issue holds, the one of its newest session that writes code last. facts: the sessions' facts when the
 * caller read them already (a list's, factsOfMany: its statements do not grow with the sessions, review rl-p6-rev8 B3).
 */
function holdsOf(tx: Tx, issue: IssueRow, sessions = sessionsOfIssue(tx, issue.id), worktree: IssueWorktreeRow | null = worktreesOf(tx, [issue.id]).get(issue.id) ?? null, facts?: Map<string, SessionFacts>): Hold[] {
  if (NOT_HOLDING.includes(issue.status) || issue.mainReleasedAt !== null) return [];
  const factsOf$ = (session: SessionRow) => facts?.get(session.id) ?? factsOf(tx, session);
  const startOf = (session: SessionRow) => factsOf$(session).startedAt ?? session.createdAt;
  if (!worktree) {
    const writing = sessions.filter((session) => session.role === 'coding' && session.writesCode && ran(factsOf$(session)));
    const holds: Hold[] = [];
    for (const session of writing) {
      const place = { deviceId: session.deviceId, cwd: session.cwd };
      const index = holds.findIndex((hold) => samePlace(hold.place, place));
      const since = issue.mainReclaimedAt ?? (index < 0 ? startOf(session) : holds[index]!.since);
      if (index >= 0) holds.splice(index, 1);
      holds.push({ place, since });
    }
    return holds;
  }
  // Read only when it holds: a list of worktree issues does not read their project each.
  const place = () => projectPlace(requireProject(tx, issue.projectId));
  // B1: the merge after the issue entered To Merge, and what it left for the user to do.
  if (issue.toMergeAt !== null) {
    const merge = sessions.findLast((session) => session.source === 'merge' && session.createdAt >= issue.toMergeAt! && ran(factsOf$(session)));
    return merge ? [{ place: place(), since: startOf(merge) }] : [];
  }
  // B2: a merge on the way, while it runs.
  const main = sessions.at(-1);
  if (main?.source !== 'merge' || issue.status !== 'running' || issue.attentionReason || issue.shelvedAt) return [];
  const mainFacts = factsOf$(main);
  const merging = isAlive(mainFacts) || (mainFacts.status === 'interrupted' && mainFacts.autoResume !== null);
  return merging ? [{ place: place(), since: startOf(main) }] : [];
}

/** The place the issue holds, with when it began; null when it holds none. */
export function holdOf(tx: Tx, issue: IssueRow, sessions?: SessionRow[], worktree?: IssueWorktreeRow | null, facts?: Map<string, SessionFacts>): Hold | null {
  return holdsOf(tx, issue, sessions, worktree, facts).at(-1) ?? null;
}

export const branchHolder = (issue: IssueRow, queued: boolean): BranchHolder =>
  ({ id: issue.id, number: issue.number, title: issue.title, status: issue.status, queued });

/** The issues of the project that hold the place, but exceptIssueId, by number. */
export function holders(tx: Tx, project: Pick<ProjectRow, 'id'>, place: Place, exceptIssueId?: string): BranchHolder[] {
  const rows = unreleasedRuns(tx, project.id, NOT_HOLDING)
    .filter((issue) => issue.id !== exceptIssueId);
  const ids = rows.map((issue) => issue.id);
  const worktrees = worktreesOf(tx, ids);
  const sessions = sessionsOfIssues(tx, ids);
  const facts = factsOfMany(tx, [...sessions.values()].flat());
  return rows
    .filter((issue) => holdsOf(tx, issue, sessions.get(issue.id) ?? [], worktrees.get(issue.id) ?? null, facts).some((hold) => samePlace(hold.place, place)))
    .map((issue) => branchHolder(issue, false));
}

/**
 * What stands in the way of a new request of issueId at the place: its holders, then the queue entries
 * that wait for it, in the order they queued. None when the issue holds the place itself.
 */
export function blockers(tx: Tx, project: Pick<ProjectRow, 'id'>, place: Place, issueId: string): BranchHolder[] {
  if (holdsOf(tx, runOf(tx, issueId)).some((hold) => samePlace(hold.place, place))) return [];
  const queued = pendingAt(tx, place).filter((entry) => entry.issueId !== issueId);
  return [...holders(tx, project, place, issueId), ...queued.map((entry) => branchHolder(runOf(tx, entry.issueId), true))];
}

export function mainBranchBusy(issues: BranchHolder[]): AppError {
  return new AppError(409, 'main_branch_busy', '主分支被其他 Issue 占用', undefined, {}, { issues });
}

/** Issue.run.mainHold. `entries`: the queue (queue.ts queueEntries). */
export function mainHoldOf(tx: Tx, issue: IssueRow, sessions: SessionRow[], worktree: IssueWorktreeRow | null, entries: IssueQueueRow[], facts?: Map<string, SessionFacts>): MainHold | null {
  const hold = holdOf(tx, issue, sessions, worktree, facts);
  if (!hold) return null;
  return {
    since: hold.since,
    queuedBehind: pendingIn(entries, hold.place).filter((entry) => entry.issueId !== issue.id).length,
    deviceId: hold.place.deviceId,
    cwd: hold.place.cwd,
  };
}

/** 释放主分支: the issue lets the place go, a verification passed or the user asked. */
export function release(tx: Tx, issueId: string, by: 'verification' | 'user', timestamp: string): WebEvent[] {
  updateMainHold(tx, issueId, { mainReleasedAt: timestamp });
  const activity = recordActivity(tx, { issueId, kind: 'main_released', data: { by } }, timestamp);
  return [...activity.webEvents, ...issueChanged(tx, issueId, timestamp, 'touched')];
}

/**
 * 重新占用: a session of a released issue that writes code works again (it started, or the user's
 * message or answer to it was taken). Only on the main branch, where it would hold the place: there,
 * or the merge of a worktree issue.
 */
export function reclaim(tx: Tx, session: SessionRow, timestamp: string): WebEvent[] {
  if (session.role !== 'coding' || !session.writesCode) return [];
  const issue = runOf(tx, session.issueId);
  if (issue.mainReleasedAt === null || issue.status === 'done' || issue.status === 'cancelled') return [];
  if (session.source !== 'merge' && worktreesOf(tx, [issue.id]).has(issue.id)) return [];
  updateMainHold(tx, issue.id, { mainReleasedAt: null, mainReclaimedAt: timestamp });
  const activity = recordActivity(tx, { issueId: issue.id, sessionId: session.id, kind: 'main_reclaimed', data: {} }, timestamp);
  return [...activity.webEvents, ...issueChanged(tx, issue.id, timestamp, 'touched')];
}
