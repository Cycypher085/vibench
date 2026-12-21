import { effectiveFeatures } from './features.ts';
import { entryId, entrySeq } from './entry-id.ts';
import { allTasks, readyTasks, taskNotes, taskWorkers } from './components/tasks.ts';
import { allFlags } from './components/flags.ts';
import { waitingSince } from './components/questions.ts';
import { pendingReminders, reminderId } from './components/reminders.ts';
import {
  inputFailStreak,
  interruptibleSession,
  replyInFlight,
  workerRow,
  sessionWorkerState,
} from './workers/sessions.ts';
import { stalledOf, workerStall } from './workers/stall.ts';
import { backgroundInput } from './composer/clocks.ts';
import { lastPrivateSpeech } from './workers/direct.ts';
import { routerSessionById } from './control/router.ts';
import {
  crdTaskNotes,
  crdWorkers,
  crdWorkerSessions,
  type WorkerRow,
  crdReplyFiles,
  crdQuestions,
  type AttachmentRow,
  type ReplyFileRow,
} from './schema.ts';
import { allArtifacts, displayArtifact, questionMaterials } from './components/artifacts.ts';
import { attachmentRows } from './components/attachments.ts';
import type { Ctx } from './context.ts';
import { and, asc, count, desc, eq, gt, inArray, isNull, lt, max, min, or, sql } from 'drizzle-orm';
import { waitingEntry } from './entries.ts';
import { pendingPredicate } from './control/thread.ts';
import { allDecisions } from './components/decisions.ts';
import { coordinatorRow } from './context.ts';
import type { Tx } from './host.ts';
import {
  type AttemptRow,
  type BatchRow,
  type CoordinatorRow,
  crdBatchAttempts,
  crdBatches,
  crdCoordinators,
  crdEntries,
  type DecisionRow,
  type EntryRow,
} from './schema.ts';

// The host's reads (kb/plans/coordinator/coordinator-loop.md「给 host 的入口」): straight from the
// database, outside any transaction of the package's. What a screen shows of them is phase 11's.

/** A page of the Thread: after a seq (oldest first from there), before one, or the latest. */
export interface ThreadPage {
  after?: number;
  before?: number;
  /** At most this many entries; 100 if not given. */
  limit?: number;
}

export const THREAD_PAGE = 100;

export interface BatchView {
  batch: BatchRow;
  /** Oldest first. */
  attempts: AttemptRow[];
}

export interface StatusRead {
  title: string | null;
  titleSetBy: CoordinatorRow['titleSetBy'];
  goal: string | null;
  summary: string | null;
  next: string | null;
  updatedAt: string | null;
}

function withFeatures(row: CoordinatorRow): CoordinatorRow {
  const p = row.preference;
  return {
    ...row,
    features: effectiveFeatures(row),
    preference: p
      ? {
          ...p,
          router: {
            ...p.router,
            contextLimit: p.router.contextLimit ?? null,
            workerMessages: p.router.workerMessages ?? true,
          },
        }
      : p,
  };
}

/** Every coordinator, newest first. */
export function listCoordinators(db: Tx): CoordinatorRow[] {
  return db
    .select()
    .from(crdCoordinators)
    .orderBy(desc(crdCoordinators.createdAt), desc(crdCoordinators.id))
    .all()
    .map(withFeatures);
}

/** One coordinator whole: its Status, its Router's state, why and since when. */
export function getCoordinator(db: Tx, coordinatorId: string): CoordinatorRow | null {
  const row = coordinatorRow(db, coordinatorId);
  return row ? withFeatures(row) : null;
}

/** Pending reminders, earliest due first. */
export function readReminders(db: Tx, coordinatorId: string) {
  return pendingReminders(db, coordinatorId).map(({ n, dueAt, text, createdAt }) => ({
    id: reminderId(n),
    dueAt,
    text,
    createdAt,
  }));
}

