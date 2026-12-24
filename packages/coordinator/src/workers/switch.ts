import { entryId } from '../entry-id.ts';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { WORKER_HANDBACK, workerMessage, workerPeerMessage, workerSwitchInput } from '@vibench/prompts';
import type { SessionState } from '@vibench/sessions';
import { taskRow } from '../components/tasks.ts';
import { batchSuffix, userWords } from '../composer/batch.ts';
import { workerBrief } from '../composer/brief.ts';
import { workerComposer } from '../composer/first-input.ts';
import { coordinatorRow, type Ctx } from '../context.ts';
import type { Tx } from '../host.ts';
import { crdAssignments, crdEntries, crdWorkerSessions, type WorkerSessionRow } from '../schema.ts';
import {
  endWorkerSession,
  insertEntry,
  insertWorkerSession,
  recordWorkerInput,
  setWorkerSwitch,
  takeSettlingRefused,
  updateCoordinator,
} from '../store.ts';
import type { SessionSwitchedContent, SwitchReason } from '../types.ts';
import { currentSession, openWorkerSession, workerRow, workerSessions } from './sessions.ts';

// Switching a Worker's session for a new one (kb/plans/coordinator/clocks-and-recovery.md「换 session」):
// one transaction, nothing sent before it commits (K11), so a restart midway leaves either nothing done or
// the new session registered with its start and first input for the sessions package to send.

/** What of a dead session's inputs goes on: the words carried after the brief, and the entries pointed at the new input. */
interface Kept {
  carried: { seqs: number[]; text: string }[];
  relink: number[];
}

/**
 * The inputs a dead session lists as not delivered (its recoveryFailed, read from the session, not the
 * event). The Router's go on, as first handed over (inputText); the first input does not (the brief has
 * it) but its entry moves on. The last brief does not either; the words that followed it do, once more
 * (followed). One whose result is unknown may have been handled: it stays. One that is no entry here, or
 * whose words cannot be read any more, is logged.
 */
function keptWords(ctx: Ctx, tx: Tx, id: string, session: WorkerSessionRow, facts: SessionState | undefined): Kept {
  const kept: Kept = { carried: [], relink: [] };
  const sessions = workerSessions(ctx.host);
  for (const inputId of facts?.dead ? (facts.recoveryFailed?.inputs ?? []) : []) {
    const where = { coordinatorId: id, sessionId: session.sessionId, inputId };
    const seqs = tx
      .select({ seq: crdEntries.seq })
      .from(crdEntries)
      .where(
        and(
          eq(crdEntries.coordinatorId, id),
          eq(crdEntries.inputSession, session.sessionId),
          eq(crdEntries.inputId, inputId),
        ),
      )
      .orderBy(asc(crdEntries.seq))
      .all()
      .map((e) => e.seq);
    if (!seqs.length) {
      ctx.log.warn('a Worker input not delivered is no entry of its coordinator: not carried', where);
      continue;
    }
    const input = sessions.input(session.sessionId, inputId, tx);
    if (input?.delivery === 'unknown') continue;
    // The tasks it asks about went with the old session's process.
    if (input?.origin === 'coordinator_wait_check') continue;
    if (input?.origin === 'coordinator_first_input') {
      kept.relink.push(...seqs);
      continue;
    }
    if (input?.origin === 'coordinator_brief') {
      kept.relink.push(...seqs);
      for (const seq of seqs) {
        const text = followed(ctx, tx, id, seq);
        if (text !== null) kept.carried.push({ seqs: [seq], text });
      }
      continue;
    }
    const text = sessions.inputText(session.sessionId, inputId, tx);
    if (text === undefined) {
      ctx.log.warn('the words of a Worker input not delivered are gone: not carried', where);
      continue;
    }
    kept.carried.push({ seqs, text });
    kept.relink.push(...seqs);
  }
  return kept;
}

/**
 * The words of an entry a lost brief carried (none for the first message, which the brief has): only
 * that whole input is kept, so the Router's message is composed again as
 * message_worker composed it, the Task as it is now; the user's words as written; and the fixed hand back
 * instruction. Other kinds stay in the brief, marked not delivered.
 */
function followed(ctx: Ctx, tx: Tx, id: string, seq: number): string | null {
  const entry = tx
    .select()
    .from(crdEntries)
    .where(and(eq(crdEntries.coordinatorId, id), eq(crdEntries.seq, seq)))
    .get()!;
  if (entry.kind === 'router.call' && entry.content.tool === 'open_worker') return null;
  if (entry.kind === 'worker.message' && entry.to !== 'router')
    return workerPeerMessage(entry.from, String(entry.content.text));
  if (entry.kind === 'user.message') return userWords(tx, entry);
  if (entry.kind === 'system.event' && entry.content.event === 'handed_back' && entry.content.summary !== false)
    return WORKER_HANDBACK;
  if (entry.kind !== 'router.call' || entry.content.tool !== 'message_worker') {
    ctx.log.warn('words after a lost brief of a kind not carried', { coordinatorId: id, seq, kind: entry.kind });
    return null;
  }
  const args = (entry.content.args ?? {}) as { message?: unknown; name?: unknown; task?: unknown };
  // The Router may have supplied a task on a follow-up. Only actual assignments carried a hint.
  const assignment =
    typeof args.task === 'string' &&
    typeof args.name === 'string' &&
    tx
      .select({ task: crdAssignments.task })
      .from(crdAssignments)
      .where(
        and(
          eq(crdAssignments.coordinatorId, id),
          eq(crdAssignments.worker, args.name),
          eq(crdAssignments.task, Number(args.task.slice(1))),
          eq(crdAssignments.entry, seq),
        ),
      )
      .get();
  return workerMessage(String(args.message ?? ''), assignment ? taskRow(tx, id, assignment.task) : undefined);
}

