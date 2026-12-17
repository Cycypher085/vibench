import { issueChanged, revisionOf } from '../issues/changes.ts';
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import type { WebEvent } from '../../bus.ts';
import type { Tx } from '../../db/client.ts';
import {
  agentQuota,
  issueItems,
  issueItemVersions,
  removedPlanRequests,
  sessionReports,
  sessionReportFiles,
  sessionItems,
  sessions,
  submissionFiles,
  submissions as submissionRows,
} from '../../db/schema.ts';
import { AppError } from '../../errors.ts';
import { runActivitiesOf, clearHistoryActivities, deleteRunActivities, latestActivity } from './activities.ts';
import { clearAttention, raiseAttention } from './attention.ts';
import { resetAfterRemoval, markAttentionPushed, type RunSnapshot, runOf, setRunStatus } from './runs.ts';
import { deleteUnreferencedFiles } from '../files.ts';
import { itemsLeftEmpty, listIssueItems, updateVersion } from './issue-items.ts';
import { findSessionOfIssue, nextUpdatedAt } from '../queries.ts';
import type { SessionRow } from '../views.ts';
import { waitingForSessions } from '../waiting.ts';
import { withFacts } from './facts.ts';


/** undefined selects all sessions, including orphaned summary helpers. */
export function removalScope(tx: Tx, issueId: string, codingIds?: string[]) {
  const all = tx.select().from(sessions).where(eq(sessions.issueId, issueId)).all();
  const coding = all.filter((s) => s.role === 'coding' && (!codingIds || codingIds.includes(s.id)));
  const selected = codingIds
    ? all.filter((s) =>
        coding.some(
          (c) =>
            c.id === s.id ||
            (s.role === 'side' &&
              ((s.source === 'report' && s.subjectSessionId === c.id) ||
              (s.source === 'summary' && (c.reporterSessionId === s.id || s.title === `找 ${c.id} 的总结`)))),
        ),
      )
    : all;
  const ids = selected.map((s) => s.id);
  // A plan's versions are the issue's (kb/plans/2026-11-11-plan-as-issue-data.md): they stay, without
  // their session. Artifacts' versions go with the session that submitted them.
  const submitted = tx
    .select({ version: issueItemVersions, type: issueItems.type })
    .from(issueItemVersions)
    .innerJoin(issueItems, eq(issueItems.id, issueItemVersions.issueItemId))
    .where(inArray(issueItemVersions.sessionId, ids))
    .all();
  const versions = submitted.filter((v) => v.type !== 'plan').map((v) => v.version);
  const planVersions = submitted.filter((v) => v.type === 'plan').map((v) => v.version);
  const versionIds = versions.map((v) => v.id);
  const itemIds = itemsLeftEmpty(tx, versions);
  const timeline = tx
    .select({ id: sessionItems.id, sessionId: sessionItems.sessionId })
    .from(sessionItems)
    .where(inArray(sessionItems.sessionId, ids))
    .all();
  // An activity names an item by its session too: numbers repeat between sessions. One without a
  // session can only mean a row of session_items, whose numbers do not repeat.
  const timelineKeys = new Set(timeline.map((i) => `${i.sessionId}/${i.id}`));
  const timelineIds = new Set(timeline.map((i) => i.id));
  const submissions = tx
    .select()
    .from(submissionRows)
    .where(and(eq(submissionRows.issueId, issueId), inArray(submissionRows.sessionId, ids)))
    .all();
  const reopen = tx
    .select()
    .from(issueItemVersions)
    .where(inArray(issueItemVersions.executionSessionId, ids))
    .all()
    .filter((v) => !versionIds.includes(v.id));
  const activities = runActivitiesOf(tx, issueId)
    .filter((a) => {
      const named = a.sessionItemId !== null && (a.sessionId === null ? timelineIds.has(a.sessionItemId) : timelineKeys.has(`${a.sessionId}/${a.sessionItemId}`));
      if ((a.sessionId && ids.includes(a.sessionId)) || named)
        return true;
      const data = a.data as Record<string, unknown>;
      if (a.kind === 'plan_version' || a.kind === 'plan_executed')
        return (
          versionIds.includes(String(data.versionId)) ||
          itemIds.includes(String(data.itemId)) ||
          (a.kind === 'plan_executed' && reopen.some((v) => v.id === data.versionId))
        );
      if (a.kind === 'verification_submitted' || a.kind === 'review_submitted')
        return submissions.some(
          (s) => s.kind === (a.kind === 'review_submitted' ? 'review' : 'verification') && s.number === data.number,
        );
      if (a.kind === 'artifacts_submitted') return submissions.some((s) => s.id === data.submissionId);
      return false;
    });
  return { issueId, selected, ids, versions, versionIds, planVersions, itemIds, submissions, reopen, activities };
}

export type RemovalScope = ReturnType<typeof removalScope>;

