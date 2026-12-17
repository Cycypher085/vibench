import { describe, expect, it } from '@vibench/test-kit';
import { claude, fail } from '@vibench/sessions/testing';
import { type Seam, seam, type WorldOptions } from './support/world.ts';

// Step 9 of kb/plans/coordinator/coordinator-loop.md「实施步骤」: waiting for the device (offline, Claude
// paused), the session lost or not coming back, stopped by a person, not started; each as a whole story
// with what the user does next. On the seam (spec case 8, 11, 13, 14; 12 is in retry.test.ts).

const records = (w: Seam, id: string) => w.thread(id).filter((entry) => entry.kind === 'system.event');
const states = (w: Seam, id: string) => ({
  state: w.coordinator(id).routerState,
  code: w.coordinator(id).routerReason?.code,
});

async function fresh(options: WorldOptions = {}) {
  const w = await seam(options);
  return { w, id: w.create() };
}

/** A coordinator whose Router's session started and took "hello": an attempt is open. */
async function processing(options: WorldOptions = {}) {
  const { w, id } = await fresh(options);
  w.say(id, 'hello');
  await w.settle();
  await w.started(id);
  return { w, id, sessionId: w.current(id) };
}

/** A coordinator that answered "hello" and is idle, its session running. */
async function idle(options: WorldOptions = {}) {
  const world = await processing(options);
  await world.w.turn(world.id, { reply: 'hi' });
  return world;
}

/** The number of inputs the Router's sessions were sent, over all of them. */
const sends = (w: Seam) => w.runner.of('send').length;

describe('the session lost (spec case 8)', () => {
  it('after a Decision, its input handed over: lost; retried by itself in a new session, nobody acts', async () => {
    const { w, id } = await processing();
    w.call(id, 'record_decision', { chose: 'Stripe', why: 'they use it' });
    w.device.crash();
    w.device.connect(w.sessions);
    await w.settle();
    await w.tick(1_000);
    expect(w.attempts(id)[0]).toMatchObject({ outcome: 'failed', reason: 'session_lost' });
    expect(w.attempts(id)[1]).toMatchObject({ via: 'replace', routerSession: 2 });
    expect(states(w, id)).toEqual({ state: 'processing', code: undefined });
    expect(records(w, id)).toHaveLength(1);
  });

  it('its input still queued: the attempt stays; the session comes back and the input goes, once', async () => {
    const { w, id, sessionId } = await idle();
    w.device.disconnect();
    w.say(id, 'while away');
    await w.settle();
    w.device.crash();
    w.device.connect(w.sessions);
    await w.settle();
    expect(states(w, id)).toEqual({ state: 'processing', code: undefined });
    expect(w.runner.of('start', sessionId)).toHaveLength(2);
    await w.started(id);
    expect(w.inputs(id, sessionId).map((input) => input.text.includes('while away'))).toEqual([false, true]);
    await w.turn(id, { reply: 'back' });
    expect(states(w, id)).toEqual({ state: 'idle', code: undefined });
    expect(w.attempts(id)).toHaveLength(2);
    expect(records(w, id)).toEqual([]);
  });

  it('it did not come back, its input listed: stopped; the retry takes a new session, the old one never again', async () => {
    const { w, id, sessionId } = await idle();
    w.device.crash();
    w.device.connect(w.sessions);
    await w.settle();
    w.runner.next('start', fail('resume_failed', 'no such conversation'));
    w.say(id, 'are you there');
    await w.settle();
    expect(states(w, id)).toEqual({ state: 'stopped', code: 'recovery_failed' });
    expect(w.attempts(id)[1]).toMatchObject({ sawTurnEnd: false, reason: 'recovery_failed' });
    w.retry(id);
    await w.settle();
    expect(w.attempts(id)[2]).toMatchObject({ via: 'replace', routerSession: 2 });
    await w.started(id);
    await w.turn(id, { reply: 'here' });
    w.say(id, 'next');
    await w.settle();
    expect(w.batches(id)).toHaveLength(3);
    expect(w.attempts(id).at(-1)).toMatchObject({ batch: 3, via: 'deliver', routerSession: 2 });
    expect(w.runner.of('send', sessionId)).toHaveLength(1);
  });

  it('while idle: nothing changes; the next words go, the session coming back by itself', async () => {
    const { w, id, sessionId } = await idle();
    w.device.crash();
    w.device.connect(w.sessions);
    await w.settle();
    expect(states(w, id)).toEqual({ state: 'idle', code: undefined });
    w.say(id, 'again');
    await w.settle();
    await w.started(id);
    expect(w.inputs(id, sessionId)).toHaveLength(2);
    expect(w.routerSessions(id)).toHaveLength(1);
    expect(states(w, id)).toEqual({ state: 'processing', code: undefined });
  });

  it('stopped by a person (an emergency stop) while processing: stopped, not processing for ever', async () => {
    const { w, id, sessionId } = await processing();
    w.db.transaction((tx) => w.sessions.stop(tx, sessionId));
    await w.settle();
    w.device.emit(sessionId, claude.ended('stopped'));
    await w.settle();
    expect(states(w, id)).toEqual({ state: 'stopped', code: 'session_stopped' });
  });
});

