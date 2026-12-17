import { and, asc, eq, gt, inArray, sql } from 'drizzle-orm';
import type { Tx } from './host.ts';
import type { ItemData, RequestData } from './items.ts';
import { asItems, type ItemRow, type SessionRow } from './schema.ts';

// A later input expires only detached permissions. Questions can still be answered as messages
// (kb/plans/2026-12-14-released-questions). Keep the evidence checks for older histories.

/** The kinds of item the evidence is in. */
const CONTINUATION_KINDS = ['user_message', 'session_started', 'session_interrupted', 'session_ended'];

export type ContinuationRow = Pick<ItemRow, 'id' | 'seq' | 'data' | 'sessionId' | 'requestId' | 'origin' | 'inputUuid'>;

export interface Continuation {
  requestIds: string[];
  afterSeq: number;
  resuming: boolean;
}

export function isExpiredByContinuation(data: ItemData): data is RequestData {
  return data.kind === 'request' && data.request.kind === 'permission';
}

/** The input that went on past the question, if one did. */
function continuedBy(
  question: ContinuationRow,
  history: ContinuationRow[],
  working: boolean,
): ContinuationRow | undefined {
  if (
    !isExpiredByContinuation(question.data) ||
    question.data.answerDelivery === 'pending' ||
    question.data.answerDelivery === 'unknown'
  )
    return undefined;
  const later = history.filter((row) => row.sessionId === question.sessionId && row.id > question.id);
  if (later.some((row) => uncertainAnswer(row, question.requestId!))) return undefined;
  return later.find((message) => {
    const data = message.data;
    if (data.kind !== 'user_message' || message.origin === 'question_answer' || message.origin === 'plan_review')
      return false;
    if (data.continuation) {
      if (!data.continuation.requestIds.includes(question.requestId!)) return false;
      if (data.delivery === 'delivered') return true;
      return (
        working &&
        data.delivery !== 'failed' &&
        data.continuation.resuming &&
        later.some((row) => row.data.kind === 'session_started' && (row.seq ?? 0) > data.continuation!.afterSeq)
      );
    }
    return (
      data.delivery === 'delivered' &&
      later.some(
        (row) =>
          row.id < message.id &&
          (row.data.kind === 'session_interrupted' ||
            row.data.kind === 'session_ended' ||
            (row.data.kind === 'session_started' && row.data.resumed)),
      )
    );
  });
}

function uncertainAnswer(row: Pick<ContinuationRow, 'data' | 'origin'>, requestId: string): boolean {
  const data = row.data;
  return (
    data.kind === 'user_message' &&
    row.origin === 'question_answer' &&
    (data.answerRequestId === requestId || data.answerRequestId === undefined) &&
    (data.delivery === 'pending' || data.delivery === 'unknown')
  );
}

/** The detached permissions that still wait. */
function detachedPermissions(tx: Tx, sessionId: string): ItemRow[] {
  return tx
    .select()
    .from(asItems)
    .where(
      and(
        eq(asItems.sessionId, sessionId),
        eq(asItems.kind, 'request'),
        sql`json_extract(${asItems.data}, '$.state') = 'pending'`,
        sql`json_extract(${asItems.data}, '$.detached') = 1`,
      ),
    )
    .all()
    .filter((row) => isExpiredByContinuation(row.data));
}

/** Taken as the input is written: permissions that come while it is on its way are not gone past. */
export function continuationOf(tx: Tx, row: SessionRow, origin: string | undefined): Continuation | undefined {
  if (origin === 'question_answer' || origin === 'plan_review') return undefined;
  return {
    requestIds: detachedPermissions(tx, row.id).map((question) => question.requestId!),
    afterSeq: row.lastSeq,
    // The process is not there: the input brings it back.
    resuming: row.status !== 'running',
  };
}

/** The permissions the session's history shows were gone past, each with the input that did it. */
export function continuedPermissions(
  tx: Tx,
  sessionId: string,
  working: boolean,
): { question: ItemRow; by: ContinuationRow }[] {
  const permissions = detachedPermissions(tx, sessionId);
  if (permissions.length === 0) return [];
  const history = tx
    .select()
    .from(asItems)
    .where(
      and(
        eq(asItems.sessionId, sessionId),
        gt(asItems.id, Math.min(...permissions.map((row) => row.id))),
        inArray(asItems.kind, CONTINUATION_KINDS),
      ),
    )
    .orderBy(asc(asItems.id))
    .all();
  return permissions.flatMap((question) => {
    const by = continuedBy(question, history, working);
    return by ? [{ question, by }] : [];
  });
}