/** Only database changes. Stop all live processes and revalidate before entering this transaction. */
export function removeSessions(
  tx: Tx,
  issue: RunSnapshot,
  scope: RemovalScope,
  timestamp: string,
): WebEvent[] {
  tx.run(sql`PRAGMA defer_foreign_keys = ON`);
  // Each session's updatedAt as its views show it: on the device engine the replica's when that is later (决定 19).
  const ts = nextUpdatedAt(
    [revisionOf(tx, issue), ...scope.selected.map((s) => withFacts(tx, s).updatedAt)].sort().at(-1)!,
    timestamp,
  );
  tx.update(agentQuota).set({ sessionId: null }).where(inArray(agentQuota.sessionId, scope.ids)).run();
  // A version submitted by a session that goes too waits again without its request, which goes.
  // (The versions whose submitting session stays are reopened by removeOnDevice, with their requests.)
  const events = scope.reopen.map((v) => updateVersion(tx, v.id, { decision: null, decidedAt: null, executionSessionId: null }, ts));
  // clearAttention reads views: do it while every referenced version/activity still exists.
  const deletedActivities = new Set(scope.activities.map((a) => a.id));
  events.push(
    ...clearAttention(tx, issue.id, { by: 'ended' }, ts).filter(
      (e) => e.type === 'issue.activity.updated' && !deletedActivities.has(e.activity.id),
    ),
  );
  deleteRunActivities(tx, [...deletedActivities]);
  const reports = tx.select({ id: sessionReports.id }).from(sessionReports).where(or(inArray(sessionReports.sessionId, scope.ids), inArray(sessionReports.reporterSessionId, scope.ids))).all().map(r => r.id);
  tx.delete(sessionReportFiles).where(inArray(sessionReportFiles.reportId, reports)).run();
  tx.delete(sessionReports).where(inArray(sessionReports.id, reports)).run();
  // A removed artifact version's file leaves the artifacts submission that brought it, whoever made that.
  const versionFiles = scope.versions.flatMap((v) => (v.fileId === null ? [] : [v.fileId]));
  tx.delete(submissionFiles)
    .where(
      or(
        inArray(
          submissionFiles.submissionId,
          scope.submissions.map((s) => s.id),
        ),
        inArray(submissionFiles.fileId, versionFiles),
      ),
    )
    .run();
  tx.delete(submissionRows)
    .where(
      inArray(
        submissionRows.id,
        scope.submissions.map((s) => s.id),
      ),
    )
    .run();
  tx.delete(issueItemVersions).where(inArray(issueItemVersions.id, scope.versionIds)).run();
  tx.delete(issueItems).where(inArray(issueItems.id, scope.itemIds)).run();
  // Before the requests go: nothing points at them any more.
  for (const version of scope.planVersions)
    updateVersion(tx, version.id, { sessionId: null, requestId: null }, ts);
  deleteUnreferencedFiles(tx, issue.id);
  tx.delete(sessionItems).where(inArray(sessionItems.sessionId, scope.ids)).run();
  // The marks of their plans' requests the user deleted (plan-removal.ts): no foreign key takes them.
  tx.delete(removedPlanRequests).where(inArray(removedPlanRequests.sessionId, scope.ids)).run();
  tx.delete(sessions)
    .where(
      inArray(
        sessions.id,
        scope.selected.filter((s) => s.role === 'side').map((s) => s.id),
      ),
    )
    .run();
  tx.delete(sessions).where(inArray(sessions.id, scope.ids)).run();
  // Surviving artifact items may have lost their latest version; the plan's versions lost their session.
  for (const id of new Set([...scope.versions, ...scope.planVersions].map((v) => v.issueItemId))) {
    if (scope.itemIds.includes(id)) continue;
    tx.update(issueItems).set({ updatedAt: ts }).where(eq(issueItems.id, id)).run();
    events.push({
      type: 'issue.item.updated',
      issueId: issue.id,
      item: listIssueItems(tx, issue.id).find((item) => item.id === id)!,
    });
  }
  return [...events, ...settleIssue(tx, issue.id, ts)];
}

function settleIssue(tx: Tx, issueId: string, ts: string): WebEvent[] {
  const issue = runOf(tx, issueId);
  const main = findSessionOfIssue(tx, issueId);
  // Read through its facts: a session on the device keeps them in the replica (issue-sessions/facts.ts).
  const session = main && withFacts(tx, main);
  const missingId = session && !session.agentSessionId;
  setRunStatus(
    tx,
    issueId,
    {
      status: session ? (missingId ? 'error' : 'running') : 'draft',
      errorText: missingId ? (session.errorDetail ?? session.errorMessage ?? issue.errorText) : null,
    },
    ts,
    'defer',
  );
  resetAfterRemoval(tx, issueId, !session);
  const events: WebEvent[] = [];
  if (!session) {
    clearHistoryActivities(tx, issueId);
  } else {
    const waiting = waitingForSessions(tx, [session]).get(session.id);
    const reason = waiting === 'question' || waiting === 'plan' ? waiting : missingId ? 'error' : null;
    if (reason) {
      const activity = latestActivity(tx, session.id, reason === 'plan' ? 'plan_version' : reason);
      // raiseAttention builds a pre-marker issue snapshot; publish only the final snapshot below.
      events.push(
        ...raiseAttention(tx, issueId, reason, { activityId: activity?.id }, ts).filter(
          (e) => e.type !== 'issue.updated',
        ),
      );
      const current = runOf(tx, issueId);
      markAttentionPushed(tx, issueId, current.attentionSince);
    }
  }
  return [...events, ...issueChanged(tx, issueId, ts, 'refreshed')];
}
