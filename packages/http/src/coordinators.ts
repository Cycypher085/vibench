import type { AgentId, Open } from './common.ts';
import type { ClaudeProvider } from './claude-api.ts';
import type { ItemPage, TurnOutcome } from './sessions.ts';
import type { DeckStartMetadata } from './deck.ts';

type ManualReason = 'reset_unknown' | 'beyond_horizon' | 'rearm_cap';
type DeviceWait = 'device_offline' | 'claude_halted';
type UsageWait = {
  resetsAt: string | null;
  continueAt: string | null;
  manual: boolean;
  manualReason: ManualReason | null;
};
type SessionError = {
  code?: string;
  nativeReason?: string;
  exitCode?: number | null;
  message?: string;
  detail?: string;
};

export interface CoordinatorRouterReason {
  code: Open<
    | 'usage_limit'
    | DeviceWait
    | 'turn_error'
    | 'turn_timeout'
    | 'interrupted'
    | 'session_lost'
    | 'session_halted'
    | 'session_failed'
    | 'session_stopped'
    | 'recovery_failed'
    | 'start_failed'
    | 'input_failed'
    | 'uncertain'
    | 'end'
  >;
  entry: number;
  until?: string | null;
  resetsAt?: string | null;
  manual?: boolean;
  manualReason?: ManualReason | null;
  rearms?: number;
  error?: string;
  errorCode?: string;
  waitSeq?: number;
  /** The Router used all of its automatic retries. */
  final?: boolean;
}

export interface CoordinatorRouter {
  state: Open<'idle' | 'processing' | 'waiting' | 'stopped'>;
  reason: CoordinatorRouterReason | null;
  since: string;
  session: { n: number; id: string } | null;
}

export interface CoordinatorStatus {
  title: string | null;
  titleSetBy: Open<'router' | 'user'> | null;
  goal: string | null;
  summary: string | null;
  next: string | null;
  updatedAt: string | null;
}

export interface CoordinatorTask {
  n: number;
  title: string;
  content: string;
  parent: number | null;
  dependsOn: number[];
  status: Open<'todo' | 'doing' | 'submitted' | 'done' | 'dropped'>;
  statusSince: string;
  note: string | null;
  createdBy: string;
  createdEntry: number;
  approvalEntry: number | null;
  droppedReason: string | null;
  createdAt: string;
  updatedAt: string;
  ready: boolean;
  workers: string[];
}

export interface CoordinatorDecision {
  n: number;
  chose: string;
  why: string;
  by: string;
  /** API 105: E:n names a Thread entry, #N names an Issue. */
  links: string[];
  createdEntry: number;
  createdAt: string;
}

export interface CoordinatorFlag {
  n: number;
  title: string;
  impact: string;
  blocking: boolean;
  blockingSince: string | null;
  state: string | null;
  status: Open<'open' | 'closed'>;
  statusSince: string;
  /** API 105: E:n names a Thread entry, #N names an Issue. */
  links: string[];
  createdEntry: number;
  createdAt: string;
  updatedAt: string;
}

export interface CoordinatorQuestionAnswerInput {
  option?: string;
  text?: string;
}

type NumberedQuestionAnswer = CoordinatorQuestionAnswerInput & { n: number };

export interface CoordinatorPresenceInput {
  /** Milliseconds since the last input on this work page, from 0 through 600000. */
  idleMs: number;
}

export interface CoordinatorReadInput {
  seq: number;
}

export interface CoordinatorReadResponse {
  readSeq: number;
}

export interface CoordinatorQuestionGroupAnswerInput {
  note?: string;
  answers: NumberedQuestionAnswer[];
}

type SubmittedQuestionAnswer = (NumberedQuestionAnswer & { skipped?: false }) | { n: number; skipped: true };

