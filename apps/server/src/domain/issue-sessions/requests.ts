import type { Tx } from '../../db/client.ts';
import { eq } from 'drizzle-orm';
import { issueItems } from '../../db/schema.ts';
import { AppError, invalidRequest, notFound } from '../../errors.ts';
import {
  type VersionAddress,
  type VersionChanges,
  requestOfVersion,
  requireVersion,
} from './issue-items.ts';
import type { Review } from './plan-review.ts';
import { type RequestRow, findRequest, requestRow, requireSession } from '../queries.ts';
import { type IssueItemVersionRow, versionState } from '../views.ts';
/** Writes down that an answer has reached claude. Returns what to push. */

type RequestData = RequestRow['data'];

export function requireRequest(tx: Tx, sessionId: string, requestId: string): RequestRow {
  requireSession(tx, sessionId);
  const row = requestRow(findRequest(tx, sessionId, requestId));
  if (!row) throw notFound('请求');
  return row;
}

/** The request as long as it is a question that still waits for its answer. */
export function requirePendingQuestion(tx: Tx, sessionId: string, requestId: string): RequestData {
  const { data } = requireRequest(tx, sessionId, requestId);
  if (data.request.kind !== 'question') throw invalidRequest(`这个请求不是提问（${data.toolName}），不能这样回答`);
  if (data.state !== 'pending') throw notPending();
  return data;
}

/**
 * The request as long as it is a permission that still waits for the user's decision. A detached one
 * cannot be decided: the tool call it asked about went away with the process.
 */
export function requirePendingPermission(tx: Tx, sessionId: string, requestId: string): RequestData {
  const { data } = requireRequest(tx, sessionId, requestId);
  if (data.request.kind !== 'permission') throw invalidRequest(`这个请求不是权限请求（${data.toolName}），不能这样回答`);
  if (data.state !== 'pending') throw notPending();
  if (data.detached)
    throw new AppError(409, 'request_not_pending', 'Agent 的进程重启过，已经不在等这个请求；要它重新做，发消息告诉它');
  return data;
}

/**
 * The version of a plan as long as it still waits: the user can annotate, send back or execute it.
 * With the request that brought it, which is where an answer goes; undefined once the session that
 * submitted it was deleted.
 */
export function requirePendingVersion(
  tx: Tx,
  address: VersionAddress,
): { version: IssueItemVersionRow; request: RequestRow | undefined } {
  const version = requireVersion(tx, address);
  if (versionState(version.decision, version.endedAs, 'plan') !== 'pending' || !isPlanItem(tx, version)) throw versionNotPending();
  return { version, request: requestOfVersion(tx, version) };
}

/** What the user wrote on a version, as it is stored: all of it replaces what was there. */
export function writtenOn(review: Review): VersionChanges {
  return { annotations: review.annotations, comment: review.comment ?? null };
}

function isPlanItem(tx: Tx, version: IssueItemVersionRow): boolean {
  return tx.select({ type: issueItems.type }).from(issueItems).where(eq(issueItems.id, version.issueItemId)).get()?.type === 'plan';
}

export function notPending(): AppError {
  return new AppError(409, 'request_not_pending', '这个请求已经回答过、已经作废，或者正在提交回答');
}

function versionNotPending(): AppError {
  return new AppError(409, 'version_not_pending', '这一版 plan 已经发回、已经执行、已经作废，或者正在发送、正在执行');
}
