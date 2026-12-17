import { asc, eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from '@vibench/test-kit';
import { openRow } from '../src/control.ts';
import { SessionsError } from '../src/host.ts';
import { asApplied, asSecrets, asSync } from '../src/device/schema.ts';
import { asSessions } from '../src/schema.ts';
import { asCommands, asReplicaItems, asReplicaOutbox, asReplicaSessions, asReplicaSync } from '../src/remote/schema.ts';
import { claude } from '../src/testing.ts';
import type { RequestReply, SessionChange, SessionsEvent } from '../src/types.ts';
import { deviceDb } from './support/db.ts';
import { QUESTION_INPUT, reply, request } from './support/requests.ts';
import { copyOf, DEVICE, OWNER, ProxyWorld, removeCopies } from './support/proxy.ts';

// The proxy's phase 6 commands and cancel_request (issue-on-sessions.md step A6「验」): answer, compact, release, configure,
// add_request and forget written to as_commands; every place the proxy tells commands apart by kind; the entry
// that stops them for a dead or legacy session; pendingInputs and what became of a command; the policy the server
// asked for, checked after a whole push (I34).

afterAll(removeCopies);

const PLAN = { kind: 'plan' as const, native: false, via: 'reporter' as const, plan: { plan: '1. change' } };
const TASKS = { timeoutMs: 1_200_000, message: { text: 'tasks ran too long', origin: 'background_timeout' } };

async function world(): Promise<ProxyWorld> {
  const w = await ProxyWorld.create();
  w.connect();
  await w.settle();
  return w;
}

/** An Issue's kind of session (asks about its requests, writes its own lines), past a first turn. */
async function running(w: ProxyWorld): Promise<string> {
  const id = w.server.db.transaction((tx) =>
    w.proxy.open(tx, {
      owner: OWNER,
      deviceId: DEVICE,
      cwd: '/tmp/work',
      agent: 'claude',
      launch: { requests: 'ask', mcpServers: [{ name: 'coordinator', path: '/mcp/coordinator' }] },
      policy: { statusItems: true },
    }),
  );
  await w.settle();
  w.started(id);
  w.emit(id, claude.turn({ reply: 'ready' }));
  await w.tick(5_000);
  return id;
}

/** claude asks a question, its tool call before it. */
async function ask(w: ProxyWorld, sessionId: string, requestId: string): Promise<void> {
  w.emit(sessionId, [
    claude.toolCall(`tu_${requestId}`, 'AskUserQuestion', QUESTION_INPUT),
    request(requestId, 'AskUserQuestion', QUESTION_INPUT, `tu_${requestId}`),
  ]);
  await w.settle();
}

const answer = (w: ProxyWorld, sessionId: string, requestId: string, given: RequestReply = reply({ answers: {} })) =>
  w.server.db.transaction((tx) => w.proxy.answer(tx, sessionId, requestId, given));
const compact = (w: ProxyWorld, sessionId: string) => w.server.db.transaction((tx) => w.proxy.compact(tx, sessionId));
const release = (w: ProxyWorld, sessionId: string) => w.server.db.transaction((tx) => w.proxy.release(tx, sessionId));
const configure = (w: ProxyWorld, sessionId: string, patch: Parameters<ProxyWorld['proxy']['configure']>[2]) =>
  w.server.db.transaction((tx) => w.proxy.configure(tx, sessionId, patch));
const addRequest = (w: ProxyWorld, sessionId: string, requestId: string) =>
  w.server.db.transaction((tx) => w.proxy.addRequest(tx, sessionId, { requestId, request: PLAN as never }));
const forget = (w: ProxyWorld, sessionId: string) => w.server.db.transaction((tx) => w.proxy.forget(tx, sessionId));

const of = <K extends SessionsEvent['kind']>(events: SessionsEvent[], kind: K) =>
  events.filter((event): event is Extract<SessionsEvent, { kind: K }> => event.kind === kind);
const sentTo = (w: ProxyWorld, name: string, sessionId: string) =>
  w.commands.filter((command) => command.name === name && command.payload.sessionId === sessionId);
const requestItem = (w: ProxyWorld, sessionId: string, requestId: string) =>
  w.server.db
    .select()
    .from(asReplicaItems)
    .where(eq(asReplicaItems.sessionId, sessionId))
    .all()
    .find((item) => item.kind === 'request' && item.requestId === requestId)!;

function codeOf(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    if (error instanceof SessionsError) return error.code;
    throw error;
  }
  return undefined;
}

/** The changes the screens are told of. */
function changes(w: ProxyWorld): SessionChange[] {
  const seen: SessionChange[] = [];
  w.proxy.onChange((change) => seen.push(change));
  return seen;
}