export interface CoordinatorQuestion {
  n: number;
  /** Nonempty replies (E:n), Worker(s) first and then the Router's explanation if available. */
  sources: string[];
  /** Latest version per source path at question time, overridden or extended by versions named in the question, impact or options. */
  materials: string[];
  question: string;
  impact: string;
  options: { name: string; description?: string }[];
  recommend: string;
  forWorker: string | null;
  /** Worker name and its latest reply confirmed delivered at the time of asking.
   * API 105: E:n names a Thread entry, #N names an Issue. */
  links: string[];
  askedEntry: number;
  status: 'open' | 'answered' | 'cancelled' | 'skipped';
  statusSince: string;
  answer: CoordinatorQuestionAnswerInput | null;
  answeredBy: string | null;
  cancelledBy: 'router' | 'system' | null;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CoordinatorQuestionGroupAnswerResponse {
  rev: number;
  questions: CoordinatorQuestion[];
  entry: CoordinatorEntryVNext;
}

export type CoordinatorWorkerState = { since: string } & (
  | { state: 'waiting_user'; waitingFor: 'question' | 'conversation'; reason: null }
  | { state: 'working' | 'idle'; reason: null }
  | {
      state: 'error';
      reason: {
        kind: 'start_failed' | 'recovery_failed' | 'process_failed';
        error: SessionError | null;
        returnsOnMessage: boolean;
      };
    }
  | { state: 'waiting_system'; reason: { kind: DeviceWait } | ({ kind: 'usage_limit' } & UsageWait) }
);

export interface CoordinatorWorker {
  name: string;
  role: string | null;
  cwd: string;
  agent: AgentId;
  provider: Open<ClaudeProvider> | null;
  model: string | null;
  effort: string | null;
  canWriteTasks: boolean;
  readOnly: boolean;
  independentCheck: boolean;
  fullContext: boolean;
  status: Open<'active' | 'archived'>;
  state: CoordinatorWorkerState | null;
  currentSessionId: string | null;
  sessions: {
    n: number;
    id: string;
    startedAt: string;
    endedAt: string | null;
    endedReason: CoordinatorSessionSwitchReason | null;
  }[];
}

interface ContextUsage {
  usedTokens: number | null;
  windowTokens: number | null;
  percent: number | null;
}

/** API 105: returned, inferred, failed, handed, inHistory and settlingRefused use E:n for entries.
 * Historical args are the unmodified call, including pre-105 references. */
type ToolCall = { tool: string; args: unknown } & ({ result: string } | { returned: string[] } | { rejection: string });

type BuiltinRouterCall = {
  tool: string;
  builtin: true;
  args: Record<string, string>;
  /** When the tool was called, from the corresponding session item. */
  at: string;
  item: number;
};

export type CoordinatorSessionSwitchReason = 'dead' | 'requested' | 'tokens' | 'cache_expired';

/** API 96: the message_worker calls ('E:seq') refused while this Worker record was on its way (worker_settling), named once. */
type SettlingRefused = { settlingRefused?: string[] };

/** API 132. Description omitted from private conversations and after a private attachment. */
export interface WorkerBackgroundTask {
  description: string | null;
  startedAt: string;
  timedOut: boolean;
}

type WorkerTurnEnd = SettlingRefused & {
  /** The user spoke in the Worker's session during a turn that is also visible to the Router. */
  userTalked?: true;
  workerSession: string;
  reply: string;
  outcome: Open<TurnOutcome | 'usage_limit'>;
  error: string | null;
  limit?: UsageWait & { rearms: number };
  git: { branch: string | null; head: string | null; dirty: number; headChanged: boolean | null } | null;
  contextUsage:
    | (ContextUsage & {
        estimated: boolean;
        cacheTtlMinutes: number;
        at: string;
        promptCacheExpiresAt: string | null;
      })
    | null;
  backgroundTasks: number;
  backgroundTaskDetails?: WorkerBackgroundTask[];
  tasks: { action: 'create_task' | 'drop_task'; ids: string[] }[];
  /** The last submission per path this turn, in submission order; absent when none (and on replies before API 92). */
  artifacts?: { id: string; title: string; path: string }[];
  role: string | null;
  cwd: string;
  sessionNumber: number;
  turn: number;
  inferred: string[];
  unattributed: boolean;
};

type SystemEvent =
  | { event: 'preference_changed'; preference: CoordinatorPreference; dropped: string[] }
  | { event: 'reminder_due'; reminders: Pick<CoordinatorReminder, 'id' | 'text' | 'dueAt'>[] }
  | ({ event: 'worker_stalled' } & CoordinatorWorkerStall & {
        worker: string;
        session: number;
        count: number;
        lastOutputAt: string | null;
        activity: string | null;
        usedTokens: number | null;
        tasks: string[];
        backgroundOnly: boolean;
        backgroundTaskDetails?: WorkerBackgroundTask[];
      })
  | { event: 'worker_idle'; worker: string; since: string; tasks: string[] }
  | { event: 'conversation_idle'; worker: string; since: string; tasks: string[] }
  | {
      event: 'quiet';
      count: number;
      tasks: { id: string; status: string }[];
      workers: { name: string; state: string }[];
    }
  | { event: 'questions_cancelled'; worker: string; questions: string[] }
  | { event: 'taken_over'; worker: string }
  | { event: 'handed_back'; worker: string; summary?: false }
  | { event: 'worker_reactivated'; worker: string }
  | { event: 'worker_archived'; worker: string }
  | { event: 'interrupt_requested'; worker: string }
  | { event: 'router_waiting'; reason: Omit<CoordinatorRouterReason, 'entry'> }
  | { event: 'router_stopped'; reason: Omit<CoordinatorRouterReason, 'entry'>; batch?: number; attempt?: number }
  | {
      event: 'session_switched';
      who: string;
      reason: CoordinatorSessionSwitchReason | 'recap' | 'overview';
      usedTokens?: number;
      from: number;
      to: number;
      error?: Pick<SessionError, 'code' | 'message' | 'detail'>;
      /** Present only on a dead Worker's switch, whose record then expects act. */
      settlingRefused?: string[];
    }
  /** The user asked for a new session of the Router (next, the first time): for the user only, expects null (API 113). */
  | { event: 'switch_requested'; who: string; model?: CoordinatorModelChoice; followsFile?: true }
  | ({ workerSession: string } & SettlingRefused &
      (
        | { event: 'start_failed'; error: SessionError; sessionUnusable: boolean }
        | {
            event: 'ended';
            reason: 'failed' | 'lost' | 'halted';
            error: SessionError | null;
            failed: string[];
            handed: string[];
            resendHanded: boolean;
            returnsOnMessage: boolean;
          }
        | { event: 'recovered'; lostTasks: number }
        | {
            event: 'recovery_failed';
            reason: string;
            retryable: boolean;
            error: SessionError | null;
            returnsOnMessage: boolean;
          }
        | { event: 'waiting'; wait: 'usage_limit' | DeviceWait; since: string; waitSeq?: number }
        | { event: 'resumed'; wait: 'usage_limit' | DeviceWait; waitSeq?: number }
        | { event: 'input_failed' | 'input_unknown'; from?: string; automatic: boolean; error: SessionError | null }
      ))
  /** The user's words at entry could not be put on the device; they were dropped (held: 'dropped'). */
  | {
      event: 'attachment_delivery_failed';
      entry: number;
      code: string;
      file: string | null;
      message: string;
      worker?: string;
      via?: 'session';
    };

interface EntryContent {
  'user.message': {
    recap?: true;
    overview?: true;
    text: string;
    /** File ids (cfl_…), in order. The files are on the entry. */
    attachments?: string[];
    /** Omitted for words from the Router's composer, including direct address there. */
    via?: 'session';
    /** Legacy marker for the first message of a direct conversation in the Worker's session. */
    opens?: true;
  };
  'user.answer': CoordinatorQuestionAnswerInput | { answers: SubmittedQuestionAnswer[]; note?: string };
  'system.event': SystemEvent;
  'router.call':
    | (ToolCall & { builtin?: false; overview?: CoordinatorOverviewCard; recap?: { from: number; until: number } })
    | BuiltinRouterCall;
  'router.turn_end': { reply: string; contextUsage?: ContextUsage };
  'worker.call': ToolCall;
  /** Mid-turn notification (act, formerly info) or peer input (info). */
  'worker.message': { text: string };
  'worker.turn_end': WorkerTurnEnd;
}

export type CoordinatorEntry = {
  seq: number;
  at: string;
  from: string;
  to: string | null;
  expects: Open<'reply' | 'act' | 'info'> | null;
  /** API 105: E:n names a Thread entry, #N names an Issue. */
  links: string[];
  inBatch: number | null;
  byBatch: number | null;
  byAttempt: number | null;
  sessionId: string | null;
  turn: number | null;
  rejected: boolean;
} & { [Kind in keyof EntryContent]: { kind: Kind; content: EntryContent[Kind] } }[keyof EntryContent];

export interface CoordinatorBatchAttempt {
  n: number;
  routerSession: number | null;
  via: Open<'deliver' | 'replace'>;
  startedAt: string;
  endedAt: string | null;
  outcome: Open<'replied' | 'failed' | 'uncertain'> | null;
  sawTurnEnd: boolean;
  reason: string | null;
  error: string | null;
}

export interface CoordinatorBatch {
  n: number;
  createdAt: string;
  state: Open<'processing' | 'done'>;
  entries: number[];
  attempts: CoordinatorBatchAttempt[];
}

export interface CoordinatorMessageInput {
  /** May be blank when attachments are given. */
  text: string;
  /** Upload ids (upl_…) from POST /api/attachments, at most 20, made by the same login, for the addressed Worker or Router. */
  attachments?: string[];
  /** Exact Worker name. When supplied, takes precedence over an @name at the start of text. */
  to?: string;
  /** Send in the Worker's session. Requires to. */
  via?: 'session';
  /** Required with via session. The takeover state observed by the sender. */
  takenOver?: boolean;
  /** Reactivate an archived Worker when sending this message. Requires to. */
  reactivate?: boolean;
}

/** Seq cursors, exclusive; omit both for the latest page. */
export interface CoordinatorThreadQuery {
  after?: number;
  before?: number;
  limit?: number;
}

/** Item cursors, exclusive; session is the Worker session's ordinal. */
export interface CoordinatorWorkerItemsQuery {
  after?: number;
  before?: number;
  limit?: number;
  session?: number;
}

type CoordinatorAttention =
  | {
      kind: 'question';
      n: number;
      askedEntry: number;
      count: number;
      question: string;
      impact: string;
      forWorker: string | null;
      since: string;
    }
  | { kind: 'router'; since: string }
  | { kind: 'flag'; n: number; title: string; impact: string; since: string };

export interface CoordinatorSummary {
  /** Shared stream events omit personal progress by sending null. */
  readSeq: number | null;
  settledReply: { seq: number; at: string; preview: string } | null;
  id: string;
  projectId: string;
  deviceId: string;
  title: string | null;
  state: Open<'open' | 'ended'>;
  createdAt: string;
  endedAt: string | null;
  /** Time of the last Thread entry. */
  lastActivityAt: string | null;
  started: boolean;
  router: Pick<CoordinatorRouter, 'state' | 'reason' | 'since'>;
  activeWorkerCount: number;
  workingWorkerCount: number;
  /** At most 20, with a Router that needs the user first. Empty for an ended Coordinator. */
  attention: CoordinatorAttention[];
  attentionCount: number;
}

export interface CoordinatorListResponse {
  /** A snapshot revision, comparable within the current connection generation. */
  rev: number;
  coordinators: CoordinatorSummary[];
}

type CoordinatorAgentChoice = Pick<CoordinatorWorker, 'agent' | 'model' | 'effort'> & {
  provider?: Open<ClaudeProvider> | null;
};

export type CoordinatorRouterMode = 'isolated' | 'in-project';

export interface CreateCoordinatorInput {
  projectId: string;
  /** The provider for the Router. */
  provider?: ClaudeProvider | null;
  /** Omitted settings come from coordinator.yaml. */
  routerModel?: CoordinatorModelChoice;
  features?: { notify_router?: boolean; worker_messages?: boolean };
  routerMode?: CoordinatorRouterMode;
}

export interface CoordinatorMeta {
  preference: CoordinatorPreference | null;
  projectId: string;
  deviceId: string;
  cwd: string;
  state: CoordinatorSummary['state'];
  createdAt: string;
  endedAt: string | null;
  title: CoordinatorStatus['title'];
  titleSetBy: CoordinatorStatus['titleSetBy'];
  /** The setting for the next Router session. */
  routerMode: Open<CoordinatorRouterMode>;
  features: Record<string, boolean> & { notify_router: boolean; worker_messages: boolean };
  /** The Router, fallback, and per-role defaults captured for this Coordinator. */
  defaults: Record<string, CoordinatorAgentChoice> & {
    router: CoordinatorAgentChoice;
    default: CoordinatorAgentChoice;
  };
}

export type WorkerColor = Open<'blue' | 'teal' | 'green' | 'violet' | 'magenta'>;

export interface WorkerDisplayInput {
  pinned?: boolean;
  color?: WorkerColor | null;
}

export interface WorkerDisplayResponse {
  worker: CoordinatorWorkerRegistration;
}

export interface CoordinatorWorkerRegistration extends Omit<CoordinatorWorker, 'state' | 'currentSessionId'> {
  switchRequested: boolean;
  pinnedAt: string | null;
  color: WorkerColor | null;
  contextSwitch: { tokens: number; cacheTokens: number } | null;
  currentSession: { n: number; id: string } | null;
}

interface CoordinatorWorkerStall {
  line: 'silent' | 'turn';
  /** The start of the period measured against this threshold. */
  since: string;
}

export interface CoordinatorWorkerObservation {
  /** Matches a name in the Worker registrations. */
  name: string;
  state: CoordinatorWorkerState | null;
  takeover: { since: string; talked: boolean } | null;
  takeoverAsked: boolean;
  interruptible: boolean;
  failStreak: number;
  failing: boolean;
  /** Whether an input arriving now would start a new session, and why. */
  nextInputSwitch: CoordinatorSessionSwitchReason | null;
  stalled: CoordinatorWorkerStall | null;
  /** Start of a still-running turn over the duration threshold, independent of silence. */
  longTurnSince: string | null;
  authSource: string | null;
  authMismatch: boolean;
  activity: { text: string; since: string } | null;
  /** Last instruction the Router successfully recorded for this Worker. */
  lastMessage: { text: string; at: string; seq: number } | null;
  backgroundTasks: number | null;
  lastTurnEndedAt: string | null;
  /** Latest input, output or turn boundary on the current session, if observed. */
  lastActivityAt: string | null;
  /** Effort reported on the current session's latest start, independent of the registration. */
  observedEffort: string | null;
  contextUsage: (ContextUsage & { at: string }) | null;
}

export interface CoordinatorRouterVNext extends CoordinatorRouter {
  /** `choice`: what the current session was opened with, which a later change of the defaults leaves as it is. */
  session: {
    n: number;
    id: string;
    mode: Open<CoordinatorRouterMode>;
    choice: { agent: AgentId; model: string | null; effort: string | null };
    /** API 122: when the session was opened. Its process may have gone and come back since. */
    startedAt: string;
    /** API 122: the last time anything went into it or came out of it; null: nothing yet. */
    lastActivityAt: string | null;
    /** API 122: the effort the Agent said it runs at, which `choice.effort` null leaves to it; null: not known. */
    observedEffort: string | null;
    /** API 122. */
    contextUsage: (ContextUsage & { at: string }) | null;
    /** Only this registration. An explicit override can equal a later host default. */
    contextSwitch: { defaultTokens: number; overrideTokens: number | null; tokens: number; measured: boolean };
  } | null;
  needsUser: boolean;
  /** Automatic retries of the current block, or zero when no block is processing. */
  autoRetries: number;
  switchRequested: boolean;
  /** All Router registrations, including the current session, in ascending ordinal order. */
  sessions: { n: number; id: string }[];
  authSource: string | null;
  authMismatch: boolean;
  currentBlock: number | null;
  /** Includes all eligible entries, even those behind the first pending entry. */
  pending: { count: number };
}

interface CoordinatorThreadWatermarks {
  /** Both watermarks are null for an empty Thread. */
  lastSeq: number | null;
  /** Seq through which placement and blocks are settled. Can be 0. */
  stableSeq: number | null;
}

export interface CoordinatorTaskDetail extends Omit<CoordinatorTask, 'note'> {
  /** All notes, oldest first. Router notes have a null author. */
  notes: { by: string | null; at: string; text: string }[];
  /** Artifact ids: those of the Worker reply that approved it (done); otherwise empty. */
  evidence: string[];
}

/**
 * A file a Worker submitted (A<n>-<version> including version one, legacy bare IDs pin version one), a snapshot taken then. Its bytes: GET /api/coordinators/:id/files/:fileId.
 */
export interface CoordinatorArtifact {
  n: number;
  version: number;
  clearedAt: string | null;
  title: string;
  worker: string;
  /** The Worker session's ordinal; null if unknown. */
  sessionNumber: number | null;
  turn: number | null;
  /** The worker.turn_end of that turn; null until the turn ends. */
  turnEndEntry: number | null;
  /** The worker.call that submitted it. */
  entry: number;
  /** Absolute, on the device, when submitted. */
  path: string;
  name: string;
  mime: string;
  size: number;
  fileId: string;
  createdAt: string;
}

/** A file the user attached to their words. Its bytes: GET /api/coordinators/:id/files/:fileId. */
export interface CoordinatorAttachment {
  fileId: string;
  name: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  /** Put on the device and available at its local path. */
  delivered: boolean;
}

/**
 * A file a Worker's reply mentions, as it is now on the device (not a snapshot). Read it by n:
 * GET /api/coordinators/:id/reply-files/:n, and /state.
 */
export interface CoordinatorReplyFile {
  n: number;
  /** Absolute, on the device. */
  path: string;
  name: string;
  /** The latest Artifact of the same path submitted before the reply; null: none. */
  artifact: number | null;
  artifactVersion: number | null;
}

/** GET /api/coordinators/:id/reply-files/:n/state: a stat, no hash. */
export type CoordinatorReplyFileState =
  | { state: 'live'; size: number; modifiedAt: string }
  | { state: 'gone' | 'offline' | 'unreadable' };

/** Why the user's words are held, or why they were dropped (placement.held). */
export type CoordinatorHeldDetail =
  | { kind: 'retrying'; code: string; at: string; tries: number; file?: string; message?: string }
  | { kind: 'attachments_failed'; code: string; at: string; file?: string; message?: string }
  | { kind: 'worker_archived'; code: 'worker_archived'; at: string }
  /** The user cancelled them (POST …/messages/:seq/cancel) before the Router or the Worker was given them. */
  | { kind: 'cancelled'; at: string };

interface CoordinatorReminder {
  /** The Coordinator's short ID, e.g. R3. */
  id: string;
  dueAt: string;
  text: string;
  createdAt: string;
}

export interface CoordinatorOverviewText {
  text: string;
  refs: string[];
}
export interface CoordinatorOverviewCard {
  highlight: CoordinatorOverviewText | null;
  waiting: (CoordinatorOverviewText & { tasks: number[] })[];
  lines: {
    name: string;
    now: CoordinatorOverviewText | null;
    rows: (CoordinatorOverviewText & { tasks: number[] })[];
  }[];
  unplaced: number[];
  raw?: string;
  returned?: true;
  tasks: { n: number; status: CoordinatorTask['status']; workers: string[] }[];
  cited: Record<string, string>;
}

export interface CoordinatorRecapItem {
  text: string;
  refs: string[];
}
export interface CoordinatorRecap {
  headline: string;
  outcome?: CoordinatorRecapItem;
  waiting?: CoordinatorRecapItem[];
  findings?: CoordinatorRecapItem[];
  done?: CoordinatorRecapItem[];
  decided?: CoordinatorRecapItem[];
  running?: CoordinatorRecapItem[];
}
type RecapMessage = { seq: number; at: string; text: string };
export interface CoordinatorTaskVNext extends Omit<CoordinatorTaskDetail, 'content' | 'notes'> {
  summary: string;
  latestNote: CoordinatorTaskDetail['notes'][number] | null;
}

/** Assembled overview, also returned by creation. */
export interface CoordinatorDetailVNext extends CoordinatorThreadWatermarks {
  overviewCard: { previous: { seq: number; at: string } | null };
  recap: {
    last: (RecapMessage & { after: number }) | null;
    earlier: RecapMessage[];
    previous: { seq: number; at: string } | null;
  };
  rev: number;
  summary: CoordinatorSummary;
  meta: CoordinatorMeta;
  status: Pick<CoordinatorStatus, 'goal' | 'summary' | 'next' | 'updatedAt'>;
  tasks: CoordinatorTaskVNext[];
  decisions: CoordinatorDecision[];
  flags: CoordinatorFlag[];
  workers: CoordinatorWorkerRegistration[];
  workerStates: CoordinatorWorkerObservation[];
  router: CoordinatorRouterVNext;
  questions: CoordinatorQuestion[];
  /** Every Artifact version in submission order. */
  artifacts: CoordinatorArtifact[];
  /** Pending reminders, soonest due first. */
  reminders: CoordinatorReminder[];
  readSeq: number | null;
}

type WorkerEnded = Extract<SystemEvent, { event: 'ended' }>;

type EntryContentVNext = Omit<EntryContent, 'system.event'> & {
  'system.event':
    | Exclude<SystemEvent, WorkerEnded>
    | (WorkerEnded & {
        /** Handed entry references confirmed in conversation history. Older entries may lack this evidence. */
        inHistory?: string[];
      })
    /** cause: why the Server ended it by itself; absent when the user did (API 93). */
    | { event: 'coordinator_ended'; cause?: 'system_upgrade' }
    | { event: 'coordinator_reopened' };
};

export type CoordinatorEntryVNext = Omit<
  CoordinatorEntry,
  'kind' | 'content' | 'sessionId' | 'inBatch' | 'byBatch' | 'byAttempt'
> & {
  /** The registration that produced the entry. `who` is `router` or the Worker name. */
  session: { who: string; n: number; id: string } | null;
  /**
   * The Worker session the entry's words went into (API 99): a user.message to a Worker, in its session or by
   * `@name`, and the Router's open_worker and message_worker calls; a session the words themselves switched to
   * included. Null for everything else and for words not put into a session.
   */
  inputSession: { n: number; id: string } | null;
  placement: {
    inBatch: number | null;
    byBatch: number | null;
    byAttempt: number | null;
    /**
     * 'attachments' until the files are on the device; 'worker' while waiting to send in order
     * to the Worker; 'dropped' for an entry that will never be sent.
     */
    held: 'attachments' | 'worker' | 'dropped' | null;
    heldDetail: CoordinatorHeldDetail | null;
  };
  /** Only the first user.message of a start with Issue tags. Also present on truncated previews. */
  deckStart?: DeckStartMetadata;
  /** user.message with attachments only. */
  attachments?: CoordinatorAttachment[];
  /** worker.turn_end only: the files its reply mentions that were found to be files. */
  replyFiles?: CoordinatorReplyFile[];
  /** worker.turn_end only: whether its paths have been looked up (replyFiles can still grow until then). */
  replyFilesChecked?: boolean;
} & { [Kind in keyof EntryContentVNext]: { kind: Kind; content: EntryContentVNext[Kind] } }[keyof EntryContentVNext];

interface CoordinatorSeqRange {
  count: number;
  firstSeq: number | null;
  lastSeq: number | null;
}

export interface CoordinatorBlockSummary {
  n: number;
  createdAt: string;
  state: CoordinatorBatch['state'];
  inputs: CoordinatorSeqRange;
  outputs: CoordinatorSeqRange;
  replySeq: number | null;
  /** Up to the latest ten attempts, in attempt order. */
  attempts: CoordinatorBatchAttempt[];
  attemptCount: number;
}

/** Use CoordinatorThreadQuery with at most one exclusive cursor. `after: 0` starts at the beginning. Default limit 50, max 200. */
export interface CoordinatorThreadPageVNext extends CoordinatorThreadWatermarks {
  rev: number;
  /** Ascending by seq. Content over 64 KiB is marked truncated and can be read in full by seq. */
  entries: (CoordinatorEntryVNext & { truncated?: true })[];
  blocks: CoordinatorBlockSummary[];
  hasBefore: boolean;
  hasAfter: boolean;
}

/** Single entry with its full content and the summaries named by its placement. 404 entry_not_found. */
export interface CoordinatorEntryResponse {
  rev: number;
  entry: CoordinatorEntryVNext;
  blocks: CoordinatorBlockSummary[];
}

export interface CoordinatorBlockResponse {
  rev: number;
  block: CoordinatorBlockSummary;
  /** All attempts, including any open attempt. */
  attempts: CoordinatorBatchAttempt[];
}

export interface CoordinatorEntryCommandResponse {
  rev: number;
  entry: CoordinatorEntryVNext;
}

export type CoordinatorMessageResponseVNext = CoordinatorEntryCommandResponse;
/** POST /api/coordinators/:id/messages/:seq/cancel, an empty body. The entry as it is now: cancelled. */
export type CoordinatorCancelMessageResponse = CoordinatorEntryCommandResponse;
/** Interrupt, archive, take over or hand back a Worker. The entry records the accepted request. */
export type CoordinatorWorkerActionResponse = CoordinatorEntryCommandResponse;

export interface CoordinatorRetryResponseVNext {
  rev: number;
  summary: CoordinatorSummary;
  router: CoordinatorRouterVNext;
}

/** At least one field is required. Both changes commit together. */
export type UpdateCoordinatorInput = UpdateCoordinatorTitleInput;

export interface UpdateCoordinatorTitleInput {
  title: string;
}

export interface CoordinatorRouterSwitchResponse extends CoordinatorRetryResponseVNext {
  switched: 'none' | 'next' | 'now';
}

export interface CoordinatorWorkerSwitchResponse {
  rev: number;
}

export interface CoordinatorRenameResponse {
  rev: number;
  summary: CoordinatorSummary;
  meta: CoordinatorMeta;
}

/** Agent, Model and Effort as the user picks them for a Coordinator; a null effort is not specified. */
export type CoordinatorRouterModelInput = { model: CoordinatorModelChoice } | { followFile: true };

export interface CoordinatorRouterThresholdInput {
  sessionId: string;
  expectedOverrideTokens: number | null;
  windowTokens: number | null;
  /** A whole number of thousands of tokens, or null to follow the host default. */
  tokens: number | null;
}

export interface CoordinatorModelChoice {
  agent: AgentId;
  model: string;
  effort: string | null;
}

export interface CoordinatorPreferredModel {
  text: string;
  choice: CoordinatorAgentChoice | null;
  problem:
    | 'unknown_model'
    | 'ambiguous_model'
    | 'unsupported_effort'
    | 'agent_unavailable'
    | 'catalog_unknown'
    | 'claude_only'
    | 'router_unsupported'
    | null;
}
export interface CoordinatorRolePreference {
  name: string;
  description: string;
  instructions: string;
  /** Empty means follow the Worker default. Keep unavailable entries to distinguish an exhausted list. */
  models: CoordinatorPreferredModel[];
  readOnly: boolean;
  canWriteTasks: boolean;
  independentCheck: boolean;
  fullContext: boolean;
}
export interface CoordinatorPreferenceFile {
  scope: 'project' | 'global';
  path: string;
  state: 'ok' | 'invalid' | 'missing' | 'unreadable';
  problems: string[];
}
export interface CoordinatorPreference {
  source: CoordinatorPreferenceFile['scope'] | 'builtin';
  files: CoordinatorPreferenceFile[];
  appliedAt: string;
  overrides: { path: string; by: 'start' | 'session' | 'user' }[];
  router: { models: CoordinatorPreferredModel[]; readProject: boolean; notify: boolean; workerMessages: boolean; contextLimit: number | null };
  worker: { models: CoordinatorPreferredModel[] };
  roles: CoordinatorRolePreference[];
  guidelines: string;
}

export interface CoordinatorPreferenceReloadResponse extends CoordinatorRenameResponse {
  dropped: string[];
}

/** End and Reopen have empty request bodies. */
export interface CoordinatorLifecycleResponse extends CoordinatorRenameResponse {
  router: CoordinatorRouterVNext;
}

/** Dedicated Worker item page. The query still selects by ordinal; the response identifies the actual session. */
export interface CoordinatorWorkerItemsResponseVNext extends ItemPage {
  sessionId: string;
}

export type CoordinatorDetail = CoordinatorDetailVNext;
export type CreateCoordinatorResponse = CoordinatorDetailVNext;
type OverviewHead = Pick<CoordinatorDetail, 'rev' | 'lastSeq' | 'stableSeq' | 'readSeq'>;
export interface CoordinatorParts
  extends Omit<CoordinatorDetail, keyof OverviewHead | 'recap' | 'overviewCard' | 'status'> {
  status: CoordinatorDetail['status'] & Pick<CoordinatorDetail, 'recap' | 'overviewCard'>;
  archivedWorkerStates: CoordinatorWorkerObservation[];
}
export type CoordinatorPart = keyof CoordinatorParts;
export interface CoordinatorOverviewRead extends OverviewHead {
  digests: Record<CoordinatorPart, string>;
  parts: Partial<CoordinatorParts>;
}
export type GetCoordinatorResponse = CoordinatorOverviewRead;
export type CoordinatorThreadPage = CoordinatorThreadPageVNext;
export type CoordinatorMessageResponse = CoordinatorMessageResponseVNext;
export type CoordinatorWorkerItemsResponse = CoordinatorWorkerItemsResponseVNext;
export type CoordinatorRetryResponse = CoordinatorRetryResponseVNext;

/** Global configuration on a device, before a project exists. */
export interface DeviceCoordinatorPreferenceResponse {
  preference: CoordinatorPreference;
  agents: {
    agent: AgentId;
    canRunCoordinator: boolean;
    login: 'ready' | 'not_installed' | 'not_logged_in' | 'unknown';
  }[];
  models: {
    coordinator: CoordinatorModelChoice;
    worker: CoordinatorModelChoice;
    roles: { name: string; choice: CoordinatorModelChoice }[];
  } | null;
}