describe('the device offline (spec case 11)', () => {
  it('processing, waiting after the grace, the retry refused; back: the input goes, one attempt, one input', async () => {
    const { w, id, sessionId } = await idle();
    w.device.disconnect();
    w.say(id, 'while away');
    await w.settle();
    await w.tick(29_000);
    expect(states(w, id)).toEqual({ state: 'processing', code: undefined });
    await w.tick(2_000);
    expect(states(w, id)).toEqual({ state: 'waiting', code: 'device_offline' });
    expect(() => w.retry(id)).toThrow(/by itself/);
    w.device.connect(w.sessions);
    await w.settle();
    expect(states(w, id)).toEqual({ state: 'processing', code: undefined });
    await w.turn(id, { reply: 'back' });
    expect(states(w, id)).toEqual({ state: 'idle', code: undefined });
    expect(w.attempts(id).filter((attempt) => attempt.batch === 2)).toHaveLength(1);
    expect(w.inputs(id, sessionId)).toHaveLength(2);
    expect(records(w, id)).toHaveLength(1);
  });

  it("a waiting event that lists other inputs, not this attempt's: the Router as it was", async () => {
    const { w, id, sessionId } = await processing();
    await w.inject(sessionId, 'waiting', { at: 't', wait: 'device_offline', since: 't', inputs: ['input-of-nobody'], waitSeq: 7 });
    expect(states(w, id)).toEqual({ state: 'processing', code: undefined });
    expect(records(w, id)).toEqual([]);
  });
});