describe('the requests reach the server', () => {
  it('a question: its request event is taken, its item in the replica; the answer goes and the agent gets it', async () => {
    const w = await world();
    const id = await running(w);
    await ask(w, id, 'req-q');
    expect(w.rejected).toEqual([]);
    expect(of(w.taken(), 'request').map((event) => event.request)).toEqual(['req-q']);
    expect(requestItem(w, id, 'req-q').data).toMatchObject({ state: 'pending' });
    const given = reply({ answers: { 'Which colour?': 'Red' } });
    expect(answer(w, id, 'req-q', given)).toBe(given.inputId);
    await w.settle();
    expect(sentTo(w, 'sessions.answer', id)).toHaveLength(1);
    expect(w.device.runner.of('answer', id)).toHaveLength(1);
    expect(requestItem(w, id, 'req-q').data).toMatchObject({ state: 'answered' });
    // The same answer again: nothing more.
    answer(w, id, 'req-q', given);
    await w.settle();
    expect(w.commandRows(id).filter((command) => command.kind === 'answer')).toHaveLength(1);
  });

  it("add_request: the Reporter's plan on the session's timeline, once", async () => {
    const w = await world();
    const id = await running(w);
    addRequest(w, id, 'plan-1');
    addRequest(w, id, 'plan-1');
    await w.settle();
    expect(w.commandRows(id).filter((command) => command.kind === 'add_request')).toHaveLength(1);
    expect(requestItem(w, id, 'plan-1').data).toMatchObject({ state: 'pending', request: { kind: 'plan' } });
  });
});

describe('the entry: a dead session, one from before (问题 3)', () => {
  async function unreachable(w: ProxyWorld): Promise<{ legacy: string; lost: string }> {
    const now = w.clock.now().toISOString();
    w.server.db.transaction((tx) => {
      tx.insert(asReplicaSessions)
        .values({
          ...openRow({ owner: OWNER, deviceId: DEVICE, cwd: '/tmp/work', agent: 'claude' }, 'as_legacy', now),
          status: 'ended',
          endReason: 'lost',
          endedAt: now,
        })
        .run();
      tx.insert(asReplicaSync).values({ sessionId: 'as_legacy', deviceId: DEVICE, origin: 'legacy' }).run();
    });
    const lost = await running(w);
    w.restartDevice(await deviceDb());
    await w.tick(1_000);
    expect(w.syncRow(lost)).toMatchObject({ lost: true, dead: true });
    return { legacy: 'as_legacy', lost };
  }

  it('answer, compact and add_request throw session_dead, release and configure do nothing: no row, nothing sent', async () => {
    const w = await world();
    const sessions = await unreachable(w);
    for (const id of Object.values(sessions)) {
      const rows = w.commandRows(id).length;
      expect(codeOf(() => answer(w, id, 'req-q'))).toBe('session_dead');
      expect(codeOf(() => compact(w, id))).toBe('session_dead');
      expect(codeOf(() => addRequest(w, id, 'plan-1'))).toBe('session_dead');
      expect(codeOf(() => release(w, id))).toBeUndefined();
      expect(codeOf(() => configure(w, id, { afterHalt: 'wait', quota: 'manual' }))).toBeUndefined();
      expect(w.commandRows(id)).toHaveLength(rows);
    }
    // The pump does not spin: the clock goes on, nothing goes to the device.
    const sent = w.commands.length;
    await w.tick(60_000);
    await w.tick(60_000);
    expect(w.commands).toHaveLength(sent);
  });

  it("the device lost an Issue's session: dead, its user gets one ended and one recovery_failed not retryable", async () => {
    const w = await world();
    const id = await running(w);
    w.restartDevice(await deviceDb());
    await w.tick(1_000);
    w.disconnect();
    w.connect();
    await w.tick(1_000);
    expect(w.proxy.get(id)).toMatchObject({ status: 'ended', dead: true });
    const events = w.taken().filter((event) => event.sessionId === id);
    expect(of(events, 'ended').filter((event) => event.reason === 'lost')).toHaveLength(1);
    expect(of(events, 'recovery_failed')).toEqual([expect.objectContaining({ retryable: false })]);
  });
});

