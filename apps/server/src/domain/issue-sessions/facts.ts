import { runStatuses, runStatus } from './runs.ts';
import { and, desc, eq, inArray, isNull, max, sql } from 'drizzle-orm';
import { asReplicaItems, asReplicaSessions, asReplicaSync, inputsUnhandled, REPLICA_TABLES } from '@vibench/sessions';
import type { Tx } from '../../db/client.ts';
import { sessions } from '../../db/schema.ts';
import type { SessionRow } from '../views.ts';

// What a session is doing, and the one place that says where that is kept (kb/plans/2026-12-07-runtime-layering/
// issue-on-sessions.md 问题 3). Everything outside the old session module reads it here, never off the session's
// row: only the business columns of a row are read from it.
//
// Two kinds of session. One with a row in as_replica_sync runs on @vibench/sessions: its facts are worked out
// from the device's row in the replica (as_replica_sessions) and what the server keeps of it (as_replica_sync),
// in the shape of the old columns, so that the readers need not tell the two apart. Any other keeps them on its
// own row of sessions: the old session module's, read only since the switch (B9).

/** The columns of sessions that say what a session is doing, not what the server made it for. */
type StateColumn =
  | 'status'
  | 'turnActive'
  | 'backgroundTasks'
  | 'interruptPending'
  | 'rateLimit'
  | 'usageLimit'
  | 'autoResume'
  | 'autoResumedAt'
  | 'lastSeq'
  | 'turnCount'
  | 'endReason'
  | 'exitCode'
  | 'errorMessage'
  | 'errorDetail'
  | 'startedAt'
  | 'endedAt'
  | 'contextUsage'
  | 'observedModel'
  | 'agentSessionId'
  | 'transcriptPath'
  | 'backgroundWaitSince'
  | 'backgroundStop'
  | 'idleSince'
  | 'release'
  | 'compaction'
  | 'authSource'
  | 'updatedAt';

export type SessionFacts = Pick<SessionRow, StateColumn> & {
  /** Why the session takes no command. null: it does. */
  readOnly: 'legacy' | 'dead' | null;
  /** The Agent tries its request to the model again. */
  retrying: ReplicaSession['retrying'];
};

type ReplicaSession = typeof asReplicaSessions.$inferSelect;
type ReplicaSync = typeof asReplicaSync.$inferSelect;

/** Whether the session runs on @vibench/sessions (the device engine opened it). */
export function onDevice(tx: Tx, sessionId: string): boolean {
  return syncOf(tx, sessionId) !== undefined;
}

/** The facts of the session now. session: its row, which holds them for a session of the old tables. */
export function factsOf(tx: Tx, session: SessionRow): SessionFacts {
  const sync = syncOf(tx, session.id);
  if (sync)
    return replicaFacts(
      oneByOne(tx),
      session,
      sync,
      tx.select().from(asReplicaSessions).where(eq(asReplicaSessions.id, session.id)).get(),
    );
  return ownFacts(session);
}

/**
 * The facts of several sessions (a list's), the same as factsOf gives each: read in a fixed number of queries,
 * whatever the number of sessions (review rl-p6-rev8 B3).
 */
export function factsOfMany(tx: Tx, rows: SessionRow[]): Map<string, SessionFacts> {
  const result = new Map<string, SessionFacts>();
  if (!rows.length) return result;
  const ids = rows.map((row) => row.id);
  const syncs = new Map(
    tx
      .select()
      .from(asReplicaSync)
      .where(inArray(asReplicaSync.sessionId, ids))
      .all()
      .map((row) => [row.sessionId, row]),
  );
  const replicas = new Map(
    syncs.size
      ? tx
          .select()
          .from(asReplicaSessions)
          .where(inArray(asReplicaSessions.id, [...syncs.keys()]))
          .all()
          .map((row) => [row.id, row])
      : [],
  );
  const around = readAhead(tx, rows, [...replicas.keys()]);
  for (const row of rows) {
    const sync = syncs.get(row.id);
    result.set(row.id, sync ? replicaFacts(around, row, sync, replicas.get(row.id)) : ownFacts(row));
  }
  return result;
}