/** Entries by seq, oldest first, each with the batch it went in (inBatch). */
export function readThread(db: Tx, coordinatorId: string, page: ThreadPage = {}): EntryRow[] {
  const limit = page.limit ?? THREAD_PAGE;
  const of = eq(crdEntries.coordinatorId, coordinatorId);
  if (page.after !== undefined)
    return db
      .select()
      .from(crdEntries)
      .where(and(of, gt(crdEntries.seq, page.after)))
      .orderBy(asc(crdEntries.seq))
      .limit(limit)
      .all();
  const where = page.before === undefined ? of : and(of, lt(crdEntries.seq, page.before));
  return db.select().from(crdEntries).where(where).orderBy(desc(crdEntries.seq)).limit(limit).all().reverse();
}

export function readEntry(db: Tx, id: string, seq: number) {
  return (
    db
      .select()
      .from(crdEntries)
      .where(and(eq(crdEntries.coordinatorId, id), eq(crdEntries.seq, seq)))
      .get() ?? null
  );
}

export function threadState(db: Tx, id: string) {
  const of = eq(crdEntries.coordinatorId, id);
  const lastSeq =
    db
      .select({ n: max(crdEntries.seq) })
      .from(crdEntries)
      .where(of)
      .get()?.n ?? null;
  const pending = db
    .select({ first: min(crdEntries.seq), count: count() })
    .from(crdEntries)
    .where(pendingPredicate(id))
    .get()!;
  const unfinished = db
    .select({ n: crdBatches.n })
    .from(crdBatches)
    .where(and(eq(crdBatches.coordinatorId, id), eq(crdBatches.state, 'processing')));
  const inFlight = db
    .select({ first: min(crdEntries.seq) })
    .from(crdEntries)
    .where(and(of, or(inArray(crdEntries.inBatch, unfinished), inArray(crdEntries.byBatch, unfinished))))
    .get()?.first;
  // A reply whose paths are still to be looked up: its replyFiles may still change (B4).
  const unchecked = db
    .select({ first: min(crdEntries.seq) })
    .from(crdEntries)
    .where(and(of, eq(crdEntries.kind, 'worker.turn_end'), isNull(crdEntries.filesCheckedAt)))
    .get()?.first;
  const held = db
    .select({ first: min(crdEntries.seq) })
    .from(crdEntries)
    .where(and(of, waitingEntry()))
    .get()?.first;
  const first = Math.min(pending.first ?? Infinity, inFlight ?? Infinity, unchecked ?? Infinity, held ?? Infinity);
  return { lastSeq, stableSeq: Number.isFinite(first) ? first - 1 : lastSeq, pendingCount: pending.count };
}

export function readThreadPage(db: Tx, id: string, page: ThreadPage = {}) {
  const limit = page.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 200 || (page.after !== undefined && page.before !== undefined))
    throw new RangeError('invalid Thread page');
  const entries = readThread(db, id, { ...page, limit });
  const state = threadState(db, id);
  // Entry seqs start at one, and appendEntry commits without gaps.
  const last = state.lastSeq ?? 0;
  const hasBefore = last > 0 && (entries[0] ? entries[0].seq > 1 : page.after !== undefined && page.after >= last);
  const hasAfter =
    last > 0 && (entries.length ? entries.at(-1)!.seq < last : page.before !== undefined && page.before <= 1);
  return { entries, hasBefore, hasAfter, ...state };
}

/** Complete input and output ranges even when the visible page starts in the middle of a block. */
export function blockPlacement(db: Tx, id: string, n: number) {
  const of = eq(crdEntries.coordinatorId, id);
  const range = { count: count(), firstSeq: min(crdEntries.seq), lastSeq: max(crdEntries.seq) };
  const inputs = db
    .select(range)
    .from(crdEntries)
    .where(and(of, eq(crdEntries.inBatch, n)))
    .get()!;
  const { replySeq, ...outputs } = db
    .select({
      ...range,
      replySeq: sql<number | null>`max(case when ${crdEntries.kind} = 'router.turn_end' then ${crdEntries.seq} end)`,
    })
    .from(crdEntries)
    .where(and(of, eq(crdEntries.byBatch, n)))
    .get()!;
  return { inputs, outputs, replySeq };
}