describe('the last word (lastWord: an answer and a compaction count as an input does)', () => {
  /** claude asks to leave plan mode; the device goes away; the user stops the session, then answers the plan. */
  async function stoppedThenAnswered(w: ProxyWorld): Promise<{ id: string; store: ReturnType<typeof copyOf> }> {
    const id = await running(w);
    w.emit(id, [
      claude.toolCall('tu_plan', 'ExitPlanMode', { plan: '1. change' }),
      request('req-plan', 'ExitPlanMode', { plan: '1. change' }, 'tu_plan'),
    ]);
    await w.tick(1_000);
    const store = copyOf(w.store);
    w.disconnect();
    w.stop(id);
    expect(w.proxy.get(id)?.stopRequested).toBe(true);
    // The plan the stop leaves waiting, detached, answered with words: they bring the session back.
    answer(w, id, 'req-plan', reply(null, { message: { text: 'go on', origin: 'plan_feedback', interrupt: false } }));
    return { id, store };
  }

  it('stopped, then a plan answered while the device is away: read as not stopping any more', async () => {
    const w = await world();
    const { id } = await stoppedThenAnswered(w);
    expect(w.proxy.get(id)?.stopRequested).toBe(false);
    w.connect();
    await w.settle();
    expect(w.device.runner.of('stop', id)).toHaveLength(1);
    w.emit(id, [claude.ended('stopped')]);
    await w.settle();
    expect(w.device.runner.of('start', id)).toHaveLength(2);
  });

  it('stopped, then a plan answered: the session came back; the reconciliation of a reconnection does not stop it again', async () => {
    const w = await world();
    const { id } = await stoppedThenAnswered(w);
    w.connect();
    await w.settle();
    w.emit(id, [claude.ended('stopped')]);
    await w.settle();
    w.started(id);
    await w.tick(1_000);
    expect(w.proxy.get(id)).toMatchObject({ status: 'running', stopRequested: false });
    w.disconnect();
    w.connect();
    await w.tick(1_000);
    expect(w.commandRows(id).filter((command) => command.kind === 'stop')).toHaveLength(1);
    expect(w.device.runner.of('stop', id)).toHaveLength(1);
    expect(w.proxy.get(id)).toMatchObject({ status: 'running', stopRequested: false });
  });

  it('stopped, then a plan answered and the store gone back to before both: the answer lost, the stop is the last word again', async () => {
    const w = await world();
    const { id, store } = await stoppedThenAnswered(w);
    w.connect();
    await w.settle();
    w.emit(id, [claude.ended('stopped')]);
    await w.settle();
    w.restartDevice(store);
    await w.tick(1_000);
    expect(w.proxy.command(id, w.commandRows(id).find((c) => c.kind === 'answer')!.key)).toMatchObject({
      state: 'failed',
      error: { code: 'lost_on_device' },
    });
    expect(w.commandRows(id).filter((command) => command.kind === 'stop')).toHaveLength(2);
  });

  it('a stop then a compaction while the device is away: the compaction is the last word, read as not stopping', async () => {
    const w = await world();
    const id = await running(w);
    w.disconnect();
    w.stop(id);
    expect(w.proxy.get(id)?.stopRequested).toBe(true);
    compact(w, id);
    expect(w.proxy.get(id)?.stopRequested).toBe(false);
    // The device refuses it after the stop (a session to stop does not compact): the stop is the last word again.
    w.connect();
    await w.settle();
    expect(w.proxy.lastCommand(id, 'compact')).toMatchObject({ state: 'failed', error: { code: 'session_not_idle' } });
    expect(w.proxy.get(id)?.stopRequested).toBe(true);
  });

  it('stopped, then a compaction: the device refuses it (a stopped session does not compact), the session stays stopped', async () => {
    const w = await world();
    const id = await running(w);
    w.stop(id);
    await w.settle();
    w.emit(id, [claude.ended('stopped')]);
    await w.tick(1_000);
    compact(w, id);
    await w.settle();
    expect(w.proxy.lastCommand(id, 'compact')).toMatchObject({ state: 'failed', error: { code: 'session_not_idle' } });
    w.disconnect();
    w.connect();
    await w.tick(1_000);
    expect(w.commandRows(id).filter((command) => command.kind === 'stop')).toHaveLength(1);
    expect(w.proxy.get(id)).toMatchObject({ status: 'ended', stopRequested: true });
  });
});

