import type { JsonObject } from '@vibench/protocol';
import type { LocalCommandPayload } from './runner-commands.ts';

// What the device's drivers take (runner-commands.ts) and report (runner-events.ts) is the package's own
// since B10; this file is where the rest of the package and its hosts find it.
export * from './runner-commands.ts';
export * from './runner-events.ts';

/**
 * What runs the sessions: in Vibench the Dispatcher's local runner. Every method returns a
 * result, never throws. Errors are the protocol's codes; the package tells two kinds apart:
 * refused before anything was written out (BEFORE_WRITE: as if never sent) and no answer after it
 * was written (NO_ANSWER: it may have been done).
 */
export interface SessionRunner {
  start(deviceId: string, payload: LocalCommandPayload<'session.start'>): Promise<RunnerResult>;
  send(deviceId: string, payload: LocalCommandPayload<'session.send'>): Promise<RunnerResult>;
  interrupt(deviceId: string, sessionId: string): Promise<RunnerResult>;
  stop(deviceId: string, sessionId: string): Promise<RunnerResult>;
  answer(deviceId: string, sessionId: string, requestId: string, response: JsonObject): Promise<RunnerResult>;
  /**
   * A manual compaction of the context (session.compact). Optional until every runner has it (issue-on-sessions.md
   * A5): without it a compaction fails as capability_unavailable.
   */
  compact?(deviceId: string, sessionId: string): Promise<RunnerResult>;
  /** Stops one background task of the session (session.stop_task). Optional as compact is. */
  stopTask?(deviceId: string, sessionId: string, taskId: string): Promise<RunnerResult>;
  gitStatus(deviceId: string, path: string): Promise<RunnerResult<GitStatus>>;
  /**
   * A file the device's attachment root may hold (<root>/<scope>/<itemId>/<name>): is it there with this
   * size and sha256? `timeoutMs` is how long to wait for the answer (the runner's own default when absent).
   */
  statAttachment(deviceId: string, ref: DeviceFileRef, timeoutMs?: number): Promise<RunnerResult<{ path: string; present: boolean }>>;
  /** One chunk of that file; offset 0 starts over. The chunk that reaches `size` makes the device check the hash and finish it. */
  writeAttachment(
    deviceId: string,
    chunk: DeviceFileRef & { offset: number; bytes: Uint8Array },
    timeoutMs?: number,
  ): Promise<RunnerResult<{ path: string; complete: boolean }>>;
  /** Size, modification time and (when asked) sha256 of a file at an absolute path on the device. */
  statPath(
    deviceId: string,
    request: { path: string; hash?: boolean },
    timeoutMs?: number,
  ): Promise<RunnerResult<{ size: number; modifiedAt: string; sha256?: string }>>;
  /** At most FS_READ_BYTES_MAX bytes of a file; size and modifiedAt are the file's as of this read. */
  readBytes(
    deviceId: string,
    request: { path: string; offset: number; length: number },
    timeoutMs?: number,
  ): Promise<RunnerResult<{ size: number; modifiedAt: string; bytes: Uint8Array; eof: boolean }>>;
  online(deviceId: string): boolean;
}

/**
 * A file on a device's attachment root. `scope`, `itemId` and `name` are each one path segment, as in the
 * protocol's attachment.stat and attachment.write.
 */
export interface DeviceFileRef {
  scope: string;
  itemId: string;
  name: string;
  sha256: string;
  size: number;
}

export interface RunnerError {
  code: string;
  message: string;
  detail?: string;
}

export type RunnerResult<T = undefined> = { ok: true; value: T } | { ok: false; error: RunnerError };

export interface GitStatus {
  currentBranch: string | null;
  head: string | null;
  dirty: number;
}

/** Refused before it was written out: nothing was done. */
export const BEFORE_WRITE = new Set(['dispatcher_offline', 'claude_halted', 'shutting_down']);
/** Written out with no answer: it may have been done. send_unknown: the Dispatcher could not tell either. */
export const NO_ANSWER = new Set(['command_timeout', 'dispatcher_disconnected', 'send_unknown']);

/** An API credential or its transport needs attention before resuming an existing native session. */
export function isClaudeApiResumeBlocked(code: string | undefined): boolean {
  return code === 'claude_api_key_missing' || code === 'claude_api_transport_unprotected';
}
