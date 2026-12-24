import type * as http from '@vibench/http';
import type { SessionImage } from '@vibench/protocol';
import type {
  CompactionData,
  Delivery,
  ItemDetail,
  MessageOrigin,
  PausedBy,
  PermissionDecision,
  PlanReview,
  RequestBody as HttpRequestBody,
  RequestState,
  RetryCause,
  ToolCallState,
  ToolResult,
  TurnOutcome,
} from '@vibench/http';

// The session view turns raw events into items the web can render without knowing
// claude's message format: text is kept in full, a tool call becomes one line.
// The raw events stay in session_events.
//
// ItemData is what the server keeps of an item; views.ts sends it as an item of the contract
// (@vibench/http). The value sets and an item's detail are the contract's own.
//
// Moved from the server (domain/session-view.ts, kb/plans/coordinator/adapter-move.md) with the types
// an item uses that were the server's own: the request body (agents/interface.ts), a question and its
// answers (domain/question-answer.ts), a plan's review (domain/plan-review.ts), and what a session
// keeps of the agent's rate limit and context (db/schema.ts). The server re-exports each from there.

export type { ItemDetail, ToolCallState, ToolResult, TurnOutcome };

/** A question as the server keeps it: as the web gets it, plus the labels of its options in their order. */
export interface Question extends http.Question {
  labels: string[];
}

/** What the user chose and wrote for one question, which it names by id. */
export interface QuestionAnswer extends Omit<http.QuestionAnswer, 'question'> {
  question: string;
}

/** What the user submitted: the answer the web sends. Kept on the item as it is. */
export type Submission = http.RequestAnswer;

/** A submission as the server reads it: every answer names its question by id. */
export interface Answers {
  answers: QuestionAnswer[];
  comment?: string;
}

/** What the user has written on one version of the plan: the review the web sends. */
export type Review = PlanReview;

export type RequestBody =
  | { kind: 'question'; native: boolean; previewQuestions?: Pick<Question, 'question' | 'multiSelect' | 'options'>[]; questions?: Question[] }
  | Extract<HttpRequestBody, { kind: 'plan' }>
  | { kind: 'permission'; native: boolean }
  | { kind: 'other'; native: boolean; unsupportedReason?: string };

export interface RateLimitObservation {
  status: string;
  resetsAt: string | null;
  window: string | null;
  utilization: number | null;
  at: string;
}
/**
 * A session's context as the agent last reported it. usedTokens: the tokens in the context at its
 * latest call (Claude: the main loop's latest assistant message; Codex: the thread's latest
 * request), null after a compaction or /clear until the next call. windowTokens: the context window
 * of its model (Claude: from a result's modelUsage; Codex: the effective window it reports). model:
 * the model the usage came with, to find its window in a later result (Claude); null for Codex
 * and agy, whose report carries the window. at: when the event that last changed it happened.
 */
export interface ContextUsageObservation {
  cacheTtlMinutes?: number | null;
  /** Codex estimates context after compaction without a new model call. */
  estimated?: boolean;
  usedTokens: number | null;
  windowTokens: number | null;
  model: string | null;
  at: string;
}