describe('sessions.cancel_request', () => {
  async function question() {
    const w = await world();
    const id = await running(w);
    await ask(w, id, 'req-q');
    const { inputId, native } = reply({ behavior: 'deny', message: 'cancel' });
    const cancel = () => w.server.db.transaction(tx => w.proxy.cancelRequest(tx, id, 'req-q', { inputId, native }));
    return { w, id, inputId, cancel };
  }

  it('a stop fails the unsent cancellation and updates the card', async () => {
    const { w, id, inputId, cancel } = await question();
    w.disconnect();
    const seen = changes(w);
    cancel();
    w.stop(id);
    await w.settle();
    expect(w.proxy.command(id, inputId)).toMatchObject({ state: 'failed', error: { code: 'session_ended' } });
    expect(seen.some(c => c.updated.includes(requestItem(w, id, 'req-q').id))).toBe(true);
    w.connect();
    await w.settle();
    expect(sentTo(w, 'sessions.cancel_request', id)).toEqual([]);
  });

  it('a refusal updates the pending card without failing an ordinary input', async () => {
    const { w, id, inputId, cancel } = await question();
    const code = 'request_delivery_unresolved';
    w.answerWith = name => name === 'sessions.cancel_request' ? { ok: false, error: { code, message: code } } : undefined;
    const seen = changes(w);
    cancel();
    await w.settle();
    expect(w.proxy.command(id, inputId)).toMatchObject({ state: 'failed', error: { code } });
    const item = requestItem(w, id, 'req-q');
    expect(item.data).toMatchObject({ state: 'pending' });
    expect(seen.some(c => c.updated.includes(item.id))).toBe(true);
    expect(of(w.taken(), 'input_failed')).toEqual([]);
  });

  it.each(['pending', 'closed'])('reconciliation recognises a %s cancellation without sending it twice', async state => {
    const { w, id, inputId, cancel } = await question();
    if (state === 'pending') w.device.runner.hold('answer');
    cancel();
    await w.settle();
    expect(requestItem(w, id, 'req-q').data).toMatchObject(state === 'pending'
      ? { state: 'pending', cancelInputId: inputId }
      : { state: 'cancelled', closedReason: 'user' });
    w.disconnect();
    w.connect();
    await w.settle();
    expect(w.commandRows(id).find(c => c.key === inputId)).toMatchObject({ state: 'done', confirmed: true });
    cancel();
    w.device.runner.pending('answer')[0]?.resolve();
    await w.settle();
    expect(sentTo(w, 'sessions.cancel_request', id)).toHaveLength(1);
    expect(w.device.runner.of('answer', id)).toHaveLength(1);
  });

  it('a full push rechecks a previously confirmed cancellation lost from the device', async () => {
    const { w, id, inputId, cancel } = await question();
    const store = copyOf(w.store);
    cancel();
    await w.settle();
    w.disconnect();
    w.connect();
    await w.settle();
    expect(w.commandRows(id).find(c => c.key === inputId)).toMatchObject({ state: 'done', confirmed: true });
    const server = copyOf(w.server);
    w.restartDevice(store);
    await w.tick(1_000);
    expect(w.proxy.command(id, inputId)).toMatchObject({ state: 'failed', error: { code: 'lost_on_device' } });
    // A normal batch clears the device rollback mark before the server rolls back too.
    const next = w.send(id, 'after');
    await w.tick(1_000);
    w.emit(id, claude.turn({ inputs: [next], reply: 'ok' }));
    await w.tick(5_000);
    w.restartServer(server);
    await w.tick(1_000);
    expect(w.proxy.command(id, inputId)).toMatchObject({ state: 'failed', error: { code: 'lost_on_device' } });
  });
});

describe('a stop cancels what was not sent', () => {
  it('device away: answer, compact and release in line fail with the stop (session_ended); back, it stays stopped', async () => {
    const w = await world();
    const id = await running(w);
    await ask(w, id, 'req-q');
    w.disconnect();
    const seen = changes(w);
    const given = reply({ answers: {} });
    answer(w, id, 'req-q', given);
    compact(w, id);
    release(w, id);
    w.stop(id);
    await w.settle();
    const error = { code: 'session_ended', message: 'the session has ended' };
    expect(
      w
        .commandRows(id)
        .filter((command) => ['answer', 'compact', 'release'].includes(command.kind))
        .map((command) => [command.kind, command.state, command.error]),
    ).toEqual([
      ['answer', 'failed', error],
      ['compact', 'failed', error],
      ['release', 'failed', error],
    ]);
    // The request's card is told: its answer is not on its way any more.
    expect(seen.some((change) => change.updated.includes(requestItem(w, id, 'req-q').id))).toBe(true);
    w.connect();
    await w.settle();
    w.emit(id, [claude.ended('stopped')]);
    await w.tick(5_000);
    expect(w.device.runner.of('start', id)).toHaveLength(1);
    expect(w.device.runner.of('answer', id)).toEqual([]);
    expect(w.device.runner.of('compact', id)).toEqual([]);
    expect(w.proxy.get(id)).toMatchObject({ status: 'ended', endReason: 'stopped' });
  });

  it('its open not sent either: the stop goes with the open, nothing in line brings the session up', async () => {
    const w = await world();
    w.disconnect();
    const id = w.server.db.transaction((tx) =>
      w.proxy.open(tx, {
        owner: OWNER,
        deviceId: DEVICE,
        cwd: '/tmp/work',
        agent: 'claude',
        launch: { requests: 'ask' },
      }),
    );
    compact(w, id);
    release(w, id);
    configure(w, id, { afterHalt: 'wait' });
    addRequest(w, id, 'plan-1');
    w.stop(id);
    expect(w.commandRows(id).map((command) => [command.kind, command.state])).toEqual([
      ['open', 'pending'],
      ['compact', 'failed'],
      ['release', 'failed'],
      ['configure', 'pending'],
      ['add_request', 'pending'],
    ]);
    w.connect();
    await w.tick(5_000);
    expect(w.device.runner.of('start', id)).toEqual([]);
    expect(w.proxy.get(id)).toMatchObject({ status: 'ended', endReason: 'stopped' });
    expect(requestItem(w, id, 'plan-1')).toBeDefined();
  });
});