/** What replicaFacts reads besides a session's two rows. */
interface Around {
  /** Inputs no turn has handled yet (the package's inputsUnhandled). */
  unhandled(sessionId: string): boolean;
  isMain(session: SessionRow): boolean;
  issueResumes(session: SessionRow, endedAt: string | null): boolean;
}

/** One query each time, for one session. */
function oneByOne(tx: Tx): Around {
  return {
    unhandled: (sessionId) => inputsUnhandled(tx, REPLICA_TABLES, sessionId),
    isMain: (session) => isMain(tx, session),
    issueResumes: (session, endedAt) => issueResumes(tx, session, endedAt),
  };
}

/**
 * The same, each read once for all the sessions the first time it is asked: the unhandled inputs of the sessions on
 * the device, their issues' coding sessions and the issues' status.
 */
function readAhead(tx: Tx, rows: SessionRow[], onDeviceIds: string[]): Around {
  const issueIds = [...new Set(rows.map((row) => row.issueId))];
  let unhandled: Set<string> | undefined;
  let coding: Map<string, { id: string; createdAt: string }[]> | undefined;
  let statuses: Map<string, string> | undefined;
  const codingOf = (issueId: string) => {
    coding ??= codingSessionsOf(tx, issueIds);
    return coding.get(issueId) ?? [];
  };
  const main = (session: SessionRow) => session.role !== 'coding' || codingOf(session.issueId).at(-1)?.id === session.id;
  return {
    unhandled: (sessionId) => {
      unhandled ??= unhandledOf(tx, onDeviceIds);
      return unhandled.has(sessionId);
    },
    isMain: main,
    issueResumes: (session, endedAt) => {
      statuses ??= runStatuses(tx, issueIds);
      const status = statuses.get(session.issueId);
      if (status === undefined || !RESUMING.includes(status)) return false;
      if (session.role !== 'coding' || endedAt === null) return true;
      return !codingOf(session.issueId).some((other) => other.id !== session.id && other.createdAt >= endedAt);
    },
  };
}

/** The issues' coding sessions, oldest first (createdAt, then rowid: isMain's order). */
function codingSessionsOf(tx: Tx, issueIds: string[]): Map<string, { id: string; createdAt: string }[]> {
  const byIssue = new Map<string, { id: string; createdAt: string }[]>();
  const rows = tx
    .select({ id: sessions.id, issueId: sessions.issueId, createdAt: sessions.createdAt })
    .from(sessions)
    .where(and(inArray(sessions.issueId, issueIds), eq(sessions.role, 'coding')))
    .orderBy(sessions.createdAt, sql`rowid`)
    .all();
  for (const row of rows) {
    const group = byIssue.get(row.issueId) ?? [];
    group.push({ id: row.id, createdAt: row.createdAt });
    byIssue.set(row.issueId, group);
  }
  return byIssue;
}

/** The package's inputsUnhandled (reads.ts) over several sessions of the replica: the ones that have such inputs. */
function unhandledOf(tx: Tx, sessionIds: string[]): Set<string> {
  if (!sessionIds.length) return new Set();
  return new Set(
    tx
      .selectDistinct({ id: asReplicaItems.sessionId })
      .from(asReplicaItems)
      .where(
        and(
          inArray(asReplicaItems.sessionId, sessionIds),
          eq(asReplicaItems.kind, 'user_message'),
          inArray(asReplicaItems.delivery, ['queued', 'sending', 'delivered', 'unknown']),
          isNull(asReplicaItems.turn),
          eq(asReplicaItems.turnUnknown, false),
        ),
      )
      .all()
      .map((row) => row.id),
  );
}

