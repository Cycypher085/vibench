import { activityVersion, intervalOf, intervalsOf } from '../issue-sessions/attention-spans.ts';
import { type ActivityUpdatedEvent } from '../issues/changes.ts';
import type { AgentActivity, ActivityDataByKind, KnownIssueActivity } from '@vibench/http';
import type { Tx } from '../../db/client.ts';
import { issueActivities, issueRunActivities, type IssueRunActivityRow, type IssueAttentionSpan } from '../../db/schema.ts';
import { itemRowOf, itemTable } from '../issue-sessions/items.ts';
import { and, desc, eq, getTableColumns, inArray, lt, sql } from 'drizzle-orm';
import { sessionsOfIssue, requestRow } from '../queries.ts';
import { answersById } from '../question-answer.ts';
import { versionView } from '../issue-sessions/issue-items.ts';

/** SQLite applies ORDER BY and LIMIT to the combined result, including ties across tables. */
function timeline(tx: Tx, where: 'id' | 'issueId', value: string) {
  const own = tx.select({
    ...getTableColumns(issueActivities),
    sessionId: sql<string | null>`NULL`.as('sessionId'),
    sessionItemId: sql<number | null>`NULL`.as('sessionItemId'),
  }).from(issueActivities).where(eq(issueActivities[where], value));
  return tx.select().from(issueRunActivities).where(eq(issueRunActivities[where], value)).unionAll(own);
}

export function activityUpdated(tx: Tx, issueId: string, id: string): ActivityUpdatedEvent[] {
  const row = timeline(tx, 'id', id).get()!;
  const activity = toActivityView(tx, row);
  // A new message is pushed before the device creates its item. Historical reads still say unknown.
  if (activity.kind === 'user_message' && row.sessionItemId === null && row.createdAt === activity.updatedAt)
    activity.subject = { delivery: 'pending' };
  return [{ type: 'issue.activity.updated', issueId, activity }];
}

export function listActivities(tx: Tx, issueId: string): KnownIssueActivity[] {
  const spans = intervalsOf(tx, issueId);
  return timeline(tx, 'issueId', issueId).orderBy(sql`createdAt, position`).all()
    .map(row => toActivityView(tx, row, spans.get(row.id) ?? null));
}

/** Same boundaries as replyBefore in the Web's lib/workbench-view.ts. Resolve on read for historical questions too. */
function replyBeforeRequest(tx: Tx, sessionId: string, requestItemId: number) {
  const items = itemTable(tx, sessionId);
  const item = tx.select({ id: items.id, data: items.data }).from(items).where(and(
    eq(items.sessionId, sessionId), lt(items.id, requestItemId),
    inArray(items.kind, ['assistant_text', 'turn_end', 'session_ended', 'session_interrupted', 'user_message', 'request']),
  )).orderBy(desc(items.id)).limit(1).get();
  if (item?.data.kind === 'assistant_text') {
    const { text } = item.data;
    return { itemId: item.id, excerpt: text.slice(0, 300), length: text.length };
  }
}

/** Pushes carry the actual contract, including request/version/message state at read time. */
export function toActivityView(tx: Tx, row: IssueRunActivityRow, span: IssueAttentionSpan | null = intervalOf(tx, row.id) ?? null): KnownIssueActivity {
  const base = {
    id: row.id, issueId: row.issueId, sessionId: row.sessionId, sessionItemId: row.sessionItemId,
    attention: span ? { since: span.since, until: span.until, outcome: span.outcome } : null,
    createdAt: row.createdAt, updatedAt: activityVersion(row, span ?? undefined),
  };
  const items = row.sessionId === null ? undefined : itemTable(tx, row.sessionId);
  const item = row.sessionId === null || row.sessionItemId === null || !items ? undefined
    : itemRowOf(items, tx.select().from(items).where(and(eq(items.sessionId, row.sessionId), eq(items.id, row.sessionItemId))).get());
  if (row.kind === 'question') {
    const request = requestRow(item)?.data;
    const reply = row.sessionId !== null && row.sessionItemId !== null ? replyBeforeRequest(tx, row.sessionId, row.sessionItemId) : undefined;
    const answer = request?.answer ? answersById(request.answer) : undefined;
    const viaMessage = row.sessionId !== null && items && request ? !!tx.select({ id: items.id }).from(items).where(and(
      eq(items.sessionId, row.sessionId), eq(items.kind, 'user_message'),
      sql`json_extract(${items.data}, '$.answerRequestId') = ${request.requestId}`,
    )).limit(1).get() : false;
    return { ...base, kind: 'question', data: row.data as ActivityDataByKind['question'], subject: {
      state: request?.state ?? 'cancelled', ...(reply && { reply }),
      questions: (request?.request.kind === 'question' ? request.request.questions ?? [] : []).map(question => {
        const found = answer?.answers.find(value => value.question === question.id);
        return { question, ...(found ? { answer: { labels: found.labels, ...(found.custom !== undefined ? { custom: found.custom } : {}) } } : {}) };
      }),
      ...(answer?.comment !== undefined ? { comment: answer.comment } : {}), viaMessage,
    } };
  }
  if (row.kind === 'plan_version') {
    const data = row.data as ActivityDataByKind['plan_version'];
    const version = versionView(tx, data.versionId);
    return { ...base, kind: 'plan_version', data, subject: { state: version.state, annotationCount: version.annotations.length, ...(version.comment !== undefined ? { comment: version.comment } : {}) } };
  }
  if (row.kind === 'user_message') {
    return { ...base, kind: 'user_message', data: row.data as ActivityDataByKind['user_message'], subject: { delivery: item?.data.kind === 'user_message' ? item.data.delivery : 'unknown' } };
  }
  // The DB stores kind and data separately; recordActivity is the typed boundary that pairs them.
  return { ...base, kind: row.kind, data: row.data } as KnownIssueActivity;
}

export function agentActivity(tx: Tx, issueId: string, last = 50): AgentActivity[] {
  const indexes = new Map(sessionsOfIssue(tx, issueId).map((row, at) => [row.id, at + 1]));
  return timeline(tx, 'issueId', issueId)
    .orderBy(sql`createdAt DESC, id DESC`).limit(Math.min(last, 200)).all().reverse()
    .map(row => ({ at: row.createdAt, kind: row.kind, sessionIndex: row.sessionId ? indexes.get(row.sessionId) ?? null : null, data: row.data }));
}
