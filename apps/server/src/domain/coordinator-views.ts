import { createHash } from 'node:crypto';
import {
  crdBatches,
  crdCoordinators,
  crdEntries,
  crdFlags,
  crdQuestions,
  crdRouterSessions,
  featureOn,
  lastActivityAt,
  routerNeedsUser,
  type BatchView,
  type CoordinatorRow,
  type Coordinators,
  type EntryRow,
} from '@vibench/coordinator';
import type {
  CoordinatorArtifact,
  CoordinatorBlockResponse,
  CoordinatorDetailVNext,
  CoordinatorOverviewRead,
  CoordinatorPart,
  CoordinatorParts,
  CoordinatorEntryVNext,
  CoordinatorFlag,
  CoordinatorMeta,
  CoordinatorRouterVNext,
  CoordinatorQuestion,
  CoordinatorSummary,
  CoordinatorWorkerObservation,
  CoordinatorWorkerRegistration,
  DeckStartMetadata,
} from '@vibench/http';
import type { SessionsApi, SessionState } from '@vibench/sessions';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { Db, Tx } from '../db/client.ts';
import { coordinatorIssues, issues } from '../db/schema.ts';
import { contentPreview } from './coordinator-preview.ts';

const ATTENTION_LIMIT = 20;
const ATTEMPT_LIMIT = 10;

type Worker = ReturnType<Coordinators['workers']>[number];

export function coordinatorSummary(
  db: Db,
  api: Coordinators,
  row: CoordinatorRow,
  readSeq: number | null,
  workers = api.workers(row.id),
  flags: CoordinatorFlag[] = row.status === 'open' ? api.flags(row.id) : [],
): CoordinatorSummary {
  const { id, hostTag: projectId, deviceId, title, status: state, createdAt, endedAt } = row;
  const last = db
    .select({ at: crdEntries.at })
    .from(crdEntries)
    .where(eq(crdEntries.coordinatorId, id))
    .orderBy(desc(crdEntries.seq))
    .get();
  const started =
    !!last &&
    !!db
      .select({ seq: crdEntries.seq })
      .from(crdEntries)
      .where(and(eq(crdEntries.coordinatorId, id), eq(crdEntries.kind, 'user.message')))
      .limit(1)
      .get();
  const router = routerSummary(row);
  const active = workers.filter((worker) => worker.status === 'active');
  const attention =
    state === 'open'
      ? coordinatorAttention(router.since, routerNeedsUser(db, id), flags, openQuestionGroups(questionRows(db, [id])))
      : [];
  return {
    id,
    projectId,
    deviceId,
    title,
    state,
    createdAt,
    endedAt,
    lastActivityAt: last?.at ?? null,
    readSeq,
    settledReply: row.settledReply,
    started,
    router,
    activeWorkerCount: active.length,
    workingWorkerCount: active.filter((worker) => worker.state?.state === 'working').length,
    attention: attention.slice(0, ATTENTION_LIMIT).map((event) => {
      if (event.kind !== 'question') return event;
      const { firstN, lastN, ...group } = event;
      return group;
    }),
    attentionCount: attention.length,
  };
}

type QuestionAttention = Extract<CoordinatorSummary['attention'][number], { kind: 'question' }>;

function questionRows(db: Tx, ids: string[]) {
  // Limit history before reading text, keeping the whole group even when its first question is closed.
  const pending = db
    .select({
      coordinatorId: crdQuestions.coordinatorId,
      askedEntry: crdQuestions.askedEntry,
    })
    .from(crdQuestions)
    .where(and(inArray(crdQuestions.coordinatorId, ids), eq(crdQuestions.status, 'open')))
    .groupBy(crdQuestions.coordinatorId, crdQuestions.askedEntry)
    .as('pending');
  return db
    .select({
      coordinatorId: crdQuestions.coordinatorId,
      n: crdQuestions.n,
      question: crdQuestions.question,
      impact: crdQuestions.impact,
      forWorker: crdQuestions.forWorker,
      askedEntry: crdQuestions.askedEntry,
      since: crdQuestions.createdAt,
      status: crdQuestions.status,
    })
    .from(crdQuestions)
    .innerJoin(
      pending,
      and(eq(pending.coordinatorId, crdQuestions.coordinatorId), eq(pending.askedEntry, crdQuestions.askedEntry)),
    )
    .orderBy(crdQuestions.n)
    .all();
}

type QuestionGroup = QuestionAttention & { firstN: number; lastN: number };

