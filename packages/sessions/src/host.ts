import type { AgentId, ClaudeAuth, JsonObject, ProtocolError } from '@vibench/protocol';
import type { SQLiteAsyncDatabase } from 'drizzle-orm/sqlite-core';
import type { QuotaObservation } from './adapters/interface.ts';
import type { DeclinedText } from './adapters/codex/requests.ts';
import type { RequestData } from './items.ts';
import type { SessionEvent, SessionRunner } from './runner.ts';

/** A synchronous drizzle database or a transaction of one: the host's connection (node:sqlite in the server). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SessionsDb = SQLiteAsyncDatabase<'sync', any, any>;
/** The caller's transaction, or the database itself. Callbacks of a transaction must not await (K11). */
export type Tx = SessionsDb;

/** A request the harness made that these sessions do not take, as its item has it: what the host needs to decline it. */
export type DeclinedRequest = RequestData;

export interface SessionsLog {
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

/** What the package needs from the system that runs it (kb/plans/coordinator/index.md「包和 host 之间」). */
export type ClaudeApiAuthOutcome =
  | { ok: true; claudeAuth: Extract<ClaudeAuth, { mode: 'api_key' }>; version: string }
  | { ok: false; error: ProtocolError };

export interface CredentialBalanceChange {
  userId: string;
  version: string;
  at: string;
  low: boolean;
}

/** What recordQuota is told of the event the quota came with. */
export type QuotaEvent = Pick<SessionEvent, 'sessionId' | 'seq' | 'ts'>;

export interface SessionsHost {
  db: SessionsDb;
  now(): Date;
  /** A new session id (as_…). */
  newId(): string;
  /** A new uuid, an input's id for the harness. */
  newUuid(): string;
  /**
   * The key of the MCP credentials: only where it is (the server). The device has none; it is given each
   * session's credential with its open (mcpCredential).
   */
  secret?: string;
  /** A session's MCP credential as the server gave it (D20); undefined: none given, worked out from secret. */
  mcpCredential?(sessionId: string): string | undefined;
  /** A session's command line credential (sessions.open cliCredential) for launch.cliEnv; undefined: none. */
  cliCredential?(sessionId: string): string | undefined;
  runner: SessionRunner;
  /**
   * The address the device reaches this server at. Asked once the device is online; undefined when there is
   * none, and then a start that needs it (MCP servers, cliEnv) fails (no_server_url); a recovery's can be tried again.
   */
  serverUrl(deviceId: string): string | undefined;
  /** Claude is paused on the device: nothing is sent to its Claude sessions. */
  claudeBlocked(deviceId: string): boolean;
  /** Records the quota an event reports, in the transaction that stores it. */
  recordQuota(tx: Tx, deviceId: string, agent: AgentId, event: QuotaEvent, observations: QuotaObservation[]): void;
  /**
   * Whether the server can be reached (D18; default: always). A session that cannot do without it (MCP servers,
   * all of them the server's, or the Claude API) is not started and is sent no input while it cannot: nothing
   * is recorded nor reported. Stops, interrupts, declines and idle releases do not ask.
   */
  serverReachable?(): boolean;
  /**
   * Whether the Claude API key of the session is at hand (D19; default: yes). Asked only right before an API
   * session's start, once every other gate is passed; false: no start now, and the host asks the server for it
   * and wakes the session once it has the answer.
   */
  claudeApiReady?(sessionId: string): boolean;
  /** Resolve immediately before sending a start, after the opening transaction has committed. */
  resolveClaudeApi?(deviceId: string, userId: string | null, sessionId: string): ClaudeApiAuthOutcome;
  /** Reports a balance observation after event storage commits; sessionId, the session whose event it came with. */
  credentialBalance?(change: CredentialBalanceChange, sessionId: string): void;
  /** The response that declines a request (the agent's own format), sent back with SessionRunner.answer. */
  declineRequest(agent: AgentId, request: DeclinedRequest): JsonObject;
  /** The words a Codex request Vibench cannot answer is declined with (K15: the package writes none). */
  codexDeclined: DeclinedText;
  /** How long a session stays quiet before it counts as settled (default 3 s). */
  settleMs?: number;
  /** How long a start command may go without an answer or a session.started (default 2 min). */
  startTimeoutMs?: number;
  /** How long an input left unknown by a server restart waits for the device's replay (default 30 s). */
  replayGraceMs?: number;
  /** How long a turn's end waits for git (default 5 s). */
  gitWaitMs?: number;
  /** A number in [0, 1): when a usage limit's wait ends (default Math.random). */
  random?(): number;
  /**
   * Whether a session lost or halted at work comes back on its own (VIBENCH_AUTO_RESUME; default true). Asked
   * each time: on the device it is what the latest welcome said.
   */
  autoResume?(): boolean;
  /**
   * How long a quiet session keeps its process (VIBENCH_IDLE_TIMEOUT_MINUTES); 0 or less: always (the default).
   * Asked each time, as autoResume.
   */
  idleTimeoutMs?(): number;
  /** How long a start or input waits for its device before the package reports it (default 30 s). */
  offlineGraceMs?: number;
  log?: SessionsLog;
  /**
   * A step of the package that runs after the call that caused it threw: a runner's answer written when it
   * comes, git's answer, a microtask (wake, advance, delivery), a change listener, an event handler. Most likely
   * the store failed. With this the error is the host's (on the device only its half of the sessions goes down,
   * D22) and nothing is logged with it (a query's parameters may carry a credential); without it, as before:
   * a runner's answer that throws rejects unhandled, a lane or a listener that throws is logged.
   */
  onFailure?(error: unknown): void;
}

export const DEFAULTS = {
  settleMs: 3_000,
  startTimeoutMs: 120_000,
  replayGraceMs: 30_000,
  gitWaitMs: 5_000,
  idleTimeoutMs: 0,
  offlineGraceMs: 30_000,
  /** The largest file deliverFiles puts on a device (16 MiB). */
  fileMaxBytes: 16 * 1024 * 1024,
  /** An automatic recovery at most once in this long. */
  autoResumeWindowMs: 5 * 60_000,
} as const;

/** The package's own error: refused calls. */
export class SessionsError extends Error {
  readonly code:
    | 'not_found'
    | 'session_dead'
    | 'session_ended'
    | 'stop_requested'
    | 'session_compacting'
    | 'invalid_command'
    | 'session_not_idle'
    | 'claude_halted'
    | 'session_not_ended'
    | 'images_refused';
  constructor(code: SessionsError['code'], message: string) {
    super(message);
    this.name = 'SessionsError';
    this.code = code;
  }
}

/**
 * An answer refused because an earlier answer or input about the request is still on its way or unknown (requests.ts,
 * issue-on-sessions.md 问题 2「回答」第 2 条). Its own class until the device executes sessions.answer (step A5 maps
 * its code with SessionsError's).
 */
export class RequestDeliveryUnresolved extends Error {
  readonly code = 'request_delivery_unresolved' as const;
  constructor(message: string) {
    super(message);
    this.name = 'RequestDeliveryUnresolved';
  }
}
