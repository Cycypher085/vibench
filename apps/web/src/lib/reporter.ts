import type { Issue, Session } from './api/types.ts';
import { sessionActivity } from './session-state.ts';
import { inToMerge } from './workflow-state.ts';

/**
 * A rerun can change the workflow, so only the idle main session can request it. A merge session
 * reports only in To Merge, as the server's reportable(): a merge midway is not reported. One that
 * can only be read is not reported again (409 session_read_only).
 */
export function canReport(issue: Issue | undefined, session: Session): boolean {
  return issue?.run.session?.id === session.id && !['done', 'cancelled'].includes(issue.run.status) && session.readOnly == null
    && (sessionActivity(session) === 'idle' || (session.status === 'interrupted' && session.paused && !session.busy)) && !session.waitingForUser
    && session.report?.status !== 'reporting' && !session.planMode
    && !['report', 'summary'].includes(session.source) && (session.source !== 'merge' || inToMerge(issue));
}