function openQuestionGroups(rows: ReturnType<typeof questionRows>): QuestionGroup[] {
  const groups = Map.groupBy(rows, (row) => row.askedEntry);
  return [...groups.values()]
    .flatMap((group): QuestionGroup[] => {
      const firstOpen = group.find(({ status }) => status === 'open');
      if (!firstOpen) return [];
      const { question, impact, forWorker, askedEntry, since } = group[0]!;
      return [
        {
          kind: 'question',
          n: firstOpen.n,
          firstN: group[0]!.n,
          lastN: group.at(-1)!.n,
          askedEntry,
          count: group.length,
          question,
          impact,
          forWorker,
          since,
        },
      ];
    })
    .sort((a, b) => a.since.localeCompare(b.since) || a.n - b.n);
}

type FlagFields = Pick<
  CoordinatorFlag,
  'status' | 'blocking' | 'n' | 'title' | 'impact' | 'blockingSince' | 'statusSince'
>;
type OtherAttention = Exclude<CoordinatorSummary['attention'][number], QuestionAttention>;

/** Same grouping and filtering as Home, with the complete question range and no preview limit. */
export function attentionByCoordinator(tx: Tx, sources: { id: string; since: string; needsUser: boolean }[]) {
  const ids = sources.map((row) => row.id);
  const questions = Map.groupBy(questionRows(tx, ids), (row) => row.coordinatorId);
  const flags = tx
    .select({
      coordinatorId: crdFlags.coordinatorId,
      status: crdFlags.status,
      blocking: crdFlags.blocking,
      n: crdFlags.n,
      title: crdFlags.title,
      impact: crdFlags.impact,
      blockingSince: crdFlags.blockingSince,
      statusSince: crdFlags.statusSince,
    })
    .from(crdFlags)
    .where(and(inArray(crdFlags.coordinatorId, ids), eq(crdFlags.status, 'open'), eq(crdFlags.blocking, true)))
    .all();
  const byId = Map.groupBy(flags, (flag) => flag.coordinatorId);
  return new Map(
    sources.map(({ id, since, needsUser }) => [
      id,
      coordinatorAttention(since, needsUser, byId.get(id) ?? [], openQuestionGroups(questions.get(id) ?? [])),
    ]),
  );
}

function coordinatorAttention(
  routerSince: string,
  needsUser: boolean,
  flags: FlagFields[],
  questions: QuestionGroup[],
) {
  const attention: (QuestionGroup | OtherAttention)[] = flags
    .filter((flag) => flag.status === 'open' && flag.blocking)
    .map(({ n, title, impact, blockingSince, statusSince }) => ({
      kind: 'flag' as const,
      n,
      title,
      impact,
      since: blockingSince ?? statusSince,
    }))
    .sort((a, b) => a.since.localeCompare(b.since) || a.n - b.n);
  attention.unshift(...questions);
  if (needsUser) attention.unshift({ kind: 'router', since: routerSince });
  return attention;
}

export function coordinatorMeta(row: CoordinatorRow): CoordinatorMeta {
  const {
    hostTag: projectId,
    deviceId,
    cwd,
    status: state,
    createdAt,
    endedAt,
    title,
    titleSetBy,
    routerMode,
    defaults,
  } = row;
  const features = Object.fromEntries(
    Object.entries(row.features).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'),
  );
  return {
    projectId,
    deviceId,
    cwd,
    state,
    createdAt,
    endedAt,
    title,
    titleSetBy,
    routerMode,
    defaults,
    features: {
      ...features,
      notify_router: featureOn(row, 'notify_router'),
      worker_messages: featureOn(row, 'worker_messages'),
    },
    preference: row.preference,
  };
}

export function questionView(
  { coordinatorId: _id, ...question }: typeof crdQuestions.$inferSelect,
  references: ReturnType<Coordinators['questionReferences']>,
): CoordinatorQuestion {
  return { ...question, ...(references.get(question.n) ?? { sources: [], materials: [] }) };
}

/** Every Artifact of a Coordinator, oldest first. */
export function artifactViews(api: Coordinators, id: string): CoordinatorArtifact[] {
  return api.artifacts(id).map((a) => ({
    n: a.n,
    version: a.version,
    clearedAt: a.clearedAt,
    title: a.title,
    worker: a.worker,
    sessionNumber: a.sessionNumber,
    turn: a.turn,
    turnEndEntry: a.turnEndEntry,
    entry: a.entry,
    path: a.path,
    name: a.name,
    mime: a.mime,
    size: a.size,
    fileId: a.fileId,
    createdAt: a.createdAt,
  }));
}