/** A batch and its attempts; null if there is no such batch. */
export function readBatch(db: Tx, coordinatorId: string, n: number): BatchView | null {
  const batch = db
    .select()
    .from(crdBatches)
    .where(and(eq(crdBatches.coordinatorId, coordinatorId), eq(crdBatches.n, n)))
    .get();
  return batch ? { batch, attempts: attemptsOf(db, coordinatorId, [n]).get(n) ?? [] } : null;
}

export function readBlocks(db: Tx, id: string, numbers: number[]): BatchView[] {
  if (!numbers.length) return [];
  const rows = db
    .select()
    .from(crdBatches)
    .where(and(eq(crdBatches.coordinatorId, id), inArray(crdBatches.n, numbers)))
    .orderBy(crdBatches.n)
    .all();
  const attempts = attemptsOf(db, id, numbers);
  return rows.map((batch) => ({ batch, attempts: attempts.get(batch.n) ?? [] }));
}

/** The latest count batches, oldest first, each with its attempts. */
export function recentBatches(db: Tx, coordinatorId: string, count: number): BatchView[] {
  const batches = db
    .select()
    .from(crdBatches)
    .where(eq(crdBatches.coordinatorId, coordinatorId))
    .orderBy(desc(crdBatches.n))
    .limit(count)
    .all()
    .reverse();
  const attempts = attemptsOf(
    db,
    coordinatorId,
    batches.map((batch) => batch.n),
  );
  return batches.map((batch) => ({ batch, attempts: attempts.get(batch.n) ?? [] }));
}

function attemptsOf(db: Tx, coordinatorId: string, batches: number[]): Map<number, AttemptRow[]> {
  const rows = db
    .select()
    .from(crdBatchAttempts)
    .where(and(eq(crdBatchAttempts.coordinatorId, coordinatorId), inArray(crdBatchAttempts.batch, batches)))
    .orderBy(asc(crdBatchAttempts.batch), asc(crdBatchAttempts.n))
    .all();
  const byBatch = new Map<number, AttemptRow[]>();
  for (const row of rows) {
    const attempts = byBatch.get(row.batch);
    if (attempts) attempts.push(row);
    else byBatch.set(row.batch, [row]);
  }
  return byBatch;
}

/** The title and the Status's three parts; null if there is no such coordinator. */
export function readStatus(db: Tx, coordinatorId: string): StatusRead | null {
  const row = coordinatorRow(db, coordinatorId);
  if (!row) return null;
  return {
    title: row.title,
    titleSetBy: row.titleSetBy,
    goal: row.goal,
    summary: row.summary,
    next: row.next,
    updatedAt: row.statusUpdatedAt,
  };
}

/** Every Decision, oldest first. */
export function readDecisions(db: Tx, coordinatorId: string): DecisionRow[] {
  return allDecisions(db, coordinatorId);
}
export function boardTasks(tx: Tx, id: string, task?: number) {
  const rows = allTasks(tx, id);
  const ready = new Set(readyTasks(rows));
  const selected = task === undefined ? rows : rows.filter((row) => row.n === task);
  return selected.map((row) => ({ ...row, ready: ready.has(row.n), workers: taskWorkers(tx, id, row.n) }));
}

/** The host's API 80 single-note projection is restricted to Router-authored progress. */
export function readTasks(tx: Tx, id: string) {
  return boardTasks(tx, id).map((row) => ({
    ...row,
    note: taskNotes(tx, id, row.n, 1, 'router')[0]?.text ?? null,
  }));
}
export function tasksWithNotes(db: Tx, id: string) {
  const rows = db
    .select({ task: crdTaskNotes.task, by: crdTaskNotes.author, at: crdTaskNotes.at, text: crdTaskNotes.text })
    .from(crdTaskNotes)
    .where(eq(crdTaskNotes.coordinatorId, id))
    .orderBy(crdTaskNotes.task, crdTaskNotes.n)
    .all();
  const notes = new Map<number, Omit<(typeof rows)[number], 'task'>[]>();
  for (const { task, ...note } of rows) {
    const history = notes.get(task);
    if (history) history.push(note);
    else notes.set(task, [note]);
  }
  return boardTasks(db, id).map((task) => ({ ...task, notes: notes.get(task.n) ?? [] }));
}

