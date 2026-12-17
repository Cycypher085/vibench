import type { SessionsApi } from '@vibench/sessions';

// Waiting for what a command came to (issue-on-sessions.md I17): the HTTP write routes still answer with the
// result, so after the command is written they wait until the replica shows one (the start succeeded or failed,
// the input's item, the session ended), at most until the time limit, and then answer that it was taken. The
// replica changes with each frame of the device (onChange), but a command answered without a change of the session
// (proxy.command, lastCommand) says nothing: that is looked at every pollMs too.

// A replica change can precede the transaction consuming its event. Recheck after commit too.
// Scope subscriptions to the proxy so separate runtimes never wake one another.
type Changes = Pick<SessionsApi, 'onChange'>;
const waiters = new WeakMap<Changes, Map<string, Set<() => void>>>();

export function eventHandled(sessions: Changes, sessionId: string): void {
  waiters.get(sessions)?.get(sessionId)?.forEach((look) => look());
}

function watch(sessions: Changes, sessionId: string, look: () => void): () => void {
  const bySession = waiters.get(sessions) ?? new Map<string, Set<() => void>>();
  waiters.set(sessions, bySession);
  const checks = bySession.get(sessionId) ?? new Set<() => void>();
  bySession.set(sessionId, checks);
  checks.add(look);
  const off = sessions.onChange((change) => {
    if (change.sessionId === sessionId) look();
  });
  return () => {
    off();
    checks.delete(look);
    if (!checks.size) bySession.delete(sessionId);
  };
}

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const REAL_TIMERS: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export interface SettleOptions {
  timeoutMs: number;
  /** How often the result is looked at without a change of the session. */
  pollMs?: number;
  timers?: Timers;
}

/**
 * The first result check gives, looked at now, after each change of the session and every pollMs; undefined once
 * timeoutMs passed without one. A check that throws ends the wait with its error.
 */
export function settleWithin<T>(
  sessions: Changes,
  sessionId: string,
  check: () => T | undefined,
  { timeoutMs, pollMs = 100, timers = REAL_TIMERS }: SettleOptions,
): Promise<T | undefined> {
  return new Promise<T | undefined>((resolve, reject) => {
    let done = false;
    let poll: unknown;
    let off: (() => void) | undefined;
    const finish = (result: T | undefined, error?: unknown) => {
      if (done) return;
      done = true;
      off?.();
      timers.clearTimeout(limit);
      timers.clearTimeout(poll);
      if (error !== undefined) reject(error);
      else resolve(result);
    };
    const look = () => {
      if (done) return;
      try {
        const result = check();
        if (result !== undefined) finish(result);
      } catch (error) {
        finish(undefined, error);
      }
    };
    const tick = () => {
      look();
      if (!done) poll = timers.setTimeout(tick, pollMs);
    };
    const limit = timers.setTimeout(() => finish(undefined), timeoutMs);
    look();
    if (done) return;
    off = watch(sessions, sessionId, look);
    poll = timers.setTimeout(tick, pollMs);
  });
}