/** The facts of a session of the old tables: its own row. */
function ownFacts(session: SessionRow): SessionFacts {
  return {
    status: session.status,
    turnActive: session.turnActive,
    backgroundTasks: session.backgroundTasks,
    interruptPending: session.interruptPending,
    rateLimit: session.rateLimit,
    usageLimit: session.usageLimit,
    autoResume: session.autoResume,
    autoResumedAt: session.autoResumedAt,
    lastSeq: session.lastSeq,
    turnCount: session.turnCount,
    endReason: session.endReason,
    exitCode: session.exitCode,
    errorMessage: session.errorMessage,
    errorDetail: session.errorDetail,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    contextUsage: session.contextUsage,
    observedModel: session.observedModel,
    agentSessionId: session.agentSessionId,
    transcriptPath: session.transcriptPath,
    backgroundWaitSince: session.backgroundWaitSince,
    backgroundStop: session.backgroundStop,
    idleSince: session.idleSince,
    release: session.release,
    compaction: session.compaction,
    authSource: session.authSource,
    updatedAt: session.updatedAt,
    // Nothing writes the old tables since the switch (B9): a session there is from before it, read only.
    readOnly: 'legacy',
    retrying: null,
  };
}

/** The session's sync row, none for a session of the old tables. */
function syncOf(tx: Tx, sessionId: string): ReplicaSync | undefined {
  return tx.select().from(asReplicaSync).where(eq(asReplicaSync.sessionId, sessionId)).get();
}

/**
 * The facts of a session on @vibench/sessions in the old columns' shape. replica: the device's row, none until the
 * device has pushed the session (it is starting). A dead session (the device lost it, refused its open) is read
 * only (问题 3); one the device ended for good otherwise (path_not_found, a failed recovery) is not: it starts again
 * with the next input (I18, brief 决定 21 C-1).
 */
function replicaFacts(
  around: Around,
  session: SessionRow,
  sync: ReplicaSync,
  replica: ReplicaSession | undefined,
): SessionFacts {
  const readOnly = sync.dead || replica?.dead ? 'dead' : null;
  if (!replica)
    return {
      ...NOTHING_YET,
      authSource: null,
      updatedAt: session.updatedAt,
      readOnly,
    };
  const error = replica.error;
  const status = statusOf(replica);
  const usage = replica.usage;
  return {
    status,
    // The old module's turn begins as an input is given (launch, send): one the Agent has not handled yet is work too,
    // and so is a compaction (it kept turnActive set): nothing is reported or taken over meanwhile.
    turnActive:
      replica.turnActive ||
      !!replica.compacting ||
      ((status === 'starting' || status === 'running') && around.unhandled(session.id)),
    backgroundTasks: replica.backgroundTasks,
    interruptPending: replica.interruptPending,
    rateLimit: replica.rateLimit,
    // Only the main session waits for its usage limit: an older one's hit is its own timeline's (the old module made no plan for it).
    usageLimit:
      usage && around.isMain(session)
        ? {
            phase: usage.phase,
            hitAt: usage.hitAt,
            resetsAt: usage.resetsAt,
            window: usage.window,
            continueAt: usage.continueAt,
            manualReason: usage.manualReason,
            rearms: usage.rearms,
          }
        : null,
    autoResume:
      status === 'interrupted' && around.issueResumes(session, replica.endedAt)
        ? autoResumeOf(replica, around.isMain(session))
        : null,
    autoResumedAt: replica.resumedAt,
    lastSeq: replica.lastSeq,
    turnCount: replica.turnCount,
    endReason: replica.status === 'ended' ? endReasonOf(replica) : null,
    exitCode: error?.exitCode ?? null,
    errorMessage: error?.message ?? null,
    errorDetail: error?.detail ?? null,
    startedAt: replica.startedAt,
    endedAt: replica.endedAt,
    // A side session's is not kept, as the old module did not (it is only the server's summary).
    contextUsage: session.role === 'side' ? null : replica.contextUsage,
    observedModel: replica.observedModel,
    agentSessionId: replica.agentSessionId,
    transcriptPath: replica.transcriptPath,
    backgroundWaitSince: replica.backgroundWaitSince,
    backgroundStop: replica.backgroundStop && {
      at: replica.backgroundStop.at,
      ...(replica.backgroundStop.minutes !== undefined ? { minutes: replica.backgroundStop.minutes } : {}),
      tasks: replica.backgroundStop.tasks,
    },
    idleSince: replica.quietSince,
    // The device keeps its releases: none is the server's to withdraw.
    release: null,
    compaction: replica.compacting && { since: replica.compacting.since, reply: null },
    authSource: replica.authSource,
    // The later of the two (brief 决定 19): the session changes on the device without its business row moving.
    updatedAt: replica.updatedAt > session.updatedAt ? replica.updatedAt : session.updatedAt,
    readOnly,
    retrying: replica.retrying,
  };
}