export function workerMessage(db: Tx, id: string, name: string) {
  // The successful open/message call records the receiving session and item in the same transaction.
  const targets = db
    .select({ id: crdWorkerSessions.sessionId })
    .from(crdWorkerSessions)
    .where(and(eq(crdWorkerSessions.coordinatorId, id), eq(crdWorkerSessions.name, name)));
  const row = db
    .select({ at: crdEntries.at, seq: crdEntries.seq, content: crdEntries.content })
    .from(crdEntries)
    .where(
      and(
        eq(crdEntries.coordinatorId, id),
        eq(crdEntries.kind, 'router.call'),
        eq(crdEntries.rejected, false),
        inArray(crdEntries.inputSession, targets),
      ),
    )
    .orderBy(desc(crdEntries.seq))
    .limit(1)
    .get();
  const text = (row?.content.args as { message?: unknown } | undefined)?.message;
  return row && typeof text === 'string' ? { text, at: row.at, seq: row.seq } : null;
}

export const readFlags = allFlags;

/** What reading a Worker needs: the host (its sessions) and the limits. */
type ReadCtx = Pick<Ctx, 'host' | 'limits'>;

/** now: the time it is read at (ISO; the host's now when not given), the clocks' own when they read. */
export function readWorker(ctx: ReadCtx, tx: Tx, id: string, name: string, now?: string) {
  const row = workerRow(tx, id, name);
  return row ? workerDetails(ctx, tx, row, now ?? ctx.host.now().toISOString()) : null;
}
/** now: what the state of the moment is worked out against (10b's stalled). */
function workerDetails(ctx: ReadCtx, tx: Tx, row: WorkerRow, now: string) {
  const { host } = ctx;
  const history = tx
    .select()
    .from(crdWorkerSessions)
    .where(and(eq(crdWorkerSessions.coordinatorId, row.coordinatorId), eq(crdWorkerSessions.name, row.name)))
    .orderBy(crdWorkerSessions.n)
    .all();
  const last = history.at(-1);
  // What the next input will see, failures the session shows before their events included (workers/sessions.ts).
  const failStreak = inputFailStreak(host, tx, row);
  const failing = row.status === 'active' && failStreak >= ctx.limits.workerFailureCap;
  let state = last ? sessionWorkerState(host, tx, last, failing) : null;
  const speech = lastPrivateSpeech(tx, row);
  const talking = row.takenOverAt && speech && speech > row.takenOverAt ? speech : row.takenOverAt;
  if (row.status === 'active' && state?.state === 'idle') {
    const waiting = waitingSince(tx, row.coordinatorId, row.name);
    if (talking)
      state = {
        state: 'waiting_user',
        waitingFor: 'conversation',
        reason: null,
        since: talking > state.since ? talking : state.since,
      };
    else if (waiting)
      state = {
        state: 'waiting_user',
        waitingFor: 'question',
        reason: null,
        since: waiting > state.since ? waiting : state.since,
      };
  }
  // Whether a reply of the Worker is still on its way to the Thread (10b): the idle and quiet clocks read this, not the session.
  // stalled (10b): the stall clock's own reading at the same now (workers/stall.ts); null when not stalled or not seen.
  const reading = workerStall(ctx, tx, row, state, now);
  const stalled = stalledOf(reading);
  const longTurnSince = reading?.duration.kind === 'stalled' && !reading.backgroundOnly ? reading.duration.since : null;
  // Whether an interrupt now would find a turn (G4): the sessions package's own test, the same as interrupt()'s.
  const interruptible =
    row.status === 'active' && last !== undefined && last.endedAt === null
      ? interruptibleSession(host, tx, last.sessionId)
      : false;
  return {
    ...row,
    contextSwitch: row.fullContext
      ? { tokens: ctx.limits.advisorContextLimit, cacheTokens: ctx.limits.advisorCacheContextLimit }
      : null,
    failStreak,
    failing,
    state,
    stalled,
    waitingSince: reading?.waitingSince ?? null,
    background: backgroundInput(reading?.background.backgroundTaskDetails, now),
    longTurnSince,
    takeover: row.takenOverAt ? { since: row.takenOverAt, talked: speech !== null } : null,
    interruptible,
    replyInFlight: replyInFlight(host, tx, row),
    sessions: history,
  };
}
export function readWorkers(ctx: ReadCtx, tx: Tx, id: string, archived = false, now?: string) {
  const at = now ?? ctx.host.now().toISOString();
  return tx
    .select()
    .from(crdWorkers)
    .where(and(eq(crdWorkers.coordinatorId, id), archived ? undefined : eq(crdWorkers.status, 'active')))
    .orderBy(crdWorkers.name)
    .all()
    .map((w) => workerDetails(ctx, tx, w, at));
}
export function ownerOfSession(tx: Tx, sessionId: string) {
  const router = routerSessionById(tx, sessionId);
  const worker = router
    ? null
    : tx.select().from(crdWorkerSessions).where(eq(crdWorkerSessions.sessionId, sessionId)).get();
  const registration = router ?? worker;
  const coordinator = registration && coordinatorRow(tx, registration.coordinatorId);
  return coordinator && registration
    ? { coordinatorId: coordinator.id, title: coordinator.title, who: worker?.name ?? 'router', n: registration.n }
    : null;
}

