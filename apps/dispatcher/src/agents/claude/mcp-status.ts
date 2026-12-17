// session.started.mcpServers (protocol v23): whether each MCP server of a Claude session is connected, looked
// up before the start is reported. A session started without a prompt has no system/init until its first
// input, and the Server has to know before it sends one (kb/docs/dispatcher-protocol.md「MCP 服务的状态」).
import type { McpServerStatus } from '@anthropic-ai/claude-agent-sdk';
import type { EventPayload } from '@vibench/sessions';

/** How long a start waits for the session's own MCP servers to leave pending, and how often it asks meanwhile. */
export const MCP_STATUS_TIMING = { limitMs: 5_000, pollMs: 100 };

/** Injected so that tests wait for nothing. A sleep whose signal is aborted ends at once and clears its timer. */
export interface McpStatusClock {
  now(): number;
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
}

export const realClock: McpStatusClock = {
  now: Date.now,
  sleep: (ms, signal) =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
    }),
};

/**
 * claude's list, name and status only. Asks again while one of `waitFor` (the session's own servers) is pending.
 * The limit holds the whole wait, a slow lookup included: when it comes, the last list claude gave is the answer,
 * pending and all. A first lookup that gives nothing by then is a failure. Throws once the signal is aborted.
 */
export async function settledMcpStatus(
  ask: () => Promise<McpServerStatus[]>,
  waitFor: string[],
  clock: McpStatusClock,
  signal?: AbortSignal,
): Promise<NonNullable<EventPayload<'session.started'>['mcpServers']>> {
  const deadline = clock.now() + MCP_STATUS_TIMING.limitMs;
  const waiting = (servers: McpServerStatus[]) =>
    servers.some((server) => server.status === 'pending' && waitFor.includes(server.name));
  const first = await answerBy(ask, deadline, clock);
  signal?.throwIfAborted();
  if (first === undefined) throw new Error(`no answer within ${MCP_STATUS_TIMING.limitMs} ms`);
  let servers = first;
  while (waiting(servers) && clock.now() < deadline) {
    await clock.sleep(Math.min(MCP_STATUS_TIMING.pollMs, deadline - clock.now()));
    signal?.throwIfAborted();
    if (clock.now() >= deadline) break;
    const next = await answerBy(ask, deadline, clock);
    signal?.throwIfAborted();
    if (next === undefined) break;
    servers = next;
  }
  return servers.map(({ name, status }) => ({ name, status }));
}

/** ask()'s answer, or undefined when the deadline comes first. An answer or a failure after that is dropped. */
export async function answerBy<T>(
  ask: () => Promise<T>,
  deadline: number,
  clock: McpStatusClock,
): Promise<T | undefined> {
  const asked = ask();
  const done = new AbortController();
  // The race subscribes to `asked`: a failure after the deadline is dropped there, never left unhandled.
  try {
    return await Promise.race([asked, clock.sleep(deadline - clock.now(), done.signal).then(() => undefined)]);
  } finally {
    done.abort();
  }
}