/**
 * The entries sent to the Worker whose input did not reach it: marked so in the brief. A dead session's
 * list says so also of an input the session does not have any more (its command cleared after 30 days).
 */
function undelivered(ctx: Ctx, tx: Tx, id: string, name: string): Set<number> {
  const sessions = tx
    .select({ sessionId: crdWorkerSessions.sessionId })
    .from(crdWorkerSessions)
    .where(and(eq(crdWorkerSessions.coordinatorId, id), eq(crdWorkerSessions.name, name)))
    .all()
    .map((s) => s.sessionId);
  const said = tx
    .select({ seq: crdEntries.seq, inputSession: crdEntries.inputSession, inputId: crdEntries.inputId })
    .from(crdEntries)
    .where(and(eq(crdEntries.coordinatorId, id), inArray(crdEntries.inputSession, sessions)))
    .all();
  const api = workerSessions(ctx.host);
  const lists = new Map<string, Set<string>>();
  const listed = (sessionId: string) => {
    if (!lists.has(sessionId)) {
      const facts = api.get(sessionId, tx);
      lists.set(sessionId, new Set(facts?.dead ? (facts.recoveryFailed?.inputs ?? []) : []));
    }
    return lists.get(sessionId)!;
  };
  return new Set(
    said
      .filter((e) => {
        // Taken with no input by the code before KI-158 (never carried now): not delivered.
        if (e.inputId === null) return true;
        const input = api.input(e.inputSession!, e.inputId, tx);
        return input ? input.delivery === 'failed' : listed(e.inputSession!).has(e.inputId!);
      })
      .map((e) => e.seq),
  );
}

export interface SwitchHow {
  /** The session to switch: nothing is done when it is not the Worker's current one any more. */
  from: string;
  reason: SwitchReason;
  /** What is sent now, after the brief and what is carried; seq: its entry (not listed in the brief). */
  send?: { text: string; seq?: number };
}

/**
 * Switches the Worker's current session for a new one: stops the old one unless dead, carries its words
 * not delivered, ends it with the reason, opens the new one as the Worker is registered and sends the
 * brief with the words, clears the request, records session_switched (for the Router when the old one
 * died, for the user only otherwise). The calls refused while the old session's record was on its way are
 * named on it, for the Router to act on: no later record of the old session comes to the Router. null:
 * `from` is not the current session (it was switched already).
 */
export function switchWorkerSession(ctx: Ctx, tx: Tx, id: string, name: string, how: SwitchHow) {
  const worker = workerRow(tx, id, name);
  const old = currentSession(tx, id, name);
  const coordinator = coordinatorRow(tx, id);
  if (!worker || worker.status !== 'active' || !old || old.sessionId !== how.from || !coordinator) return null;
  const sessions = workerSessions(ctx.host);
  const facts = sessions.get(old.sessionId, tx);
  if (facts && !facts.dead) sessions.stop(tx, old.sessionId);
  const kept = keptWords(ctx, tx, id, old, facts);
  const exclude = new Set([
    ...kept.carried.flatMap((c) => c.seqs),
    ...(how.send?.seq === undefined ? [] : [how.send.seq]),
  ]);
  const brief = workerBrief(ctx, tx, id, name, {
    suffix: batchSuffix(ctx.host.random()),
    exclude,
    undelivered: undelivered(ctx, tx, id, name),
  });
  const text = workerSwitchInput(brief, [...kept.carried.map((c) => c.text), ...(how.send ? [how.send.text] : [])]);
  const at = ctx.now();
  endWorkerSession(tx, id, name, old.n, at, how.reason);
  const sessionId = openWorkerSession(
    ctx.host,
    tx,
    coordinator,
    worker,
    workerComposer(tx, id, ctx.host).launch(worker),
  );
  insertWorkerSession(tx, { coordinatorId: id, name, n: old.n + 1, sessionId, startedAt: at, endedAt: null });
  const inputId = sessions.send(tx, sessionId, text, { origin: 'coordinator_brief' });
  for (const seq of kept.relink) recordWorkerInput(tx, id, seq, sessionId, inputId);
  setWorkerSwitch(tx, id, name, false);
  const dead = how.reason === 'dead';
  const refused = takeSettlingRefused(tx, old.sessionId);
  const error = dead ? (facts?.recoveryFailed?.error ?? facts?.error ?? null) : null;
  const content: SessionSwitchedContent = {
    event: 'session_switched',
    who: name,
    reason: how.reason,
    from: old.n,
    to: old.n + 1,
    ...(error ? { error } : {}),
    ...(refused.length ? { settlingRefused: refused.map((seq) => entryId(seq)) } : {}),
  };
  // As control/thread.ts appendEntry does, which this layer may not import: the entry, the time, a look.
  insertEntry(tx, id, {
    at,
    kind: 'system.event',
    from: 'system',
    to: dead || refused.length ? 'router' : null,
    expects: content.settlingRefused ? 'act' : dead ? 'info' : null,
    links: [name],
    content: content as unknown as Record<string, unknown>,
    byBatch: null,
    byAttempt: null,
    sessionId: null,
    turn: null,
    source: null,
  });
  updateCoordinator(tx, id, { updatedAt: at });
  ctx.kick(id);
  return { sessionId, inputId, working: false };
}