// ---- Artifacts, attachments and reply files (kb/plans/coordinator/artifacts.md「读模型」, 9b) ----

/** Every Artifact, oldest first, with the session's number and the seq of the turn's worker.turn_end (null: not ended). */
export function readArtifacts(db: Tx, id: string) {
  const sessions = new Map(
    db
      .select({ sessionId: crdWorkerSessions.sessionId, n: crdWorkerSessions.n })
      .from(crdWorkerSessions)
      .where(eq(crdWorkerSessions.coordinatorId, id))
      .all()
      .map((row) => [row.sessionId, row.n]),
  );
  const turnEnds = new Map(
    db
      .select({ sessionId: crdEntries.sessionId, turn: crdEntries.turn, seq: crdEntries.seq })
      .from(crdEntries)
      .where(and(eq(crdEntries.coordinatorId, id), eq(crdEntries.kind, 'worker.turn_end')))
      .all()
      .map((row) => [row.sessionId + '/' + row.turn, row.seq]),
  );
  return allArtifacts(db, id).map((a) => ({
    ...a,
    version: a.version ?? 1,
    sessionNumber: sessions.get(a.sessionId) ?? null,
    turnEndEntry: turnEnds.get(a.sessionId + '/' + a.turn) ?? null,
  }));
}

/** For these entries: the attachments of user.message, the reply files of worker.turn_end. */
export function entryFiles(db: Tx, id: string, seqs: number[]) {
  const attachments = new Map<number, AttachmentRow[]>();
  for (const row of attachmentRows(db, id, seqs))
    attachments.set(row.entry, [...(attachments.get(row.entry) ?? []), row]);
  const replyFiles = new Map<number, ReplyFileRow[]>();
  if (seqs.length)
    for (const row of db
      .select()
      .from(crdReplyFiles)
      .where(and(eq(crdReplyFiles.coordinatorId, id), inArray(crdReplyFiles.entry, seqs)))
      .orderBy(asc(crdReplyFiles.n))
      .all())
      replyFiles.set(row.entry, [...(replyFiles.get(row.entry) ?? []), row]);
  return { attachments, replyFiles };
}

export function readReplyFile(db: Tx, id: string, n: number): ReplyFileRow | null {
  return (
    db
      .select()
      .from(crdReplyFiles)
      .where(and(eq(crdReplyFiles.coordinatorId, id), eq(crdReplyFiles.n, n)))
      .get() ?? null
  );
}