describe('the wait goes with an answer as with a send', () => {
  it('not sent: the wait begins, is reported once, goes with the answer, and the device ends it', async () => {
    const w = await world();
    const id = await running(w);
    await ask(w, id, 'req-q');
    w.disconnect();
    const given = reply({ answers: {} });
    answer(w, id, 'req-q', given);
    await w.settle();
    expect(w.syncRow(id)?.offline).toMatchObject({ reported: false });
    await w.tick(31_000);
    await w.tick(31_000);
    const waits = of(w.taken(), 'waiting').filter((event) => event.sessionId === id);
    expect(waits).toEqual([expect.objectContaining({ wait: 'device_offline', inputs: [given.inputId] })]);
    w.connect();
    await w.tick(1_000);
    expect(sentTo(w, 'sessions.answer', id).at(-1)!.payload).toMatchObject({ wait: { waitSeq: waits[0]!.waitSeq } });
    expect(w.syncRow(id)?.offline).toBeNull();
    expect(of(w.taken(), 'resumed').filter((event) => event.sessionId === id)).toEqual([
      expect.objectContaining({ waitSeq: waits[0]!.waitSeq }),
    ]);
  });
});

describe('an answer the device refuses', () => {
  for (const code of ['session_compacting', 'request_delivery_unresolved'])
    it(`${code}: failed with the code, the request's item is told to the screens`, async () => {
      const w = await world();
      const id = await running(w);
      await ask(w, id, 'req-q');
      w.answerWith = (name) => (name === 'sessions.answer' ? { ok: false, error: { code, message: code } } : undefined);
      const seen = changes(w);
      const given = reply({ answers: {} });
      answer(w, id, 'req-q', given);
      await w.settle();
      expect(w.proxy.command(id, given.inputId)).toMatchObject({ kind: 'answer', state: 'failed', error: { code } });
      expect(seen.some((change) => change.updated.includes(requestItem(w, id, 'req-q').id))).toBe(true);
      expect(of(w.taken(), 'input_failed')).toEqual([]);
    });
});

describe('forget (I31)', () => {
  it('nothing of the session is left but its sessions.forget; answered, that goes too; the device detached it', async () => {
    const w = await world();
    const id = await running(w);
    w.device.runner.hold('stop');
    forget(w, id);
    const left = w.commandRows(id);
    expect(left.map((command) => [command.kind, command.state])).toEqual([['forget', 'pending']]);
    for (const table of [asReplicaSessions, asReplicaSync]) expect(w.server.db.select().from(table).all()).toEqual([]);
    expect(w.server.db.select().from(asReplicaItems).all()).toEqual([]);
    expect(w.server.db.select().from(asReplicaOutbox).where(eq(asReplicaOutbox.sessionId, id)).all()).toEqual([]);
    await w.settle();
    expect(sentTo(w, 'sessions.forget', id)).toHaveLength(1);
    expect(w.commandRows(id)).toEqual([]);
    expect(w.store.db.select().from(asSync).where(eq(asSync.sessionId, id)).get()).toMatchObject({ detached: true });
    expect(w.store.db.select().from(asSecrets).where(eq(asSecrets.sessionId, id)).all()).toEqual([]);
    // What the device still pushes of it is answered unknown; no row comes back, no event is taken.
    const taken = w.taken().length;
    w.device.runner.pending('stop')[0]?.resolve();
    w.emit(id, [claude.ended('stopped')]);
    await w.tick(1_000);
    expect(w.proxy.get(id)).toBeUndefined();
    expect(w.server.db.select().from(asReplicaSync).all()).toEqual([]);
    expect(w.taken()).toHaveLength(taken);
    expect(w.rejected).toEqual([]);
  });

  it('the device away: kept, sent once it is back, then gone', async () => {
    const w = await world();
    const id = await running(w);
    w.stop(id);
    await w.settle();
    w.emit(id, [claude.ended('stopped')]);
    await w.tick(5_000);
    w.disconnect();
    forget(w, id);
    await w.tick(60_000);
    expect(w.commandRows(id).map((command) => command.kind)).toEqual(['forget']);
    w.connect();
    await w.settle();
    expect(sentTo(w, 'sessions.forget', id)).toHaveLength(1);
    expect(w.commandRows(id)).toEqual([]);
    expect(w.store.db.select().from(asSync).where(eq(asSync.sessionId, id)).get()).toMatchObject({ detached: true });
  });

  it('a session from before the sessions ran on the devices: its rows go, no command is left', async () => {
    const w = await world();
    const now = w.clock.now().toISOString();
    w.server.db.transaction((tx) => {
      tx.insert(asReplicaSessions)
        .values(openRow({ owner: OWNER, deviceId: DEVICE, cwd: '/tmp/work', agent: 'claude' }, 'as_legacy', now))
        .run();
      tx.insert(asReplicaSync).values({ sessionId: 'as_legacy', deviceId: DEVICE, origin: 'legacy' }).run();
    });
    forget(w, 'as_legacy');
    expect(w.commandRows('as_legacy')).toEqual([]);
    expect(w.proxy.get('as_legacy')).toBeUndefined();
  });
});