const NOTHING_YET = {
  status: 'starting',
  turnActive: false,
  backgroundTasks: 0,
  interruptPending: false,
  rateLimit: null,
  usageLimit: null,
  autoResume: null,
  autoResumedAt: null,
  lastSeq: 0,
  turnCount: 0,
  endReason: null,
  exitCode: null,
  errorMessage: null,
  errorDetail: null,
  startedAt: null,
  endedAt: null,
  contextUsage: null,
  observedModel: null,
  agentSessionId: null,
  transcriptPath: null,
  backgroundWaitSince: null,
  backgroundStop: null,
  idleSince: null,
  release: null,
  compaction: null,
  retrying: null,
} as const satisfies Omit<SessionFacts, 'authSource' | 'updatedAt' | 'readOnly'>;

/**
 * The codes of a resume the process refused because the agent cannot be used there as it is: the old preflight's
 * refusals (agent-selection.ts, KI-85). The user fixes it on the device and resumes, so the session stays interrupted
 * and the issue says resume_needed with the code; not a failed start.
 */
export const AGENT_UNUSABLE: ReadonlySet<string> = new Set([
  'agent_not_found',
  'agent_not_authenticated',
  'unsupported_agent_version',
  'model_unavailable',
  'effort_unsupported',
  'capability_unavailable',
]);

/** A refused resume that is not a failed start: its directory gone (决定 26(A)), or the agent not usable there. */
const staysInterrupted = (code: string | undefined): boolean =>
  code === 'path_not_found' || (code !== undefined && AGENT_UNUSABLE.has(code));

/**
 * The old status of an ended session (the old module's STATUS_AFTER_END): stopped by its user or gone by itself
 * when it was not asked to (the Dispatcher said exited) is ended; gone with its Dispatcher, halted or released is
 * interrupted, to be resumed; failed is failed. A start that did not bring it back failed too, whatever ended it
 * before (the old module wrote the failed start as its end).
 */
function statusOf(replica: ReplicaSession): SessionFacts['status'] {
  if (replica.status !== 'ended') return replica.status;
  // A fresh input just taken (send fresh, a retry): it starts again, nothing ended it (spec 第 701 行; 审阅组 5 B4).
  if (replica.endReason === null && replica.recovering !== null) return 'starting';
  // Its directory gone (path_not_found): the Server reads a lost worktree there, interrupted as before (决定 26(A)).
  const failed = replica.recoveryFailed;
  if (failed?.reason === 'start_failed' && !staysInterrupted(failed.error?.code)) return 'failed';
  switch (replica.endReason) {
    case 'failed':
      return 'failed';
    case 'lost':
      return replica.error?.nativeReason === 'exited' ? 'ended' : 'interrupted';
    case 'halted':
    case 'released':
      return 'interrupted';
    default:
      return 'ended';
  }
}

/** The old end reasons, which are the Dispatcher's: a release was a stop; lost says what the Dispatcher said. */
function endReasonOf(replica: ReplicaSession): SessionFacts['endReason'] {
  const native = replica.error?.nativeReason;
  switch (replica.endReason) {
    case 'lost':
      return native === 'exited' || native === 'shutdown' ? native : 'lost';
    case 'released':
      return 'stopped';
    case null:
      return null;
    default:
      return replica.endReason;
  }
}