function excerpt(text: string) {
  return Array.from(text.slice(0, 400)).slice(0, 200).join('');
}

export function overviewRead(
  { rev, lastSeq, stableSeq, readSeq, workerStates, status, recap, overviewCard, ...rest }: CoordinatorDetailVNext,
  have: Record<string, string> = {},
): CoordinatorOverviewRead {
  const archived = new Set(rest.workers.filter((w) => w.status === 'archived').map((w) => w.name));
  const parts: CoordinatorParts = {
    ...rest,
    status: { ...status, recap, overviewCard },
    workerStates: workerStates.filter((w) => !archived.has(w.name)),
    archivedWorkerStates: workerStates.filter((w) => archived.has(w.name)),
  };
  const digests = {} as CoordinatorOverviewRead['digests'];
  const changed: Partial<CoordinatorParts> = {};
  for (const key of Object.keys(parts) as CoordinatorPart[]) {
    const digest = createHash('sha256').update(JSON.stringify(parts[key])).digest('hex').slice(0, 32);
    digests[key] = digest;
    if (digest !== have[key]) Object.assign(changed, { [key]: parts[key] });
  }
  return { rev, lastSeq, stableSeq, readSeq, digests, parts: changed };
}

export function coordinatorDetail(
  db: Db,
  api: Coordinators,
  sessions: SessionsApi,
  row: CoordinatorRow,
  rev: number,
  readSeq: number | null,
): CoordinatorDetailVNext {
  const { id, goal, summary, next, statusUpdatedAt: updatedAt } = row;
  const { lastSeq, stableSeq, pendingCount } = api.threadState(id);
  const flags = api.flags(id).map(({ coordinatorId: _id, ...flag }) => flag);
  const workers = api.workers(id, true);
  const references = api.questionReferences(id);
  const evidence = api.taskEvidence(id);
  const views = workers.map((worker) => {
    const registration = workerView(worker);
    const observation = workerObservation(api, sessions, id, worker, registration.currentSession?.id);
    return { registration, observation };
  });
  return {
    rev,
    overviewCard: api.overviewCard(id),
    recap: api.recap(id),
    summary: coordinatorSummary(db, api, row, readSeq, workers, flags),
    meta: coordinatorMeta(row),
    status: { goal, summary, next, updatedAt },
    tasks: api.tasksWithNotes(id).map(({ coordinatorId: _id, content, notes, ...task }) => ({
      ...task,
      summary: excerpt(content),
      latestNote: notes.at(-1) ?? null,
      evidence: evidence.get(task.n) ?? [],
    })),
    decisions: api.decisions(id).map(({ coordinatorId: _id, ...decision }) => decision),
    flags,
    workers: views.map(({ registration }) => registration),
    workerStates: views.map(({ observation }) => observation),
    router: coordinatorRouter(db, api, sessions, row, pendingCount),
    questions: api.questions(id).map((question) => questionView(question, references)),
    artifacts: artifactViews(api, id),
    reminders: api.reminders(id),
    lastSeq,
    stableSeq,
    readSeq,
  };
}

export function routerSummary(
  row: Pick<CoordinatorRow, 'routerState' | 'routerReason' | 'routerStateSince'>,
): CoordinatorSummary['router'] {
  return { state: row.routerState, reason: row.routerReason, since: row.routerStateSince };
}

