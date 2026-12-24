import fc from 'fast-check';
import { describe, expect, it } from '@vibench/test-kit';
import { claude, codex, type NativeEvent } from '../src/testing.ts';
import { eventsOf, stopSession } from './support/flow.ts';
import { DEVICE, openSession, rig, sendInput, type Rig } from './support/host.ts';
import { ProxyWorld } from './support/proxy.ts';

// Codex trying its request to the model again (kb/plans/2026-12-22-codex-reconnect/index.md): the session says so and
// since when, until the model answers or the turn is over. The notifications are those codex 0.179.0 sent with its
// connection refused, its workspace routing hanging and its model overloaded, down to the fields that are read.

const THREAD = 'codex-thread';
const TURN = 'turn-1';
const START = Date.parse('2026-12-01T10:00:00.000Z');

const note = (method: string, params: Record<string, unknown> = {}): NativeEvent => ({
  name: 'session.message',
  payload: { message: { method, params: { threadId: THREAD, turnId: TURN, ...params } } },
});
const NOT_REACHED = { responseStreamDisconnected: { httpStatusCode: null } };
const retry = (message: string, codexErrorInfo: unknown = NOT_REACHED, params = {}): NativeEvent =>
  note('error', { error: { message, codexErrorInfo, additionalDetails: null }, willRetry: true, ...params });
const item = (type: string, method = 'item/started'): NativeEvent => note(method, { item: { type, id: `i-${type}` } });
const waiting = 'Reconnecting... waiting for network';
const polled = note('item/commandExecution/terminalInteraction', { itemId: 'i-commandExecution', stdin: '' });
const usage = note('thread/tokenUsage/updated', {
  tokenUsage: { last: { totalTokens: 100, inputTokens: 90, outputTokens: 10 }, modelContextWindow: 1000 },
});
const request: NativeEvent = {
  name: 'session.request',
  payload: { requestId: 'r1', name: 'item/tool/requestUserInput', input: { threadId: THREAD, questions: [] } },
} as NativeEvent;

/** A Codex session with a turn under way. */
async function inTurn(options: Parameters<typeof openSession>[1] = {}): Promise<{ r: Rig; id: string }> {
  const r = await rig();
  const id = openSession(r, { agent: 'codex', observeGit: false, ...options });
  await r.settle();
  r.runner.device(DEVICE).emit(id, codex.started());
  await r.settle();
  sendInput(r, id, 'go');
  await r.settle();
  await emit(r, id, codex.turnStarted());
  return { r, id };
}

/** at: how long after the rig's start the event comes. */
async function emit(r: Rig, id: string, event: NativeEvent, at?: number): Promise<void> {
  if (at !== undefined) await r.tick(START + at - r.clock.at);
  r.runner.device(DEVICE).emit(id, event);
  await r.settle();
}

const retrying = (r: Rig, id: string) => r.sessions.get(id)?.retrying;
const since = (at: number) => new Date(START + at).toISOString();

