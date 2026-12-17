import { eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { asOutbox, type SessionsEvent } from '@vibench/sessions';
import { claude, fail } from '@vibench/sessions/testing';
import { type Seam, seam, type WorldOptions } from './support/world.ts';

// Step 4 of kb/plans/coordinator/coordinator-loop.md「实施步骤」: the sessions' events, on the seam. Each is
// consumed first, in its own transaction; one case per row of the table of the Router's session's
// events; a replaced session's events count for nothing; an event handed over twice, or again after a
// rollback, is handled once; an event held back until the session moved on is judged by its own facts.

/** A coordinator whose Router's session started and took "hello": an attempt is open, its input handed over. */
async function processing(options: WorldOptions = {}) {
  const w = await seam(options);
  const id = w.create();
  w.say(id, 'hello');
  await w.settle();
  await w.started(id);
  expect(w.inputs(id)).toHaveLength(1);
  return { w, id, sessionId: w.current(id) };
}

/** A coordinator that answered "hello" and is idle, its session running. */
async function idle(options: WorldOptions = {}) {
  const world = await processing(options);
  await world.w.turn(world.id, { reply: 'hi' });
  expect(world.w.coordinator(world.id).routerState).toBe('idle');
  return world;
}

const records = (w: Seam, id: string) => w.thread(id).filter((entry) => entry.kind === 'system.event');
const kinds = (events: SessionsEvent[]) => events.map((event) => event.kind);
const openOutbox = (w: Seam) => w.db.select().from(asOutbox).where(eq(asOutbox.state, 'ready')).all();

describe('events that change nothing', () => {
  it('started and settled', async () => {
    const { w, id } = await idle();
    await w.tick(5_000);
    expect(kinds(w.handled)).toEqual(['started', 'turn_ended', 'settled']);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'idle', routerReason: null });
    expect(w.thread(id).map((entry) => entry.kind)).toEqual(['user.message', 'router.turn_end']);
    expect(openOutbox(w)).toEqual([]);
  });

  it('one of a kind the package does not know: logged, consumed, nothing else', async () => {
    const { w, id, sessionId } = await idle();
    await w.inject(sessionId, 'compacted', { at: 't' });
    expect(w.logs).toContainEqual(
      expect.objectContaining({ level: 'warn', fields: expect.objectContaining({ kind: 'compacted' }) }),
    );
    expect(w.coordinator(id).routerState).toBe('idle');
    expect(openOutbox(w)).toEqual([]);
  });
});

describe('start_failed', () => {
  it('the start command failed: the attempt failed, not started, one record', async () => {
    const w = await seam();
    w.runner.next('start', fail('spawn_failed', 'claude would not start'));
    const id = w.create();
    w.say(id, 'hello');
    await w.settle();
    expect(w.runner.of('send')).toEqual([]);
    expect(w.attempts(id)).toEqual([
      expect.objectContaining({ outcome: 'failed', reason: 'start_failed', sawTurnEnd: false }),
    ]);
    expect(w.coordinator(id)).toMatchObject({
      routerState: 'stopped',
      routerReason: { code: 'start_failed', error: expect.stringContaining('claude would not start') },
    });
    expect(records(w, id)).toHaveLength(1);
  });

  it("the coordinator's MCP server did not connect: no input ever went, one record", async () => {
    const w = await seam();
    const id = w.create();
    w.say(id, 'hello');
    await w.settle();
    await w.started(id, { mcp: 'failed' });
    expect(w.runner.of('send')).toEqual([]);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'stopped', routerReason: { code: 'start_failed' } });
    expect(records(w, id)).toHaveLength(1);
  });

  it('the host has no directory for the Router: failed at once, with no session, one record', async () => {
    const w = await seam({ noRouterDir: true });
    const id = w.create();
    w.say(id, 'hello');
    await w.settle();
    expect(w.runner.of('start')).toEqual([]);
    expect(w.routerSessions(id)).toEqual([]);
    expect(w.attempts(id)).toEqual([
      expect.objectContaining({ outcome: 'failed', reason: 'start_failed', routerSession: null }),
    ]);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'stopped', routerReason: { code: 'start_failed' } });
    expect(records(w, id)).toHaveLength(1);
  });
});