export function coordinatorRouter(
  db: Db,
  api: Coordinators,
  sessions: SessionsApi,
  row: CoordinatorRow,
  pendingCount: number,
): CoordinatorRouterVNext {
  const registrations = db
    .select({
      n: crdRouterSessions.n,
      id: crdRouterSessions.sessionId,
      mode: crdRouterSessions.mode,
      overrideTokens: crdRouterSessions.contextLimitOverride,
      startedAt: crdRouterSessions.startedAt,
      endedAt: crdRouterSessions.endedAt,
    })
    .from(crdRouterSessions)
    .where(eq(crdRouterSessions.coordinatorId, row.id))
    .orderBy(asc(crdRouterSessions.n))
    .all();
  const open = registrations.findLast(({ endedAt }) => endedAt === null);
  // The session's snapshot of Agent, Model and Effort, through the sessions' reads (the replica since phase 5).
  const observed = open ? sessions.get(open.id) : undefined;
  const current =
    open && observed
      ? {
          n: open.n,
          id: open.id,
          mode: open.mode,
          choice: { agent: observed.agent, model: observed.model, effort: observed.effort },
          // The registration's: the session's own startedAt is its process's, which an idle release renews.
          startedAt: open.startedAt,
          lastActivityAt: lastActivityAt(observed),
          observedEffort: observed.observedEffort,
          contextUsage: contextUsageView(observed),
          contextSwitch: {
            ...api.routerContextLimit(row, open.overrideTokens),
            measured: observed.contextUsage?.usedTokens != null && !observed.contextUsage.estimated,
          },
        }
      : null;
  const block = db
    .select({ n: crdBatches.n, autoRetries: crdBatches.autoRetries })
    .from(crdBatches)
    .where(and(eq(crdBatches.coordinatorId, row.id), eq(crdBatches.state, 'processing')))
    .orderBy(desc(crdBatches.n))
    .get();
  return {
    ...routerSummary(row),
    needsUser: routerNeedsUser(db, row.id),
    autoRetries: block?.autoRetries ?? 0,
    switchRequested: row.routerSwitch,
    session: current,
    sessions: registrations.map(({ n, id }) => ({ n, id })),
    authSource: observed?.authSource ?? null,
    authMismatch: observed?.authMismatch ?? false,
    currentBlock: block?.n ?? null,
    pending: { count: pendingCount },
  };
}

/** One lookup per page, including when the first message has moved to a history page. */
export function deckStartMetadata(tx: Tx, id: string): DeckStartMetadata | undefined {
  const links = tx
    .select({
      firstSeq: coordinatorIssues.firstSeq,
      prefixEnd: coordinatorIssues.prefixEnd,
      userTextStart: coordinatorIssues.userTextStart,
      id: issues.id,
      number: issues.number,
      title: issues.title,
    })
    .from(coordinatorIssues)
    .innerJoin(crdCoordinators, eq(crdCoordinators.id, coordinatorIssues.coordinatorId))
    .innerJoin(issues, and(eq(issues.id, coordinatorIssues.issueId), eq(issues.projectId, crdCoordinators.hostTag)))
    .where(eq(coordinatorIssues.coordinatorId, id))
    .orderBy(coordinatorIssues.position)
    .all();
  if (!links.length) return;
  const { firstSeq, prefixEnd, userTextStart } = links[0]!;
  return { firstSeq, prefixEnd, userTextStart, issues: links.map(({ id, number, title }) => ({ id, number, title })) };
}

export function entryView(
  api: Coordinators,
  row: EntryRow,
  content = row.content,
  start?: DeckStartMetadata,
): CoordinatorEntryVNext {
  const { seq, at, from, to, expects, links, inBatch, byBatch, byAttempt, sessionId, turn, rejected, kind } = row;
  const owner = sessionId ? api.ownerOfSession(sessionId) : null;
  const input = row.inputSession ? api.ownerOfSession(row.inputSession) : null;
  // The Coordinator package writes content in the shape selected by kind.
  return {
    seq,
    at,
    from,
    to,
    expects,
    links,
    turn,
    rejected,
    kind,
    content,
    session: owner?.coordinatorId === row.coordinatorId ? { who: owner.who, n: owner.n, id: sessionId } : null,
    inputSession:
      input?.coordinatorId === row.coordinatorId && row.inputSession ? { n: input.n, id: row.inputSession } : null,
    placement: { inBatch, byBatch, byAttempt, held: row.held, heldDetail: row.heldDetail },
    ...entryFiles(api, row),
    ...(kind === 'user.message' && start?.firstSeq === seq && { deckStart: start }),
  } as CoordinatorEntryVNext;
}

/**
 * Read with the entry, not kept in its content (I3): a user.message's attachments, a worker.turn_end's
 * reply files and whether they have been looked up.
 */
function entryFiles(
  api: Coordinators,
  row: EntryRow,
): Pick<CoordinatorEntryVNext, 'attachments' | 'replyFiles' | 'replyFilesChecked'> {
  const withAttachments = row.kind === 'user.message' && Array.isArray(row.content.attachments);
  if (!withAttachments && row.kind !== 'worker.turn_end') return {};
  const files = api.entryFiles(row.coordinatorId, [row.seq]);
  if (withAttachments)
    return {
      attachments: (files.attachments.get(row.seq) ?? []).map((a) => ({
        fileId: a.fileId,
        name: a.name,
        mime: a.mime,
        size: a.size,
        width: a.width,
        height: a.height,
        delivered: a.deliveredAt !== null,
      })),
    };
  return {
    replyFiles: (files.replyFiles.get(row.seq) ?? []).map((f) => ({
      n: f.n,
      path: f.path,
      name: f.path.slice(f.path.lastIndexOf('/') + 1),
      artifact: f.artifact,
      artifactVersion: f.artifactVersion,
    })),
    replyFilesChecked: row.filesCheckedAt !== null,
  };
}