export type ItemData =
  | CompactionData
  /** What was sent to claude as a message. Recorded by the server at the moment of sending. */
  | { kind: 'user_message'; text: string; delivery: Delivery; error?: string; origin?: MessageOrigin;
      /** Only with an origin: the user changed the server's text in the merge or rebase dialog before it was sent. */
      edited?: true;
      answerRequestId?: string;
      /**
       * An answer that interrupts first (requests.ts asMessage): the interruptSeq of its interrupt. It goes only once
       * that interrupt succeeded, and fails when it did not (决定 28 D5); taken off when it may go. Never shown.
       */
      afterInterrupt?: number;
      /** Handed to the Agent with it (send's images); paths on the device. */
      images?: SessionImage[];
      continuation?: { requestIds: string[]; afterSeq: number; resuming: boolean } }
  | { kind: 'assistant_text'; text: string }
  | { kind: 'auth_mismatch'; provider: http.ClaudeProvider; authSource: string }
  /** Only the presence of an invalid event is public; its original and problem stay in session_events. */
  | { kind: 'unrenderable_event' }
  /** claude's context was cleared here (/clear, its conversation_reset): it goes on without what is above. */
  | { kind: 'context_cleared' }
  /** summary is the key parameter, e.g. the file path or the command. */
  | { kind: 'tool_call'; toolUseId: string; name: string; summary: string; state: ToolCallState }
  /**
   * claude is waiting for the user. input is the tool input as claude produced it.
   * answer is what the user submitted to a question, once it has reached claude. A request to
   * leave plan mode (ExitPlanMode) has none: what the user wrote on the plan and did with it is on
   * the version of the issue's plan that the request brought (issue-items.ts), which the item's
   * issueItemVersionId points to.
   * detached: the process that asked is gone (its dispatcher restarted), but the request still
   * waits for the user. The answer goes to claude as a message instead of through the request.
   * An answered question without answer: the answer reached claude while the server was not there
   * to keep what it was.
   */
  | {
      kind: 'request';
      requestId: string;
      request: RequestBody;
      toolName: string;
      state: RequestState;
      input: Record<string, unknown>;
      answer?: Submission;
      /** A permission request's decision, once it reached the agent. */
      decision?: PermissionDecision;
      submission?: Submission | Review;
      detached?: true;
      closedReason?: 'continued' | 'user' | 'superseded';
      cancelInputId?: string;
      /** Native answers need durable receipts too: a timeout is not proof of non-delivery. */
      answerDelivery?: 'pending' | 'failed' | 'unknown';
      /** The id of the answer answerDelivery is about: a reader tells its own answer from an earlier one's. */
      answerInputId?: string;
      /** Why the process refused it (answerDelivery failed), as the runner said. */
      answerError?: { code: string; message: string };
    }
  | {
      kind: 'turn_end';
      limit?: { resetsAt: string | null; window: string | null };
      /**
       * The turn completed while background tasks of the agent still ran, so its work has not been
       * settled: the report of a later turn covers it too (queries.ts turnBounds). Dropped once the
       * turn is settled while it is still the latest, after the tasks are gone (reporter.ts
       * afterIdleTurn).
       */
      backgroundPending?: true;
      outcome: TurnOutcome;
      subtype: string;
      durationMs?: number;
      numTurns?: number;
      errorText?: string;
    }
  | { kind: 'session_started'; resumed: boolean; model?: string; permissionMode?: string }
  | { kind: 'session_ended'; reason: string; exitCode?: number | null; errorText?: string; errorMessage?: string; errorDetail?: string }
  /** The user interrupted the turn. error is the raw text when the interrupt command failed. */
  | { kind: 'interrupt'; error?: string }
  /**
   * The process went with the dispatcher. halted: Claude's guard stopped it. paused: kept paused until
   * the user acts (sessions.autoResume idle). pausedBy, with paused: the server released the process
   * (sessions/idle-watch.ts), idle past idleMinutes or by the user; absent when the dispatcher went.
   */
  | { kind: 'session_interrupted'; reason?: 'halted' | 'paused'; pausedBy?: PausedBy; idleMinutes?: number }
  /**
   * The server stopped background tasks of the session (sessions/background-watch.ts): an orphan once
   * the main turn was over, or every task still running `minutes` after the turn ended. Each task's
   * description is its first line (taskLabel).
   */
  | { kind: 'background_stopped'; reason: 'orphan'; tasks: { taskId: string; description: string }[] }
  | { kind: 'background_stopped'; reason: 'timeout'; minutes: number; tasks: { taskId: string; description: string }[] };

export type ItemKind = ItemData['kind'];

export type RequestData = Extract<ItemData, { kind: 'request' }>;

export interface ItemDraft {
  toolUseId?: string;
  requestId?: string;
  data: ItemData;
  detail?: ItemDetail;
}

export interface ToolResultPatch {
  toolUseId: string;
  state: ToolCallState;
  result: ToolResult;
  /** The call's line again, when only its result says all of it (the lines an edit of agy's changed). */
  summary?: string;
}

/**
 * What an event says about the agent's context (sessions/context-usage.ts merges it into the
 * session's observation). usedTokens: the tokens in it now; null after a compaction or /clear.
 * model: the model a Claude call used. windowTokens: the window Codex and agy report with their usage.
 * windows: a Claude result's window of each model it used, by its modelUsage key.
 */
export interface ContextUsagePatch {
  cacheTtlMinutes?: number;
  estimated?: boolean;
  usedTokens?: number | null;
  model?: string;
  windowTokens?: number;
  windows?: Record<string, { contextWindow: number; canonicalModel?: string }>;
}

export type CompactionUpdate =
  | { state: 'summary'; text: string }
  | ({ state: CompactionData['state']; key?: string } & Partial<Omit<CompactionData, 'kind' | 'state'>>);

export interface DerivedView {
  compaction?: CompactionUpdate;
  rateLimit?: RateLimitObservation;
  contextUsage?: ContextUsagePatch;
  planCandidate?: { id: string; turnId: string; text: string };
  completedTurn?: { id: string; successful: boolean };
  turnActive?: boolean;
  /** The Agent tries its request to the model again; null: the model answered; left out: the event says neither. */
  retry?: { cause: RetryCause } | null;
  backgroundTasks?: number;
  observedModel?: string;
  authSource?: string;
  billingError?: boolean;
  startedInfo?: { model?: string; permissionMode?: string };
  /** New items, in display order. */
  items: ItemDraft[];
  /** Results to attach to tool calls that are already in the view. */
  terminalInteraction?: boolean;
  toolResults: ToolResultPatch[];
  /** Requests that will never be answered. */
  cancelledRequests: string[];
  /** Requests whose process is going away with its dispatcher. They keep waiting for the user. */
  detachedRequests: string[];
}

export interface ViewContext {
  mcpServers?: readonly { name: string }[];
  provider?: http.ClaudeProvider | null;
  authSource?: string | null;
  agentSessionId?: string | null;
  /** The server has sent session.interrupt and the turn has not ended yet. */
  interruptPending: boolean;
  compacting?: boolean;
  /** The session had been started before. */
  resumed: boolean;
}

export const MAX_TOOL_RESULT_CHARS = 64 * 1024;
export const MAX_SUMMARY_CHARS = 200;
