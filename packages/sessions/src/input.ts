import { and, eq } from 'drizzle-orm';
import { refreshBusy } from './busy.ts';
import { type Ctx, inputIdOf, iso, lastOrd, sessionRow, setDelivery, statusItems, updateSession } from './context.ts';
import { SessionsError, type Tx } from './host.ts';
import { continuationOf } from './continuation.ts';
import { writeEvent } from './outbox.ts';
import { markRecovering } from './recovery.ts';
import { asks } from './requests.ts';
import { asItems, type SessionRow } from './schema.ts';
import { updateItem } from './store.ts';
import type { SendOptions } from './types.ts';

// An input (kb/plans/coordinator/sessions-recovery.md「input.ts」): queued now and sent in its order. A
// session that has ended comes back for it (marked recovering, its device's queue claims it); one being
// stopped keeps it for after its end. Only a dead session refuses it. An input to a session waiting for
// its usage limit is a continue, whoever sends it and whenever. An input is known by its id (D10): send
// returns it; one the session has already is not queued again (D5: the proxy's send may come twice).
// fresh (issue-on-sessions.md 问题 2「启动」, I18): an ended session drops what its last run left in the same
// transaction, the Agent's session first, so its start is a new one and says started, never recovered.
// The first words of a retryStart session whose start failed before they came (open and send are two commands, so the
// start can fail first) were the start's: they fail as its queued ones did (failStart), and start nothing; the
// server's retry is a fresh input (I18, 决定 25(e)).

/** What a fresh input clears: as the server's prepareStart did for a session it started again. */
const FRESH: Partial<SessionRow> = {
  agentSessionId: null,
  transcriptPath: null,
  startedAt: null,
  contextUsage: null,
  endReason: null,
  endedAt: null,
  error: null,
  lastEnd: null,
  recoveryFailed: null,
  backgroundStop: null,
  usage: null,
};

/** The words of an input still queued become text; false when it is not queued any more, or there is none. */
export function replaceInput(ctx: Ctx, tx: Tx, sessionId: string, inputId: string, text: string): boolean {
  const item = tx
    .select()
    .from(asItems)
    .where(and(eq(asItems.sessionId, sessionId), eq(asItems.inputUuid, inputId)))
    .get();
  if (item?.data.kind !== 'user_message' || item.delivery !== 'queued') return false;
  updateItem(tx, item, { data: { ...item.data, text } }, iso(ctx.host.now()));
  ctx.soon(sessionId, { updated: [item.id] });
  return true;
}

/** Whether the session has an input on its timeline already. */
function hasInput(tx: Tx, sessionId: string): boolean {
  return !!tx
    .select({ id: asItems.id })
    .from(asItems)
    .where(and(eq(asItems.sessionId, sessionId), eq(asItems.kind, 'user_message')))
    .limit(1)
    .get();
}

export function send(
  ctx: Ctx,
  tx: Tx,
  sessionId: string,
  text: string,
  options: SendOptions & { answerRequestId?: string; afterInterrupt?: number } = {},
): string {
  const row = sessionRow(tx, sessionId);
  if (!row) throw new SessionsError('not_found', `no session ${sessionId}`);
  if (options.inputId !== undefined) {
    const known = tx
      .select({ id: asItems.id })
      .from(asItems)
      .where(and(eq(asItems.sessionId, sessionId), eq(asItems.inputUuid, options.inputId)))
      .get();
    if (known) return options.inputId;
  }
  if (row.dead) throw new SessionsError('session_dead', `session ${sessionId} cannot be used any more`);
  // Nothing goes in during a manual compaction (issue-on-sessions.md I35): refused, not kept, not applied.
  if (row.compacting) throw new SessionsError('session_compacting', `session ${sessionId} is compacting its context`);
  if (options.fresh && row.status !== 'ended')
    throw new SessionsError('session_not_ended', `session ${sessionId} has not ended: it cannot start over`);
  const late =
    !options.fresh &&
    !!row.launch.retryStart &&
    row.status === 'ended' &&
    row.endReason === 'failed' &&
    row.agentSessionId === null &&
    !hasInput(tx, sessionId);
  const inputId = options.inputId ?? ctx.host.newUuid();
  const continuation = asks(row) ? continuationOf(tx, row, options.origin) : undefined;
  const now = iso(ctx.host.now());
  const item = tx
    .insert(asItems)
    .values({
      sessionId,
      ord: lastOrd(tx, sessionId) + 1,
      kind: 'user_message',
      data: {
        kind: 'user_message',
        text,
        delivery: 'pending',
        ...(options.edited ? { edited: true as const } : {}),
        // An answer that went as a message (requests.ts): its request follows it.
        ...(options.answerRequestId !== undefined ? { answerRequestId: options.answerRequestId } : {}),
        ...(options.afterInterrupt !== undefined ? { afterInterrupt: options.afterInterrupt } : {}),
        ...(options.images?.length ? { images: options.images } : {}),
        // The detached questions it may go on past (I29), as they are now.
        ...(continuation ? { continuation } : {}),
      },
      delivery: 'queued',
      inputUuid: inputId,
      origin: options.origin ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .returning()
    .get();
  if (late) {
    setDelivery(tx, item, 'failed', now);
    writeEvent(
      tx,
      row,
      'input_failed',
      `item:${item.id}`,
      { at: now, input: inputIdOf(item), error: { code: 'start_failed', message: 'the session did not start' } },
      now,
    );
    ctx.soon(sessionId, { created: [item.id] });
    return inputId;
  }
  const patch: Partial<SessionRow> = {
    ...(options.fresh ? FRESH : {}),
    // An input to a session waiting for its usage limit is a continue, except an Issue's: its user's input ends the wait
    // (the old module's endWait), so that the next hit counts from 0. Only the device's own continue (quota.ts
    // continueDue) is the one the next hit counts up from.
    ...(row.usage?.phase === 'waiting' && !options.fresh
      ? { usage: statusItems(row) ? null : { ...row.usage, phase: 'continuing' as const } }
      : {}),
    // Its user's input: the background tasks stopped before are no longer news (tasks.ts).
    ...(row.backgroundStop !== null ? { backgroundStop: null } : {}),
    ...(row.status === 'ended' ? markRecovering(row, now) : {}),
  };
  if (Object.keys(patch).length) updateSession(tx, sessionId, patch, now);
  refreshBusy(ctx, tx, sessionId, now, 'input');
  ctx.soon(sessionId, { created: [item.id] });
  return inputId;
}