export function entryPreview(api: Coordinators, row: EntryRow, start?: DeckStartMetadata) {
  const content = contentPreview(row.content);
  const entry = entryView(api, row, content, start);
  return content ? { ...entry, truncated: true as const } : entry;
}

export function workerView(row: Worker): CoordinatorWorkerRegistration {
  const { name, role, cwd, agent, model, effort, canWriteTasks, status, switchRequested } = row;
  const sessions = row.sessions.map(({ n, sessionId: id, startedAt, endedAt, endedReason }) => ({
    n,
    id,
    startedAt,
    endedAt,
    endedReason,
  }));
  const current = sessions.findLast((session) => session.endedAt === null);
  return {
    name,
    role,
    cwd,
    agent,
    provider: agent === 'claude' ? row.provider : null,
    model,
    effort,
    canWriteTasks,
    readOnly: row.readOnly,
    independentCheck: row.independentCheck,
    fullContext: row.fullContext,
    pinnedAt: row.pinnedAt,
    color: row.color,
    contextSwitch: row.contextSwitch,
    status,
    switchRequested,
    sessions,
    currentSession: current ? { n: current.n, id: current.id } : null,
  };
}

function workerObservation(
  api: Coordinators,
  sessions: SessionsApi,
  id: string,
  worker: Worker,
  sessionId: string | undefined,
): CoordinatorWorkerObservation {
  const { name, state, takeover, takeoverAsked, interruptible, failStreak, failing, stalled } = worker;
  const message = api.workerMessage(id, name);
  const observed = sessionId ? sessions.get(sessionId) : undefined;
  return {
    name,
    state,
    takeover,
    takeoverAsked,
    interruptible,
    failStreak,
    failing,
    nextInputSwitch: api.nextInputSwitch(id, name),
    stalled,
    longTurnSince: worker.longTurnSince,
    authSource: observed?.authSource ?? null,
    authMismatch: observed?.authMismatch ?? false,
    activity:
      observed?.activity != null && observed.activitySince !== null
        ? { text: observed.activity, since: observed.activitySince }
        : null,
    lastMessage: message && {
      ...message,
      text: excerpt(message.text.split(/\r?\n/).find((line) => line.trim()) ?? ''),
    },
    lastTurnEndedAt: observed?.turnEndedAt ?? null,
    observedEffort: observed?.observedEffort ?? null,
    lastActivityAt: observed ? lastActivityAt(observed) : null,
    backgroundTasks: observed?.backgroundTasks ?? null,
    contextUsage: contextUsageView(observed),
  };
}

function contextUsageView(observed: SessionState | undefined): CoordinatorWorkerObservation['contextUsage'] {
  const usage = observed?.contextUsage;
  if (!usage) return null;
  const { usedTokens, windowTokens, percent, at } = usage;
  return { usedTokens, windowTokens, percent, at };
}

export function blockView(api: Coordinators, id: string, view: BatchView): Omit<CoordinatorBlockResponse, 'rev'> {
  const { n, createdAt, state } = view.batch;
  const attempts = view.attempts.map(
    ({ n, routerSession, via, startedAt, endedAt, outcome, sawTurnEnd, reason, error }) => ({
      n,
      routerSession,
      via,
      startedAt,
      endedAt,
      outcome,
      sawTurnEnd,
      reason,
      error,
    }),
  );
  return {
    block: {
      n,
      createdAt,
      state,
      ...api.blockPlacement(id, n),
      attempts: attempts.slice(-ATTEMPT_LIMIT),
      attemptCount: attempts.length,
    },
    attempts,
  };
}

export function entryBlocks(api: Coordinators, id: string, entries: readonly EntryRow[]) {
  const numbers = new Set<number>();
  for (const { inBatch, byBatch } of entries) {
    if (inBatch !== null) numbers.add(inBatch);
    if (byBatch !== null) numbers.add(byBatch);
  }
  return api.blocks(id, [...numbers]).map((view) => blockView(api, id, view).block);
}