describe('turn_ended', () => {
  it("of this attempt, ended in an error: failed, the turn's end seen, with its error", async () => {
    const { w, id } = await processing();
    await w.turn(id, { end: 'error', errorText: 'API Error: 500' });
    expect(w.attempts(id)).toEqual([
      expect.objectContaining({ outcome: 'failed', reason: 'turn_error', sawTurnEnd: true }),
    ]);
    expect(w.coordinator(id)).toMatchObject({
      routerState: 'stopped',
      routerReason: { code: 'turn_error', error: 'API Error: 500' },
    });
  });

  it("of this attempt, interrupted: failed, the turn's end seen", async () => {
    const { w, id, sessionId } = await processing();
    w.device.emit(sessionId, claude.text('working'));
    await w.settle();
    expect(w.db.transaction((tx) => w.sessions.interrupt(tx, sessionId))).toBe('turn');
    await w.settle();
    await w.turn(id, { end: 'interrupted' });
    expect(w.attempts(id)).toEqual([
      expect.objectContaining({ outcome: 'failed', reason: 'interrupted', sawTurnEnd: true }),
    ]);
    expect(w.coordinator(id).routerState).toBe('stopped');
  });

  it("of this attempt, on the usage limit: waiting with the turn's plan", async () => {
    const { w, id } = await processing();
    w.device.emit(w.current(id), claude.rateLimit(new Date('2026-12-01T15:00:00.000Z')));
    await w.turn(id, { end: 'usage_limit' });
    expect(w.attempts(id)).toEqual([
      expect.objectContaining({ outcome: 'failed', reason: 'usage_limit', sawTurnEnd: true }),
    ]);
    expect(w.coordinator(id)).toMatchObject({
      routerState: 'waiting',
      routerReason: {
        code: 'usage_limit',
        resetsAt: '2026-12-01T15:00:00.000Z',
        manual: false,
        rearms: expect.any(Number),
      },
    });
    expect(records(w, id)).toHaveLength(1);
  });

  it("that has the attempt's input only by inference: not taken; a reply of no batch, and uncertain", async () => {
    const { w, id } = await processing();
    await w.turn(id, { reply: 'maybe for you', listInputs: false });
    expect(w.thread(id).at(-2)).toMatchObject({
      kind: 'router.turn_end',
      byBatch: null,
      content: { reply: 'maybe for you' },
    });
    expect(w.attempts(id)).toEqual([expect.objectContaining({ outcome: 'uncertain', endedAt: null })]);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'stopped', routerReason: { code: 'uncertain' } });
  });

  it('of no attempt (no input): a reply of no batch, the attempt and the Router as they were', async () => {
    const { w, id } = await processing();
    w.device.emitAll(w.current(id), claude.turn({ inputs: [], listInputs: true, reply: 'on my own' }));
    await w.settle();
    expect(w.thread(id).at(-1)).toMatchObject({
      kind: 'router.turn_end',
      byBatch: null,
      content: { reply: 'on my own' },
    });
    expect(w.attempts(id)).toEqual([expect.objectContaining({ outcome: null, endedAt: null })]);
    expect(w.coordinator(id).routerState).toBe('processing');
  });
});