describe('what the server reads', () => {
  it('a command by its key or the latest of a kind: done, failed with its code, waiting', async () => {
    const w = await world();
    const id = await running(w);
    release(w, id);
    await w.settle();
    expect(w.proxy.lastCommand(id, 'release')).toMatchObject({ kind: 'release', state: 'done', error: null });
    w.answerWith = (name) =>
      name === 'sessions.compact' ? { ok: false, error: { code: 'session_not_idle', message: 'busy' } } : undefined;
    compact(w, id);
    await w.settle();
    const refused = w.proxy.lastCommand(id, 'compact')!;
    expect(refused).toMatchObject({ state: 'failed', error: { code: 'session_not_idle' } });
    expect(w.proxy.command(id, refused.key)).toEqual(refused);
    w.disconnect();
    configure(w, id, { afterHalt: 'wait' });
    expect(w.proxy.lastCommand(id, 'configure')).toMatchObject({ state: 'waiting', error: null });
    expect(w.proxy.command(id, 'no-such-key')).toBeUndefined();
  });

  it('pendingInputs: waiting while the device is away, failed until a later input, gone once on the timeline', async () => {
    const w = await world();
    const id = await running(w);
    w.disconnect();
    const first = w.send(id, 'while away');
    expect(w.proxy.pendingInputs(id)).toEqual([
      {
        inputId: first,
        text: 'while away',
        origin: null,
        createdAt: w.clock.now().toISOString(),
        state: 'waiting',
        error: null,
      },
    ]);
    w.connect();
    await w.settle();
    expect(w.proxy.pendingInputs(id)).toEqual([]);
    w.answerWith = (name) =>
      name === 'sessions.send'
        ? { ok: false, error: { code: 'session_compacting', message: 'compacting' } }
        : undefined;
    const refused = w.send(id, 'refused');
    await w.settle();
    expect(w.proxy.pendingInputs(id)).toEqual([
      expect.objectContaining({ inputId: refused, state: 'failed', error: 'compacting' }),
    ]);
    w.answerWith = undefined;
    w.device.runner.hold('send');
    const next = w.send(id, 'next');
    expect(w.proxy.pendingInputs(id).map((input) => input.inputId)).toEqual([next]);
  });

  it('send carries images and fresh to the device', async () => {
    const w = await world();
    const id = await running(w);
    w.stop(id);
    await w.settle();
    w.emit(id, [claude.ended('stopped')]);
    await w.tick(1_000);
    const images = [{ path: '/tmp/a.png', mime: 'image/png' as const }];
    w.server.db.transaction((tx) => w.proxy.send(tx, id, 'again', { inputId: w.uuid(), images, fresh: true }));
    await w.settle();
    expect(sentTo(w, 'sessions.send', id).at(-1)!.payload).toMatchObject({ images, fresh: true });
    expect(w.device.runner.of('start', id).at(-1)!.payload).not.toHaveProperty('resume');
  });
});

