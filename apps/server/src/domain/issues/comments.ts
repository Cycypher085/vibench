import type { ActivityDataByKind, AgentComment } from '@vibench/http';
import { and, asc, eq } from 'drizzle-orm';
import type { Tx } from '../../db/client.ts';
import { type IssueActivityRow, issueActivities } from '../../db/schema.ts';
import { invalidRequest } from '../../errors.ts';
import { recordOwnActivity } from './activities.ts';
import { isBlank } from '../text.ts';

// Issue 评论 (kb/docs/server-api.md「会话活动」): a note on an issue, written by the user on its own
// or with a cancel or a shelve, or from the command line with `vibench comment`. The rules and
// the reads are here; the HTTP schemas only check the shape. A comment is never sent to an agent: a
// new session's note only says how many there are (prompt-inputs.ts).

/** The most a comment may hold, as a plan's comments and a question's overall thoughts. */
const MAX_ISSUE_COMMENT_CHARS = 8192;

/** Throws invalid_request for a blank or too long comment. One that passes is kept exactly as written. */
export function checkComment(text: string): void {
  if (isBlank(text)) throw invalidRequest('评论不能为空或只有空白，不写就不要带上');
  if (text.length > MAX_ISSUE_COMMENT_CHARS) throw invalidRequest(`评论不能超过 ${MAX_ISSUE_COMMENT_CHARS} 个字符`);
}

/** In the caller's transaction, after its rules were checked. The author is in data. */
export function recordComment(tx: Tx, issueId: string, data: ActivityDataByKind['comment'], timestamp: string) {
  return recordOwnActivity(tx, { issueId, kind: 'comment', data }, timestamp);
}

/** The issue's comments, oldest first. */
export function commentsOf(tx: Tx, issueId: string): (IssueActivityRow & { data: ActivityDataByKind['comment'] })[] {
  return tx
    .select()
    .from(issueActivities)
    .where(and(eq(issueActivities.issueId, issueId), eq(issueActivities.kind, 'comment')))
    .orderBy(asc(issueActivities.createdAt), asc(issueActivities.position))
    .all() as (IssueActivityRow & { data: ActivityDataByKind['comment'] })[];
}

/** A comment as the command line reads it. indexIn: the author's session's number in its issue, null once deleted. */
export function agentComment(
  at: string,
  { text, author, action }: ActivityDataByKind['comment'],
  indexIn: (author: { issueId: string; sessionId: string }) => number | null,
): AgentComment {
  return {
    at,
    text,
    author: author.type === 'agent'
      ? { type: 'agent', issueNumber: author.issueNumber, sessionName: author.sessionName, sessionIndex: indexIn(author) }
      : author.type === 'coordinator' ? { type: 'coordinator', title: author.title, worker: author.worker }
      : author.type === 'client' ? { type: 'client', name: author.name } : { type: 'user' },
    ...(action ? { action: action.kind } : {}),
  };
}