describe('retrying', () => {
  it('the connection refused, then waiting for the network without a count, then back', async () => {
    const { r, id } = await inTurn();
    expect(retrying(r, id)).toBeNull();
    const said = { cause: 'unreachable', since: since(5937) };
    for (const [at, words] of [
      [5937, 'Reconnecting... 2/5'],
      [6976, 'Reconnecting... 3/5'],
      [10928, 'Reconnecting... 5/5'],
    ] as const) {
      await emit(r, id, retry(words), at);
      expect(retrying(r, id)).toEqual(said);
    }
    await emit(r, id, note('warning', { message: 'Falling back from WebSockets to HTTPS transport.' }), 15307);
    for (const at of [18403, 26513, 39501, 62341]) await emit(r, id, retry(waiting), at);
    expect(retrying(r, id)).toEqual(said);
    // Still at work, and to be interrupted: only the words change.
    expect(r.sessions.get(id)).toMatchObject({ working: true, inTurn: true, interruptible: true });
    await emit(r, id, item('agentMessage'), 90700);
    expect(retrying(r, id)).toBeNull();
    await emit(r, id, codex.turnCompleted(), 90838);
    expect(retrying(r, id)).toBeNull();
    // Nothing of it stays on the timeline.
    expect(r.sessions.items(id, {}).items.map((entry) => entry.kind)).toEqual([
      'session_started',
      'user_message',
      'turn_end',
    ]);
  });

  it('a first report without a count says it as well', async () => {
    const { r, id } = await inTurn();
    await emit(r, id, retry(waiting), 3000);
    expect(retrying(r, id)).toEqual({ cause: 'unreachable', since: since(3000) });
  });

  it('the routing never answers: the counts start over, the time does not, and the turn fails', async () => {
    const { r, id } = await inTurn();
    for (const [at, count] of [
      [46265, 2],
      [94135, 5],
      [127135, 1],
      [190174, 5],
    ] as const)
      await emit(r, id, retry(`Reconnecting... ${count}/5`), at);
    expect(retrying(r, id)).toEqual({ cause: 'unreachable', since: since(46265) });
    const error = { message: 'workspace routing discovery timed out', codexErrorInfo: 'other' };
    await emit(r, id, note('error', { error, willRetry: false }), 208284);
    await emit(r, id, codex.turnCompleted(THREAD, TURN, 'failed', error.message), 208285);
    expect(retrying(r, id)).toBeNull();
    expect(eventsOf(r, 'turn_ended')).toMatchObject([{ outcome: 'error' }]);
  });

  it('the model overloaded is not the network, and polling a command is its first answer', async () => {
    const { r, id } = await inTurn();
    await emit(r, id, item('commandExecution'), 1000);
    await emit(r, id, retry('Selected model is at capacity.', 'serverOverloaded'), 2000);
    expect(retrying(r, id)).toEqual({ cause: 'overloaded', since: since(2000) });
    // The command it had started ends meanwhile: no word of the model's.
    await emit(r, id, item('commandExecution', 'item/completed'), 3000);
    expect(retrying(r, id)).toEqual({ cause: 'overloaded', since: since(2000) });
    await emit(r, id, polled, 13_000);
    expect(retrying(r, id)).toBeNull();
  });

  it('an error ChatGPT answered with is neither; another cause goes on with the same time', async () => {
    const { r, id } = await inTurn();
    const answered = { responseStreamConnectionFailed: { httpStatusCode: 502 } };
    for (const [info, cause] of [
      [answered, 'error'],
      [NOT_REACHED, 'unreachable'],
      [{ httpConnectionFailed: { httpStatusCode: null } }, 'unreachable'],
      ['internalServerError', 'error'],
      [{ activeTurnNotSteerable: { turnKind: 'review' } }, 'error'],
      [null, 'error'],
      ['serverOverloaded', 'overloaded'],
    ] as const) {
      await emit(r, id, retry('Reconnecting... 1/5', info), Math.max(r.clock.at - START, 1000));
      expect(retrying(r, id)).toEqual({ cause, since: since(1000) });
    }
  });

  it('interrupted by its user', async () => {
    const { r, id } = await inTurn();
    await emit(r, id, retry(waiting));
    r.db.transaction((tx) => r.sessions.interrupt(tx, id));
    await r.settle();
    await emit(r, id, codex.turnCompleted(THREAD, TURN, 'interrupted'));
    expect(retrying(r, id)).toBeNull();
    expect(eventsOf(r, 'turn_ended')).toMatchObject([{ outcome: 'interrupted' }]);
    // One that comes after its turn is over says nothing.
    await emit(r, id, retry(waiting));
    expect(retrying(r, id)).toBeNull();
  });

  it('stopped, or its process gone', async () => {
    for (const [end, stop] of [
      ['stopped', true],
      ['lost', false],
      ['exited', false],
    ] as const) {
      const { r, id } = await inTurn();
      await emit(r, id, retry(waiting));
      if (stop) stopSession(r, id);
      await r.settle();
      await emit(r, id, claude.ended(end));
      expect(r.sessions.get(id)).toMatchObject({ status: 'ended', retrying: null });
      await emit(r, id, retry(waiting));
      expect(retrying(r, id)).toBeNull();
    }
  });

  it('is kept over a restart of what reads it, and goes when the model answers after', async () => {
    const { r, id } = await inTurn();
    await emit(r, id, retry(waiting), 4000);
    r.restart();
    await r.settle();
    expect(retrying(r, id)).toEqual({ cause: 'unreachable', since: since(4000) });
    await emit(r, id, item('reasoning'), 9000);
    expect(retrying(r, id)).toBeNull();
  });

  it('only of the session’s own thread', async () => {
    const { r, id } = await inTurn();
    await emit(r, id, retry(waiting, NOT_REACHED, { threadId: 'child' }));
    expect(retrying(r, id)).toBeNull();
    await emit(r, id, retry(waiting));
    await emit(r, id, note('item/started', { threadId: 'child', item: { type: 'reasoning', id: 'c1' } }));
    expect(retrying(r, id)).toMatchObject({ cause: 'unreachable' });
  });
});

