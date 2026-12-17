// session.started.mcpServers (v23): a Claude session started with MCP servers looks up their status
// before it reports the start, so the Server knows before the first input. Time is a fake clock that only
// moves when nothing else can happen (settle): no real waiting.
import { describe, expect, test } from 'bun:test';
import { tmpdir } from 'node:os';
import type { McpServerStatus, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { DriverStartError, type DriverEvent, type OpenOptions } from '../src/agents/interface.ts';
import { SdkDriver } from '../src/agents/claude/sdk-driver.ts';
import { MCP_STATUS_TIMING, type McpStatusClock } from '../src/agents/claude/mcp-status.ts';
import { createLogger } from '../src/log.ts';
import { FakeSdk } from './support/fake-sdk.ts';

const COORDINATOR = { name: 'coordinator', url: 'http://127.0.0.1:4620/mcp/coordinator' };
const { limitMs, pollMs } = MCP_STATUS_TIMING;

/** Timers fire only through next(): the test decides when time moves. */
class FakeClock implements McpStatusClock {
  private at = 0;
  private readonly timers: { due: number; fire: () => void }[] = [];
  now() {
    return this.at;
  }
  sleep(ms: number, signal?: AbortSignal) {
    return new Promise<void>((resolve) => {
      const timer = { due: this.at + ms, fire: resolve };
      this.timers.push(timer);
      signal?.addEventListener(
        'abort',
        () => {
          this.drop(timer);
          resolve();
        },
        { once: true },
      );
    });
  }
  /** Moves time to the next timer and fires every timer due by then; false when there is none. */
  next(): boolean {
    if (this.timers.length === 0) return false;
    this.at = Math.max(this.at, Math.min(...this.timers.map((timer) => timer.due)));
    for (const timer of this.timers.filter((timer) => timer.due <= this.at)) {
      this.drop(timer);
      timer.fire();
    }
    return true;
  }
  get pending() {
    return this.timers.length;
  }
  private drop(timer: { due: number; fire: () => void }) {
    const at = this.timers.indexOf(timer);
    if (at >= 0) this.timers.splice(at, 1);
  }
}

/** Lets every promise chain run (no timers are involved), then nothing else can happen but time. */
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Runs the promise to its end, moving the clock only when nothing else is left to happen. */
async function settle<T>(clock: FakeClock, promise: Promise<T>): Promise<T> {
  let done = false;
  promise.then(
    () => (done = true),
    () => (done = true),
  );
  for (;;) {
    await flush();
    if (done) return promise;
    if (!clock.next()) throw new Error('stuck: waiting for something that is not on the clock');
  }
}

function server(name: string, status: McpServerStatus['status']): McpServerStatus {
  // What the SDK gives besides name and status is not passed on.
  return {
    name,
    status,
    serverInfo: { name, version: '1.0.0' },
    scope: 'dynamic',
    tools: [{ name: 'status_read' }],
  } as McpServerStatus;
}

function setup(answers: McpServerStatus[][]) {
  const sdk = new FakeSdk();
  sdk.mcpStatus = answers;
  const clock = new FakeClock();
  const events: DriverEvent[] = [];
  /** When on the clock session.started was reported. */
  let startedAt: number | undefined;
  const driver = new SdkDriver(
    () => process.execPath,
    createLogger('error'),
    'test',
    sdk.factory,
    undefined,
    undefined,
    undefined,
    clock,
  );
  const options = (extra: Partial<OpenOptions> = {}): OpenOptions => ({
    permissions: 'full',
    cwd: tmpdir(),
    planMode: false,
    ...extra,
  });
  const started = () =>
    events.find((event) => event.type === 'started') as Extract<DriverEvent, { type: 'started' }> | undefined;
  const onEvent = (event: DriverEvent) => {
    if (event.type === 'started') startedAt = clock.now();
    events.push(event);
  };
  return { sdk, clock, driver, events, options, started, onEvent, startedAt: () => startedAt };
}

describe('session.started mcpServers (v23)', () => {
  test('a session without mcpServers does not ask: session.started is as before', async () => {
    const { sdk, clock, driver, options, started, onEvent } = setup([[server('shadcn', 'connected')]]);
    const session = await settle(clock, driver.create(options(), onEvent));
    try {
      expect(sdk.statusCalls).toBe(0);
      expect(started()).toBeDefined();
      expect('mcpServers' in started()!).toBe(false);
    } finally {
      await session.stop();
    }
  });

  test('a session with mcpServers asks once when every server has a result; name and status only, the user’s own servers too', async () => {
    const { sdk, clock, driver, options, started, onEvent } = setup([
      [server('coordinator', 'connected'), server('shadcn', 'failed')],
    ]);
    const session = await settle(clock, driver.create(options({ mcpServers: [COORDINATOR] }), onEvent));
    try {
      expect(sdk.statusCalls).toBe(1);
      expect(clock.now()).toBe(0);
      expect(clock.pending).toBe(0);
      expect(started()?.mcpServers).toEqual([
        { name: 'coordinator', status: 'connected' },
        { name: 'shadcn', status: 'failed' },
      ]);
    } finally {
      await session.stop();
    }
  });

  test('pending: asks again until the session’s server has a result; what claude said meanwhile comes after session.started', async () => {
    const { sdk, clock, driver, options, events, started, onEvent } = setup([
      [server('coordinator', 'pending')],
      [server('coordinator', 'pending')],
      [server('coordinator', 'failed')],
    ]);
    sdk.early = [{ type: 'system', subtype: 'hook_response', session_id: 'native' } as unknown as SDKMessage];
    const session = await settle(clock, driver.create(options({ mcpServers: [COORDINATOR] }), onEvent));
    try {
      expect(sdk.statusCalls).toBe(3);
      expect(clock.now()).toBe(2 * pollMs);
      expect(started()?.mcpServers).toEqual([{ name: 'coordinator', status: 'failed' }]);
      expect(events[0]?.type).toBe('started');
    } finally {
      await session.stop();
    }
  });

  test('pending all along: every lookup is before the 5 s; then pending is reported as it is', async () => {
    const { sdk, clock, driver, options, started, onEvent, startedAt } = setup([[server('coordinator', 'pending')]]);
    const asked: number[] = [];
    sdk.statusLatency = async () => void asked.push(clock.now());
    const session = await settle(clock, driver.create(options({ mcpServers: [COORDINATOR] }), onEvent));
    try {
      expect(limitMs).toBe(5_000);
      expect(startedAt()).toBe(limitMs);
      expect(asked).toEqual(Array.from({ length: limitMs / pollMs }, (_, n) => n * pollMs));
      expect(started()?.mcpServers).toEqual([{ name: 'coordinator', status: 'pending' }]);
      expect(clock.pending).toBe(0);
    } finally {
      await session.stop();
    }
  });

  test('a pending server of the user’s own is not waited for', async () => {
    const { sdk, clock, driver, options, started, onEvent } = setup([
      [server('coordinator', 'connected'), server('context7', 'pending')],
    ]);
    const session = await settle(clock, driver.create(options({ mcpServers: [COORDINATOR] }), onEvent));
    try {
      expect(sdk.statusCalls).toBe(1);
      expect(clock.now()).toBe(0);
      expect(started()?.mcpServers).toEqual([
        { name: 'coordinator', status: 'connected' },
        { name: 'context7', status: 'pending' },
      ]);
    } finally {
      await session.stop();
    }
  });

  test('a resumed start asks too', async () => {
    const { sdk, clock, driver, options, started, onEvent } = setup([[server('coordinator', 'connected')]]);
    const session = await settle(
      clock,
      driver.resume({ agent: 'claude', agentSessionId: 'native-1' }, options({ mcpServers: [COORDINATOR] }), onEvent),
    );
    try {
      expect(sdk.statusCalls).toBe(1);
      expect(started()).toMatchObject({
        agentSessionId: 'native-1',
        mcpServers: [{ name: 'coordinator', status: 'connected' }],
      });
    } finally {
      await session.stop();
    }
  });

  test('cancelled while waiting: the start fails and the asking stops', async () => {
    const abort = new AbortController();
    const { sdk, clock, driver, options, started, onEvent } = setup([[server('coordinator', 'pending')]]);
    sdk.statusLatency = async (call) => {
      if (call === 2) abort.abort();
    };
    const error = await settle(
      clock,
      driver.create(options({ mcpServers: [COORDINATOR], signal: abort.signal }), onEvent),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DriverStartError);
    expect(sdk.statusCalls).toBe(2);
    expect(started()).toBeUndefined();
  });

  test('the status lookup fails: the start fails, it is not reported without the field', async () => {
    const { sdk, clock, driver, options, started, onEvent } = setup([]);
    sdk.failStatus = true;
    const error = await settle(clock, driver.create(options({ mcpServers: [COORDINATOR] }), onEvent)).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(DriverStartError);
    expect((error as DriverStartError).message).toContain('MCP servers');
    expect(started()).toBeUndefined();
  });
});

describe('the 5 s bound holds a slow lookup too (R12)', () => {
  test('a lookup that takes 8 s: pending, as it was at 5 s, is reported at 5 s; the late answer changes nothing', async () => {
    const { sdk, clock, driver, options, events, started, onEvent, startedAt } = setup([
      [server('coordinator', 'pending')],
      [server('coordinator', 'connected')],
    ]);
    sdk.statusLatency = (call) => (call === 2 ? clock.sleep(8_000) : Promise.resolve());
    const session = await settle(clock, driver.create(options({ mcpServers: [COORDINATOR] }), onEvent));
    try {
      expect(startedAt()).toBe(limitMs);
      expect(started()?.mcpServers).toEqual([{ name: 'coordinator', status: 'pending' }]);
      const reported = events.length;
      expect(clock.pending).toBe(1); // only the fake SDK's own 8 s
      clock.next();
      await flush();
      expect(sdk.statusCalls).toBe(2);
      expect(events.length).toBe(reported);
    } finally {
      await session.stop();
    }
  });

  test('a lookup that never answers: pending is reported at 5 s all the same', async () => {
    const { sdk, clock, driver, options, started, onEvent, startedAt } = setup([[server('coordinator', 'pending')]]);
    sdk.statusLatency = (call) => (call === 2 ? new Promise<void>(() => {}) : Promise.resolve());
    const session = await settle(clock, driver.create(options({ mcpServers: [COORDINATOR] }), onEvent));
    try {
      expect(startedAt()).toBe(limitMs);
      expect(started()?.mcpServers).toEqual([{ name: 'coordinator', status: 'pending' }]);
      expect(clock.pending).toBe(0);
    } finally {
      await session.stop();
    }
  });

  test('a lookup that fails after the 5 s: dropped, nothing unhandled', async () => {
    const { sdk, clock, driver, options, started, onEvent, startedAt } = setup([[server('coordinator', 'pending')]]);
    sdk.statusLatency = async (call) => {
      if (call !== 2) return;
      await clock.sleep(8_000);
      throw new Error('late failure');
    };
    const unhandled: unknown[] = [];
    const record = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', record);
    try {
      const session = await settle(clock, driver.create(options({ mcpServers: [COORDINATOR] }), onEvent));
      expect(startedAt()).toBe(limitMs);
      expect(started()?.mcpServers).toEqual([{ name: 'coordinator', status: 'pending' }]);
      clock.next();
      await flush();
      await flush();
      expect(unhandled).toEqual([]);
      await session.stop();
    } finally {
      process.off('unhandledRejection', record);
    }
  });

  test('the first lookup gives nothing within 5 s: the start fails at 5 s, there is no status to report', async () => {
    const { sdk, clock, driver, options, started, onEvent } = setup([[server('coordinator', 'connected')]]);
    sdk.statusLatency = () => new Promise<void>(() => {});
    const error = await settle(clock, driver.create(options({ mcpServers: [COORDINATOR] }), onEvent)).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(DriverStartError);
    expect((error as DriverStartError).message).toContain('MCP servers');
    expect(clock.now()).toBe(limitMs);
    expect(started()).toBeUndefined();
  });
});

describe('a cancel that comes with the answer (R13)', () => {
  test.each([
    ['the status answer', true],
    ['the end of initialization, without MCP servers', false],
  ])('%s and the cancel in the same turn: no session.started, the start fails', async (_, withMcp) => {
    const abort = new AbortController();
    const { sdk, driver, options, started, onEvent } = setup([[server('coordinator', 'connected')]]);
    const answer = Promise.withResolvers<void>();
    if (withMcp) sdk.statusLatency = () => answer.promise;
    else sdk.automaticReady = false;
    const opening = driver
      .create(options({ ...(withMcp && { mcpServers: [COORDINATOR] }), signal: abort.signal }), onEvent)
      .catch((e: unknown) => e);
    await flush();
    expect(sdk.statusCalls).toBe(withMcp ? 1 : 0);
    // The answer arrives, and in the same turn the start is cancelled (deadline, shutdown).
    if (withMcp) answer.resolve();
    else sdk.initialization.resolve();
    abort.abort();
    const error = await opening;
    expect(error).toBeInstanceOf(DriverStartError);
    expect(started()).toBeUndefined();
  });
});