describe('the policy the server asked for (I34)', () => {
  it('kept on open and configure; after a whole push of a store that went back, asked for again, whole', async () => {
    const w = await world();
    const id = await running(w);
    expect(w.syncRow(id)?.policy).toEqual({ afterHalt: 'resume', tasks: null, statusItems: true, autoInput: null });
    const store = copyOf(w.store);
    configure(w, id, { afterHalt: 'wait', tasks: TASKS });
    await w.settle();
    w.stop(id);
    await w.settle();
    w.emit(id, [claude.ended('stopped')]);
    await w.tick(5_000);
    const wanted = { afterHalt: 'wait', tasks: TASKS, statusItems: true, autoInput: null };
    expect(w.syncRow(id)?.policy).toEqual(wanted);
    expect(w.proxy.get(id)).toBeDefined();
    // 31 days on: the answered commands of the ended session are cleared, the configure among them.
    await w.tick(31 * 24 * 60 * 60_000);
    expect(w.commandRows(id).filter((command) => command.kind === 'configure')).toEqual([]);
    w.restartDevice(store);
    await w.tick(1_000);
    await w.settle();
    const again = w.commandRows(id).filter((command) => command.kind === 'configure');
    expect(again.map((command) => [command.state, command.payload.policy])).toEqual([['done', wanted]]);
    expect(
      w.server.db
        .select({ policy: asReplicaSessions.policy })
        .from(asReplicaSessions)
        .where(eq(asReplicaSessions.id, id))
        .get()?.policy,
    ).toEqual({ afterHalt: 'wait', tasks: TASKS, statusItems: true });
  });
});

describe('a command that goes again (table 2)', () => {
  const each: [string, (w: ProxyWorld, id: string) => void, (w: ProxyWorld, id: string) => number][] = [
    ['sessions.compact', (w, id) => compact(w, id), (w, id) => w.device.runner.of('compact', id).length],
    ['sessions.release', (w, id) => release(w, id), (w, id) => w.device.runner.of('stop', id).length],
    [
      'sessions.add_request',
      (w, id) => addRequest(w, id, 'plan-1'),
      (w, id) =>
        w.store.db
          .select()
          .from(asApplied)
          .where(eq(asApplied.sessionId, id))
          .all()
          .filter((row) => row.key === 'request:plan-1').length,
    ],
    [
      'sessions.configure',
      (w, id) => configure(w, id, { afterHalt: 'wait' }),
      (w, id) =>
        w.store.db
          .select()
          .from(asApplied)
          .where(eq(asApplied.sessionId, id))
          .all()
          .filter((row) => !row.key.startsWith('request:') && row.key !== id).length,
    ],
  ];
  for (const [name, run, count] of each)
    it(`${name}: its answer lost, it goes again; the device runs it once`, async () => {
      const w = await world();
      const id = await running(w);
      let dropped = false;
      w.dropAnswer = (command) => {
        if (command !== name || dropped) return false;
        dropped = true;
        return true;
      };
      run(w, id);
      await w.settle();
      await w.tick(2_000);
      expect(sentTo(w, name, id)).toHaveLength(2);
      expect(
        w
          .commandRows(id)
          .filter((command) => `sessions.${command.kind}` === name)
          .map((c) => c.state),
      ).toEqual(['done']);
      expect(count(w, id)).toBe(1);
    });

  it('sessions.answer: its answer lost, it goes again with the wait reported meanwhile, taken over once', async () => {
    const w = await world();
    const id = await running(w);
    await ask(w, id, 'req-q');
    let dropped = false;
    w.dropAnswer = (command) => {
      if (command !== 'sessions.answer' || dropped) return false;
      dropped = true;
      return true;
    };
    answer(w, id, 'req-q', reply({ answers: {} }));
    await w.settle();
    await w.tick(2_000);
    expect(sentTo(w, 'sessions.answer', id)).toHaveLength(2);
    expect(w.device.runner.of('answer', id)).toHaveLength(1);
  });

  it('sessions.forget: its answer lost, it goes again; the session is not there any more, answered all the same', async () => {
    const w = await world();
    const id = await running(w);
    let dropped = false;
    w.dropAnswer = (command) => {
      if (command !== 'sessions.forget' || dropped) return false;
      dropped = true;
      return true;
    };
    forget(w, id);
    await w.settle();
    await w.tick(2_000);
    expect(sentTo(w, 'sessions.forget', id)).toHaveLength(2);
    expect(w.commandRows(id)).toEqual([]);
  });
});

