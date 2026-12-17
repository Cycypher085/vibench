import type { ApiClient } from '@/lib/api/client.ts';
import type { Issue } from '@/lib/api/types.ts';
import { clearState, deleteState } from '@/lib/session-state.ts';
import { apiError, type Stage } from './stage.ts';

export function sessionRemovalCalls(stage: Stage): Pick<ApiClient, 'deleteSession' | 'deleteSessions'> {
  return {
    deleteSession: (id) => {
      stage.sessionDeletes.push(id);
      return stage.answer('deleteSession', () => {
        const session = stage.session(id);
        const issue = stage.issue(session.issueId);
        check(deleteState(issue, session));
        return remove(stage, issue, [id]);
      });
    },
    deleteSessions: (id) => {
      stage.sessionClears.push(id);
      return stage.answer('deleteSessions', () => {
        const issue = stage.issue(id);
        check(clearState(issue));
        return remove(
          stage,
          issue,
          stage.sessionsOf(issue).map((s) => s.id),
        );
      });
    },
  };
}

function check(state: ReturnType<typeof clearState>): void {
  if (state.disabled) throw apiError({ status: 409, code: 'issue_busy', message: state.reason });
}

function remove(stage: Stage, issue: Issue, ids: string[]): Issue {
  const versions = new Set<string>();
  for (const item of stage.world.issueItems) {
    for (const v of item.versions) {
      const sourceGone = v.sessionId !== null && ids.includes(v.sessionId);
      if (sourceGone && item.type !== 'plan') {
        versions.add(v.id);
        continue;
      }
      if (v.executionSessionId && ids.includes(v.executionSessionId)) {
        v.decision = null;
        v.executionSessionId = null;
        v.decidedAt = null;
        v.updatedAt = stage.now();
        if (!sourceGone) {
          const request = stage.requestOf(v);
          request.state = 'pending';
          request.detached = true;
        }
      }
      // A plan's version outlives the session that submitted it (kb/plans/2026-11-11-plan-as-issue-data.md).
      if (sourceGone) Object.assign(v, { sessionId: null, requestId: null, updatedAt: stage.now() });
    }
    item.versions = item.versions.filter((v) => !versions.has(v.id));
  }
  stage.world.issueItems = stage.world.issueItems.filter((item) => item.versions.length);
  for (const id of ids) delete stage.world.items[id];
  stage.world.submissions = stage.world.submissions?.filter((submission) => !ids.includes(submission.sessionId));
  const sessions = stage.sessionsOf(issue).filter((s) => !ids.includes(s.id));
  const session = sessions.at(-1) ?? null;
  stage.world.activities = stage.world.activities?.filter(
    (a) =>
      a.issueId !== issue.id ||
      (!ids.includes(a.sessionId ?? '') &&
        !versions.has(String((a.data as Record<string, unknown>).versionId)) &&
        (session !== null || ['created', 'edited'].includes(a.kind))),
  );
  stage.push({ type: 'session.deleted', issueId: issue.id, sessionIds: ids });
  const reason = session?.waitingForUser;
  stage.setIssue(issue, {
    endedAt: null,
    run: {
      session,
      sessions,
      status: session ? (session.agentSessionId ? 'running' : 'error') : 'draft',
      errorText: null,
      shelf: null,
      attention: reason === 'plan' || reason === 'question' ? { reason, since: stage.now(), note: null, reportId: null } : null,
    },
  });
  return structuredClone(issue);
}