/**
 * Whether its issue is one whose sessions are brought back or kept paused when their process goes with the
 * Dispatcher: running, or waiting for the user to accept or merge. Any other (error, a finished one…): nothing is
 * resumed or kept paused for it (the old autoResumeMode). Nor for a session another has taken over from.
 */
function issueResumes(tx: Tx, session: SessionRow, endedAt: string | null): boolean {
  const issue = runStatus(tx, session.issueId);
  return issue !== undefined && RESUMING.includes(issue.status) && !takenOver(tx, session, endedAt);
}

const RESUMING: readonly string[] = ['running', 'pending_acceptance', 'pending_merge'];

/** The session is the issue's main one: the latest of its coding sessions, or not one of them. */
function isMain(tx: Tx, session: SessionRow): boolean {
  if (session.role !== 'coding') return true;
  const latest = tx
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.issueId, session.issueId), eq(sessions.role, 'coding')))
    .orderBy(desc(sessions.createdAt), desc(sql`rowid`))
    .limit(1)
    .get();
  return latest?.id === session.id;
}

/**
 * A newer main session took over (executing its plan, a merge…) after this one was left: a session left paused is not
 * resumed any more (the old prepareAppend). One that went on being used after the takeover, and ended later, is not.
 */
function takenOver(tx: Tx, session: SessionRow, endedAt: string | null): boolean {
  if (session.role !== 'coding' || endedAt === null) return false;
  const later = tx
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.issueId, session.issueId),
        eq(sessions.role, 'coding'),
        sql`${sessions.id} != ${session.id}`,
        sql`${sessions.createdAt} >= ${endedAt}`,
      ),
    )
    .limit(1)
    .get();
  return later !== undefined;
}

/**
 * How an interrupted session comes back (the old autoResume): continue, the device brings it back by itself (it
 * was at work); idle, it waits paused for its user. null once a recovery did not happen: its user resumes it.
 */
function autoResumeOf(replica: ReplicaSession, main: boolean): SessionFacts['autoResume'] {
  // Nor once the process's own answer said it is not there (决定 28 D6): the device does not bring it back (rl-p6-rev8 S5).
  if (replica.recoveryFailed || replica.lastEnd?.stayDown) return null;
  if (replica.recovering !== null) return 'continue';
  if (replica.endReason === 'released' || !replica.lastEnd?.wasWorking) return 'idle';
  // An older session of the issue that was at work comes back for no one: it has no policy to (the main session's).
  return main ? 'continue' : null;
}

/**
 * The same facts from a row read with plain SQL, for the one-off scripts, which run against a database
 * their checkout's tables may not match: booleans are 0 and 1 there, JSON columns their text.
 */
export function storedFactsOf(row: Record<string, unknown>) {
  return {
    status: row.status as SessionRow['status'],
    turnActive: !!row.turnActive,
    backgroundTasks: Number(row.backgroundTasks),
    interruptPending: !!row.interruptPending,
    autoResume: row.autoResume as SessionRow['autoResume'],
    usageLimit: row.usageLimit as string | null,
    startedAt: row.startedAt as string | null,
    endedAt: row.endedAt as string | null,
    endReason: row.endReason as SessionRow['endReason'],
  };
}

/** The row with the facts of now on it, for what takes a session whole (toSessionView). */
export function withFacts(tx: Tx, session: SessionRow): SessionRow & SessionFacts {
  return { ...session, ...factsOf(tx, session) };
}

/**
 * In a query grouped over sessions joined with their replica rows (replicaOfSession): when the newest of them last
 * changed, the later of the two rows as a session's view reads it (factsOf).
 */
export const lastSessionUpdate = max(
  sql<string>`max(${sessions.updatedAt}, coalesce(${asReplicaSessions.updatedAt}, ''))`,
);

/** The join lastSessionUpdate reads: a session's replica row, when it runs on a device. */
export const replicaOfSession = eq(asReplicaSessions.id, sessions.id);