describe('the state bits (table 3)', () => {
  it('dead only rises: a row the device pushes later saying otherwise does not undo it', async () => {
    const w = await world();
    const id = await running(w);
    w.answerWith = (name) =>
      name === 'sessions.send' ? { ok: false, error: { code: 'session_not_found', message: 'none' } } : undefined;
    w.send(id, 'nobody there');
    await w.settle();
    expect(w.syncRow(id)).toMatchObject({ lost: true, dead: true });
    w.answerWith = undefined;
    w.emit(id, [claude.text('still here')]);
    await w.tick(1_000);
    expect(w.syncRow(id)).toMatchObject({ dead: true });
    expect(w.proxy.get(id)?.dead).toBe(true);
    expect(codeOf(() => compact(w, id))).toBe('session_dead');
  });

  it('dead the device reported, then pushed alive again (its store went back): the entry still stops the new commands', async () => {
    const w = await world();
    const id = await running(w);
    w.store.db.update(asSessions).set({ dead: true, status: 'ended' }).where(eq(asSessions.id, id)).run();
    w.device.tick();
    await w.settle();
    expect(w.syncRow(id)).toMatchObject({ dead: true, lost: false });
    w.store.db.update(asSessions).set({ dead: false, status: 'running' }).where(eq(asSessions.id, id)).run();
    w.device.tick();
    await w.settle();
    // dead only rises, in the read too (review rl-p6-rev3 B3).
    expect(w.proxy.get(id)?.dead).toBe(true);
    const rows = w.commandRows(id).length;
    expect(codeOf(() => compact(w, id))).toBe('session_dead');
    expect(codeOf(() => release(w, id))).toBeUndefined();
    expect(w.commandRows(id)).toHaveLength(rows);
  });

  it('the policy can go back: a later configure wins', async () => {
    const w = await world();
    const id = await running(w);
    configure(w, id, { afterHalt: 'wait' });
    configure(w, id, { afterHalt: 'resume' });
    await w.settle();
    expect(w.syncRow(id)?.policy).toMatchObject({ afterHalt: 'resume' });
    expect(
      w.server.db
        .select({ policy: asReplicaSessions.policy })
        .from(asReplicaSessions)
        .where(eq(asReplicaSessions.id, id))
        .get()?.policy,
    ).toMatchObject({ afterHalt: 'resume' });
  });
});

describe('after a reconciliation (开工前要核对 26)', () => {
  it('the server back to a commit, the device further back: the answer and the plan it had confirmed are gone over', async () => {
    const w = await world();
    const id = await running(w);
    await ask(w, id, 'req-q');
    const store = copyOf(w.store);
    const given = reply({ answers: {} });
    answer(w, id, 'req-q', given);
    addRequest(w, id, 'plan-1');
    await w.settle();
    w.disconnect();
    w.connect();
    await w.settle();
    expect(w.commandRows(id).filter((c) => c.kind === 'answer' || c.kind === 'add_request').map((c) => [c.state, c.confirmed])).toEqual([
      ['done', true],
      ['done', true],
    ]);
    const server = copyOf(w.server);
    w.restartDevice(store);
    await w.tick(1_000);
    // The device goes on: a normal batch acknowledged clears its mark of going back, so the whole push after the
    // server's going back is not rolledBack.
    const next = w.send(id, 'after');
    await w.tick(1_000);
    w.emit(id, claude.turn({ inputs: [next], reply: 'ok' }));
    await w.tick(5_000);
    w.restartServer(server);
    await w.tick(1_000);
    expect(w.proxy.command(id, given.inputId)).toMatchObject({ state: 'failed', error: { code: 'lost_on_device' } });
    const plan = w.commandRows(id).find((command) => command.kind === 'add_request')!;
    expect([plan.state, plan.confirmed]).toEqual(['done', true]);
  });


  it('a store gone back: an answer the device no longer has fails lost_on_device; the others are only marked, the policy asked for again', async () => {
    const w = await world();
    const id = await running(w);
    await ask(w, id, 'req-q');
    const store = copyOf(w.store);
    const given = reply({ answers: {} });
    answer(w, id, 'req-q', given);
    configure(w, id, { afterHalt: 'wait' });
    addRequest(w, id, 'plan-1');
    await w.settle();
    w.restartDevice(store);
    await w.tick(1_000);
    const rows = w.server.db
      .select()
      .from(asCommands)
      .where(eq(asCommands.sessionId, id))
      .orderBy(asc(asCommands.id))
      .all()
      .filter((command) => ['answer', 'configure', 'add_request'].includes(command.kind));
    expect(
      rows.map((command) => [command.kind, command.state, command.confirmed, command.error?.code ?? null]),
    ).toEqual([
      ['answer', 'failed', true, 'lost_on_device'],
      ['configure', 'done', true, null],
      ['add_request', 'done', true, null],
      // The store has the policy no more: asked for again, whole (I34).
      ['configure', 'done', false, null],
    ]);
    expect(rows.at(-1)!.payload.policy).toEqual({ afterHalt: 'wait', tasks: null, statusItems: true, autoInput: null });
  });
});