describe('Claude paused (spec case 13)', () => {
  it('the first words while paused: no command; waiting after the grace, retry refused; lifted: the first attempt goes', async () => {
    const { w, id } = await fresh();
    w.device.halt();
    w.say(id, 'hello');
    await w.settle();
    await w.tick(20_000);
    expect(states(w, id)).toEqual({ state: 'processing', code: undefined });
    await w.tick(11_000);
    expect(w.runner.of('start')).toEqual([]);
    expect(states(w, id)).toEqual({ state: 'waiting', code: 'claude_halted' });
    expect(() => w.retry(id)).toThrow(/by itself/);
    w.device.unhalt();
    await w.tick(1_000);
    expect(w.runner.of('start')).toHaveLength(1);
    await w.started(id);
    expect(w.inputs(id)).toHaveLength(1);
    expect(states(w, id)).toEqual({ state: 'processing', code: undefined });
    expect(w.attempts(id)).toHaveLength(1);
  });

  it('lifted within the grace: processing all along, no record of a wait', async () => {
    const { w, id } = await fresh();
    w.device.halt();
    w.say(id, 'hello');
    await w.settle();
    await w.tick(10_000);
    w.device.unhalt();
    await w.tick(1_000);
    await w.started(id);
    await w.tick(30_000);
    expect(states(w, id)).toEqual({ state: 'processing', code: undefined });
    expect(records(w, id)).toEqual([]);
    expect(w.inputs(id)).toHaveLength(1);
  });

  it('the idle session stopped by the pause: nothing changes; words then wait, and go once it is lifted', async () => {
    const { w, id, sessionId } = await idle();
    w.device.halt();
    await w.settle();
    expect(states(w, id)).toEqual({ state: 'idle', code: undefined });
    w.say(id, 'while paused');
    await w.settle();
    await w.tick(31_000);
    expect(states(w, id)).toEqual({ state: 'waiting', code: 'claude_halted' });
    w.device.unhalt();
    await w.tick(1_000);
    await w.started(id);
    expect(states(w, id)).toEqual({ state: 'processing', code: undefined });
    expect(w.inputs(id, sessionId)).toHaveLength(2);
    expect(w.attempts(id).filter((attempt) => attempt.batch === 2)).toHaveLength(1);
  });

  it('waiting offline, the device back while paused: still waiting, now for the pause, no second record', async () => {
    const { w, id, sessionId } = await idle();
    w.device.disconnect();
    w.say(id, 'while away');
    await w.settle();
    await w.tick(31_000);
    expect(states(w, id)).toEqual({ state: 'waiting', code: 'device_offline' });
    const since = w.coordinator(id).routerStateSince;
    w.device.halt();
    w.device.connect(w.sessions);
    await w.settle();
    await w.tick(31_000);
    expect(states(w, id)).toEqual({ state: 'waiting', code: 'claude_halted' });
    expect(w.coordinator(id).routerStateSince).toBe(since);
    expect(records(w, id)).toHaveLength(1);
    w.device.unhalt();
    await w.tick(1_000);
    await w.started(id);
    expect(w.inputs(id, sessionId)).toHaveLength(2);
    expect(states(w, id)).toEqual({ state: 'processing', code: undefined });
  });
});

describe('not started (spec case 14)', () => {
  it("started without the coordinator's MCP server: no input, stopped, one record; the retry takes a new session", async () => {
    const { w, id } = await fresh();
    w.say(id, 'hello');
    await w.settle();
    await w.started(id, { mcp: 'failed' });
    expect(w.runner.of('send')).toEqual([]);
    expect(states(w, id)).toEqual({ state: 'stopped', code: 'start_failed' });
    expect(records(w, id)).toHaveLength(1);
    w.retry(id);
    await w.settle();
    expect(w.attempts(id)[1]).toMatchObject({ via: 'replace', routerSession: 2 });
    await w.started(id);
    expect(sends(w)).toBe(1);
  });

  it('the start command failed: the same', async () => {
    const { w, id } = await fresh();
    w.runner.next('start', fail('spawn_failed', 'no claude'));
    w.say(id, 'hello');
    await w.settle();
    expect(states(w, id)).toEqual({ state: 'stopped', code: 'start_failed' });
    expect(records(w, id)).toHaveLength(1);
    w.retry(id);
    await w.settle();
    expect(w.attempts(id)[1]).toMatchObject({ via: 'replace', routerSession: 2 });
    await w.started(id);
    expect(sends(w)).toBe(1);
  });

  it('no directory for the Router: not started, one record; the retry tries again', async () => {
    const { w, id } = await fresh({ noRouterDir: true });
    w.say(id, 'hello');
    await w.settle();
    expect(states(w, id)).toEqual({ state: 'stopped', code: 'start_failed' });
    expect(records(w, id)).toHaveLength(1);
    w.retry(id);
    await w.settle();
    expect(w.attempts(id)).toEqual([
      expect.objectContaining({ n: 1, outcome: 'failed' }),
      expect.objectContaining({ n: 2, via: 'replace', outcome: 'failed', reason: 'start_failed' }),
    ]);
    expect(records(w, id)).toHaveLength(2);
  });
});