describe('ended', () => {
  it('stopped by its user while the input was handed over: failed, the session stopped', async () => {
    const { w, id, sessionId } = await processing();
    w.db.transaction((tx) => w.sessions.stop(tx, sessionId));
    await w.settle();
    w.device.emit(sessionId, claude.ended('stopped'));
    await w.settle();
    expect(w.attempts(id)).toEqual([
      expect.objectContaining({ outcome: 'failed', reason: 'session_stopped', sawTurnEnd: false }),
    ]);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'stopped', routerReason: { code: 'session_stopped' } });
  });

  it('stopped by its user, the input sent after the stop: left to come back with the session', async () => {
    const { w, id, sessionId } = await idle();
    w.runner.hold('stop');
    w.db.transaction((tx) => w.sessions.stop(tx, sessionId));
    await w.settle();
    w.say(id, 'after the stop');
    await w.settle();
    w.runner.release('stop');
    w.device.emit(sessionId, claude.ended('stopped'));
    await w.settle();
    expect(w.handled.at(-1)).toMatchObject({
      kind: 'ended',
      lastEnd: { stopRequested: true, queued: [w.attempts(id)[1]!.inputId] },
    });
    expect(w.coordinator(id)).toMatchObject({ routerState: 'processing', routerReason: null });
    expect(w.attempts(id)[1]).toMatchObject({ outcome: null, endedAt: null });
  });

  it('stopped with no attempt open: nothing', async () => {
    const { w, id, sessionId } = await idle();
    w.db.transaction((tx) => w.sessions.stop(tx, sessionId));
    await w.settle();
    w.device.emit(sessionId, claude.ended('stopped'));
    await w.settle();
    expect(w.coordinator(id)).toMatchObject({ routerState: 'idle', routerReason: null });
  });

  it('released while idle: nothing', async () => {
    const { w, id } = await idle({ idleTimeoutMs: 60_000 });
    await w.tick(61_000);
    w.device.emit(w.current(id), claude.ended('stopped'));
    await w.settle();
    expect(w.handled.at(-1)).toMatchObject({ kind: 'ended', reason: 'released' });
    expect(w.coordinator(id)).toMatchObject({ routerState: 'idle', routerReason: null });
    expect(records(w, id)).toEqual([]);
  });

  it('lost with the input handed over: failed, the session lost; retried by itself at the next tick (10a)', async () => {
    const { w, id } = await processing();
    w.device.crash();
    w.device.connect(w.sessions);
    await w.settle();
    expect(w.coordinator(id)).toMatchObject({ routerState: 'stopped', routerReason: { code: 'session_lost' } });
    await w.tick(1_000);
    expect(w.attempts(id)).toEqual([
      expect.objectContaining({ outcome: 'failed', reason: 'session_lost', sawTurnEnd: false }),
      expect.objectContaining({ n: 2, via: 'replace', outcome: null, endedAt: null }),
    ]);
    expect(records(w, id).map((entry) => entry.content)).toEqual([
      expect.objectContaining({ event: 'router_stopped', reason: expect.objectContaining({ code: 'session_lost' }) }),
    ]);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'processing', routerReason: null });
  });

  it('lost with the input still queued: the attempt stays, the session brings the input back', async () => {
    const { w, id } = await idle();
    w.device.disconnect();
    w.say(id, 'while away');
    await w.settle();
    w.device.crash();
    w.device.connect(w.sessions);
    await w.settle();
    expect(w.handled.find((event) => event.kind === 'ended')).toMatchObject({
      reason: 'lost',
      lastEnd: { queued: [w.attempts(id)[1]!.inputId] },
    });
    expect(w.coordinator(id)).toMatchObject({ routerState: 'processing', routerReason: null });
    expect(w.attempts(id)[1]).toMatchObject({ outcome: null, endedAt: null });
  });

  it("halted with the input handed over: failed, stopped by Claude's pause", async () => {
    const { w, id } = await processing();
    w.device.halt();
    await w.settle();
    expect(w.attempts(id)).toEqual([
      expect.objectContaining({ outcome: 'failed', reason: 'session_halted', sawTurnEnd: false }),
    ]);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'stopped', routerReason: { code: 'session_halted' } });
  });

  it('failed: the attempt failed, the session broken', async () => {
    const { w, id, sessionId } = await processing();
    w.device.fail(sessionId, 1);
    await w.settle();
    expect(w.attempts(id)).toEqual([
      expect.objectContaining({ outcome: 'failed', reason: 'session_failed', sawTurnEnd: false }),
    ]);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'stopped', routerReason: { code: 'session_failed' } });
  });
});

describe('recovery_failed', () => {
  it("lists the attempt's input: failed, the session did not come back", async () => {
    const { w, id } = await idle();
    w.device.crash();
    w.device.connect(w.sessions);
    await w.settle();
    w.runner.next('start', fail('resume_failed', 'no such conversation'));
    w.say(id, 'are you there');
    await w.settle();
    expect(w.handled.at(-1)).toMatchObject({ kind: 'recovery_failed', inputs: [w.attempts(id)[1]!.inputId] });
    expect(w.attempts(id)[1]).toMatchObject({ outcome: 'failed', reason: 'recovery_failed', sawTurnEnd: false });
    expect(w.coordinator(id)).toMatchObject({ routerState: 'stopped', routerReason: { code: 'recovery_failed' } });
  });
});

describe('waiting and resumed', () => {
  it("the device offline past the grace: waiting with the event's wait; back: processing, the input sent once", async () => {
    const { w, id } = await idle();
    w.device.disconnect();
    w.say(id, 'while away');
    await w.settle();
    await w.tick(31_000);
    expect(w.coordinator(id)).toMatchObject({
      routerState: 'waiting',
      routerReason: { code: 'device_offline', waitSeq: expect.any(Number) },
    });
    expect(records(w, id)).toHaveLength(1);
    w.device.connect(w.sessions);
    await w.settle();
    expect(w.coordinator(id)).toMatchObject({ routerState: 'processing', routerReason: null });
    expect(w.inputs(id).map((input) => input.text.includes('while away'))).toEqual([false, true]);
    expect(w.attempts(id)).toHaveLength(2);
  });
});

describe('input_failed and input_unknown', () => {
  it("the attempt's input failed: failed, it did not reach the session", async () => {
    const w = await seam();
    w.runner.next('send', fail('session_not_found', 'no such session'));
    const id = w.create();
    w.say(id, 'hello');
    await w.settle();
    await w.started(id);
    expect(w.attempts(id)).toEqual([
      expect.objectContaining({ outcome: 'failed', reason: 'input_failed', error: 'no such session' }),
    ]);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'stopped', routerReason: { code: 'input_failed' } });
  });

  it("whether the attempt's input arrived is not known: uncertain", async () => {
    const w = await seam();
    w.runner.next('send', fail('command_timeout'));
    const id = w.create();
    w.say(id, 'hello');
    await w.settle();
    await w.started(id);
    expect(w.attempts(id)).toEqual([expect.objectContaining({ outcome: 'uncertain', endedAt: null })]);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'stopped', routerReason: { code: 'uncertain' } });
  });
});