it('the server reads the same, over its own restart, and nothing once the device lost the process', async () => {
  const w = await ProxyWorld.create();
  w.connect();
  await w.settle();
  const id = w.open({ agent: 'codex' });
  await w.settle();
  w.emit(id, [codex.started(), codex.turnStarted(), retry(waiting)]);
  await w.settle();
  const said = w.proxy.get(id)?.retrying;
  expect(said).toMatchObject({ cause: 'unreachable' });
  w.restartServer();
  await w.settle();
  expect(w.proxy.get(id)?.retrying).toEqual(said);
  w.restartDevice();
  await w.settle();
  expect(w.proxy.get(id)).toMatchObject({ inTurn: false, retrying: null });
});

// Whatever comes in whatever order: the session is retrying when a turn is open and the last word on it was a retry,
// since the first retry after the last answer.
const RETRIES = [
  retry('Reconnecting... 2/5'),
  retry(waiting),
  retry('at capacity', 'serverOverloaded'),
  retry('bad gateway', { responseStreamConnectionFailed: { httpStatusCode: 502 } }),
];
const ANSWERS = [item('reasoning'), item('commandExecution'), item('agentMessage'), polled, usage, request];
const SILENT = [
  item('userMessage'),
  item('commandExecution', 'item/completed'),
  item('userMessage', 'item/completed'),
  note('warning', { message: 'x' }),
  note('thread/status/changed', { status: { type: 'active' } }),
  note('account/updated', { authMode: 'chatgpt' }),
  note('error', { error: { message: 'x', codexErrorInfo: 'other' }, willRetry: false }),
  note('error', { error: { message: 'x', codexErrorInfo: NOT_REACHED } }),
];
const step = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom(...RETRIES).map((event) => ({ is: 'retry' as const, event })) },
  { weight: 2, arbitrary: fc.constantFrom(...ANSWERS).map((event) => ({ is: 'answer' as const, event })) },
  { weight: 3, arbitrary: fc.constantFrom(...SILENT).map((event) => ({ is: 'silent' as const, event })) },
  { weight: 1, arbitrary: fc.constant({ is: 'start' as const, event: codex.turnStarted() }) },
  {
    weight: 1,
    arbitrary: fc
      .constantFrom('completed' as const, 'failed' as const, 'interrupted' as const)
      .map((status) => ({ is: 'end' as const, event: codex.turnCompleted(THREAD, TURN, status) })),
  },
);

const explore = Number(process.env.VIBENCH_PROPERTY_RUNS);
const options = explore > 0 ? { numRuns: explore } : { seed: 20261222, numRuns: 6 };
// Six draws a test: all sixty in one go past its five seconds on a busy machine.
const firsts = Array.from({ length: 10 }, (_, nth) => nth * 6);

it.each(firsts)('from draw %i: is said exactly while a turn is open and a retry was the last word', async (from) => {
  await fc.assert(
    fc.asyncProperty(fc.array(step, { maxLength: 14 }), async (steps) => {
      const { r, id } = await inTurn();
      let open = true;
      let first: string | null = null;
      for (const { is, event } of steps) {
        await emit(r, id, event, r.clock.at - START + 1000);
        if (is === 'start') open = true;
        if (is === 'end') open = false;
        if (is === 'retry' && open) first ??= r.clock.now().toISOString();
        else if (is !== 'silent' && is !== 'retry') first = null;
        expect(retrying(r, id)?.since ?? null).toBe(first);
      }
    }),
    // A path of one number starts at that draw of the seed's.
    { ...options, path: String(from) },
  );
});