/** The Artifact ids a turn_end lists (its content's artifacts). */
function turnArtifacts(db: Tx, id: string, seq: number): string[] {
  const entry = readEntry(db, id, seq);
  if (entry?.kind !== 'worker.turn_end' || !Array.isArray(entry.content.artifacts)) return [];
  return (entry.content.artifacts as { id: string }[]).map((a) => displayArtifact(a.id));
}

/** Read only the turns the questions can refer to, once per overview, even for four questions per group. */
export function questionReferences(db: Tx, id: string) {
  const references = new Map<number, { sources: string[]; materials: string[] }>();
  const questions = db.select().from(crdQuestions).where(eq(crdQuestions.coordinatorId, id)).all();
  if (!questions.length) return references;

  const here = eq(crdEntries.coordinatorId, id);
  const asked = db
    .select({ seq: crdEntries.seq, batch: crdEntries.byBatch })
    .from(crdEntries)
    .where(
      and(
        here,
        inArray(
          crdEntries.seq,
          questions.map((q) => q.askedEntry),
        ),
      ),
    )
    .all();
  const batchOf = new Map(asked.map(({ seq, batch }) => [seq, batch]));
  const batches = asked.flatMap(({ batch }) => (batch === null ? [] : [batch]));
  const linked = questions.flatMap((q) => q.links.flatMap((link) => entrySeq(link) ?? []));
  const turns = db
    .select({
      seq: crdEntries.seq,
      kind: crdEntries.kind,
      content: crdEntries.content,
      inBatch: crdEntries.inBatch,
      byBatch: crdEntries.byBatch,
    })
    .from(crdEntries)
    .where(
      and(
        here,
        or(
          and(
            eq(crdEntries.kind, 'worker.turn_end'),
            or(inArray(crdEntries.seq, linked), inArray(crdEntries.inBatch, batches)),
          ),
          and(eq(crdEntries.kind, 'router.turn_end'), inArray(crdEntries.byBatch, batches)),
        ),
      ),
    )
    .orderBy(asc(crdEntries.seq))
    .all();

  const materialsAt = questionMaterials(allArtifacts(db, id));
  const workers = new Map<number, typeof turns>();
  const routers = new Map<number, typeof turns>();
  const bySeq = new Map<number, (typeof turns)[number]>();
  for (const turn of turns) {
    const worker = turn.kind === 'worker.turn_end';
    if (worker) bySeq.set(turn.seq, turn);
    const batch = worker ? turn.inBatch : turn.byBatch;
    if (batch === null) continue;
    const index = worker ? workers : routers;
    const list = index.get(batch) ?? [];
    list.push(turn);
    index.set(batch, list);
  }

  for (const q of questions) {
    const batch = batchOf.get(q.askedEntry);
    const seq = q.links.map(entrySeq).find((n) => n !== undefined);
    const replies = seq !== undefined ? [bySeq.get(seq)] : batch == null ? [] : (workers.get(batch) ?? []);
    const sources: string[] = [];
    const materials = new Set<string>();
    for (const turn of [...replies, ...(batch == null ? [] : (routers.get(batch) ?? []))]) {
      if (!turn) continue;
      const { reply, artifacts } = turn.content;
      const hasText = typeof reply === 'string' && reply.trim() !== '';
      // Keep submissions on explicitly linked turns even when the reply itself was empty.
      if (!hasText && turn.seq !== seq) continue;
      if (Array.isArray(artifacts)) for (const artifact of artifacts) materials.add(displayArtifact(artifact.id));
      if (!hasText) continue;
      sources.push(entryId(turn.seq));
    }
    const text = [q.question, q.impact, ...q.options.flatMap((o) => [o.name, o.description ?? ''])].join('\n');
    references.set(q.n, { sources, materials: materialsAt(materials, text, q.askedEntry) });
  }
  return references;
}

/** Each done Task's evidence (D276): the Artifacts of the turn whose reply approved it; none for other approvals. */
export function taskEvidence(db: Tx, id: string): Map<number, string[]> {
  const evidence = new Map<number, string[]>();
  for (const t of allTasks(db, id))
    evidence.set(t.n, t.approvalEntry === null ? [] : turnArtifacts(db, id, t.approvalEntry));
  return evidence;
}