describe('the general rules', () => {
  it("a replaced session's event is consumed and counts for nothing", async () => {
    const { w, id, sessionId } = await idle();
    w.device.fail(sessionId, 1);
    await w.settle();
    w.say(id, 'again');
    await w.settle();
    expect(w.routerSessions(id)).toHaveLength(2);
    const before = w.thread(id).length;
    const item = w.attempts(id)[1]!.inputId!;
    await w.inject(sessionId, 'turn_ended', {
      at: 't',
      turn: 2,
      inputs: [item],
      inferred: [],
      unattributed: [],
      outcome: 'completed',
      error: null,
      reply: 'from the old one',
      hasReply: true,
      contextUsage: null,
      backgroundTasks: 0,
      git: null,
    });
    expect(w.thread(id)).toHaveLength(before);
    expect(w.attempts(id)[1]).toMatchObject({ outcome: null, endedAt: null });
    expect(openOutbox(w)).toEqual([]);
  });

  it("a turn's end handed over twice is one reply", async () => {
    const { w, id } = await processing();
    w.twice = true;
    await w.turn(id, { reply: 'once' });
    expect(w.thread(id).filter((entry) => entry.kind === 'router.turn_end')).toHaveLength(1);
  });

  it("a turn's end whose handling was rolled back is handed over again, and is one reply", async () => {
    const { w, id } = await processing();
    w.breakWrites();
    await w.turn(id, { reply: 'once' });
    expect(w.coordinator(id).routerState).toBe('processing');
    expect(openOutbox(w)).toHaveLength(1);
    w.fixWrites();
    await w.tick(0);
    expect(w.thread(id).filter((entry) => entry.kind === 'router.turn_end')).toHaveLength(1);
    expect(w.coordinator(id).routerState).toBe('idle');
  });

  it('an unknown input handed over again after the next batch went: nothing moves (spec case 5)', async () => {
    const w = await seam();
    w.runner.next('send', fail('command_timeout'));
    const id = w.create();
    w.say(id, 'hello');
    await w.settle();
    await w.started(id);
    const unknown = w.handled.find((event) => event.kind === 'input_unknown')!;
    expect(w.coordinator(id).routerReason).toMatchObject({ code: 'uncertain' });
    // Its reply comes, listing the input: taken; then the next words go.
    await w.turn(id, { reply: 'got it' });
    w.say(id, 'next');
    await w.settle();
    expect(w.coordinator(id).routerState).toBe('processing');
    w.redeliver(unknown);
    await w.settle();
    expect(w.coordinator(id)).toMatchObject({ routerState: 'processing', routerReason: null });
    expect(w.attempts(id)[1]).toMatchObject({ outcome: null, endedAt: null });
  });

  it('a release held back until the next batch went: its input was queued then, the batch goes on (spec case 10)', async () => {
    const { w, id, sessionId } = await idle({ idleTimeoutMs: 60_000 });
    await w.tick(61_000);
    w.hold();
    w.say(id, 'during the release');
    await w.settle();
    w.device.emit(sessionId, claude.ended('stopped'));
    await w.settle();
    await w.started(id);
    expect(w.inputs(id).at(-1)!.text).toContain('during the release');
    await w.release();
    expect(w.handled.find((event) => event.kind === 'ended')).toMatchObject({
      reason: 'released',
      lastEnd: { queued: [w.attempts(id)[1]!.inputId] },
    });
    expect(w.coordinator(id)).toMatchObject({ routerState: 'processing', routerReason: null });
    await w.turn(id, { reply: 'done' });
    expect(w.coordinator(id).routerState).toBe('idle');
    expect(w.attempts(id)).toHaveLength(2);
  });

  it('a loss held back until the queued input went out: judged by what it says, the attempt goes on', async () => {
    const { w, id, sessionId } = await idle();
    w.device.disconnect();
    w.say(id, 'while away');
    await w.settle();
    w.device.crash();
    w.hold();
    w.device.connect(w.sessions);
    await w.settle();
    await w.started(id);
    expect(w.inputs(id).at(-1)!.text).toContain('while away');
    await w.release();
    expect(w.handled.find((event) => event.kind === 'ended')).toMatchObject({
      reason: 'lost',
      lastEnd: { queued: [w.attempts(id)[1]!.inputId] },
    });
    expect(w.coordinator(id)).toMatchObject({ routerState: 'processing', routerReason: null });
    await w.turn(id, { reply: 'back', sessionId });
    expect(w.coordinator(id).routerState).toBe('idle');
    expect(w.attempts(id)).toHaveLength(2);
  });
});
