import { describe, expect, it } from '@vibench/test-kit';
import { claude } from '@vibench/sessions/testing';
import { CoordinatorsError } from '../src/index.ts';
import { type Seam, scripted, seam, type WorldOptions } from './support/world.ts';

// Step 7 of kb/plans/coordinator/coordinator-loop.md「实施步骤」: the three rows of the retry, each with the
// device reachable and not; what earlier attempts already did, appended; always from the batch's own
// text. On the seam (spec case 7 and the retry halves of 9, 11, 13).

/** A coordinator whose Router's session started and took "hello": an attempt is open. */
async function processing(options: WorldOptions = {}) {
  const w = await seam(options);
  const id = w.create();
  w.say(id, 'hello');
  await w.settle();
  await w.started(id);
  return { w, id, sessionId: w.current(id) };
}

const refused = (w: Seam, id: string) => {
  let error: unknown;
  try {
    w.retry(id);
  } catch (caught) {
    error = caught;
  }
  return error;
};

const count = (text: string, part: string) => text.split(part).length - 1;

describe('who may retry', () => {
  it('only a Router that is stopped or waiting', async () => {
    const w = await seam();
    const id = w.create();
    expect(refused(w, id)).toMatchObject({ code: 'not_allowed' });
    w.say(id, 'hello');
    await w.settle();
    expect(w.coordinator(id).routerState).toBe('processing');
    expect(refused(w, id)).toBeInstanceOf(CoordinatorsError);
    expect(refused(w, 'crd_404')).toMatchObject({ code: 'not_found' });
    expect(w.attempts(id)).toHaveLength(1);
  });
});

describe('row 1: waiting for the device, the input still kept', () => {
  it('offline: refused, saying it goes on by itself; nothing changes', async () => {
    const w = await seam();
    const id = w.create();
    w.device.disconnect();
    w.say(id, 'hello');
    await w.settle();
    await w.tick(31_000);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'waiting', routerReason: { code: 'device_offline' } });
    expect(refused(w, id)).toMatchObject({
      code: 'not_allowed',
      message: expect.stringMatching(/by itself|on its own/),
    });
    expect(w.attempts(id)).toHaveLength(1);
    expect(w.coordinator(id).routerState).toBe('waiting');
  });

  it('Claude paused: refused the same way', async () => {
    const w = await seam();
    const id = w.create();
    w.device.halt();
    w.say(id, 'hello');
    await w.settle();
    await w.tick(31_000);
    expect(w.runner.of('start')).toEqual([]);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'waiting', routerReason: { code: 'claude_halted' } });
    expect(refused(w, id)).toMatchObject({ code: 'not_allowed' });
    expect(w.attempts(id)).toHaveLength(1);
  });
});

describe("row 2: the turn's end was seen, the session still usable: the same session", () => {
  it("sends the batch again with what was done, once each, never from the last attempt's text (spec case 7)", async () => {
    const { w, id, sessionId } = await processing();
    w.call(id, 'record_decision', { chose: 'Stripe', why: 'they use it' });
    w.call(id, 'read_status');
    w.call(id, 'record_decision', { chose: 42 });
    await w.turn(id, { end: 'error', errorText: 'API Error: 500' });
    expect(w.coordinator(id).routerReason).toMatchObject({ code: 'turn_error' });
    w.retry(id);
    await w.settle();
    const batch = w.batches(id)[0]!.text;
    const second = w.attempts(id)[1]!;
    expect(second).toMatchObject({ via: 'deliver', routerSession: 1, outcome: null });
    expect(w.coordinator(id)).toMatchObject({ routerState: 'processing', routerReason: null });
    expect(w.routerSessions(id)).toHaveLength(1);
    expect(second.text.startsWith(`${batch}\n\n`)).toBe(true);
    expect(count(second.text, 'record_decision')).toBe(1);
    expect(second.text).toContain('D1');
    expect(second.text).toContain('Stripe');
    expect(second.text).not.toContain('read_status');
    expect(w.inputs(id, sessionId).map((input) => input.text)).toEqual([batch, second.text]);

    // Again: the same text, the Decision once, nothing appended to the last attempt's whole.
    await w.turn(id, { end: 'error' });
    w.retry(id);
    await w.settle();
    const third = w.attempts(id)[2]!;
    expect(third.text).toBe(second.text);
    expect(count(third.text, 'Stripe')).toBe(1);
    await w.turn(id, { reply: 'done now' });
    expect(w.coordinator(id).routerState).toBe('idle');
    expect(w.thread(id).at(-1)).toMatchObject({ kind: 'router.turn_end', byBatch: 1, byAttempt: 3 });
  });

  it("a call of this attempt counts too, and only this batch's", async () => {
    const { w, id } = await processing();
    w.call(id, 'write_status', { goal: 'g', summary: 's', next: 'n', title: 't' });
    await w.turn(id, { reply: 'ok' });
    w.say(id, 'second');
    await w.settle();
    w.call(id, 'record_decision', { chose: 'B', why: 'w' });
    await w.turn(id, { end: 'error' });
    w.retry(id);
    await w.settle();
    const text = w.attempts(id).at(-1)!.text;
    expect(text).toContain('record_decision');
    expect(text).not.toContain('write_status');
  });

  it('with the device offline: the attempt is made, its input kept; after the grace waiting; back, it goes', async () => {
    const { w, id, sessionId } = await processing();
    await w.turn(id, { end: 'error' });
    w.device.disconnect();
    w.retry(id);
    await w.settle();
    expect(w.attempts(id)[1]).toMatchObject({ via: 'deliver', routerSession: 1 });
    expect(w.inputs(id, sessionId)).toHaveLength(1);
    await w.tick(31_000);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'waiting', routerReason: { code: 'device_offline' } });
    w.device.connect(w.sessions);
    await w.settle();
    expect(w.inputs(id, sessionId)).toHaveLength(2);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'processing', routerReason: null });
  });
});

describe('row 3: otherwise, a new session: the Status, the batch, what was done', () => {
  it('the session broke after a Decision: the old one is left, a new one takes Status, batch and the call', async () => {
    const { w, id, sessionId } = await processing();
    w.call(id, 'write_status', { goal: 'a shop', summary: 'none yet', next: 'cart', title: 'Shop' });
    w.call(id, 'record_decision', { chose: 'Stripe', why: 'they use it' });
    w.device.fail(sessionId, 1);
    await w.settle();
    expect(w.coordinator(id).routerReason).toMatchObject({ code: 'session_failed' });
    w.retry(id);
    await w.settle();
    const sessions = w.routerSessions(id);
    expect(sessions).toEqual([
      expect.objectContaining({ n: 1, endedAt: expect.any(String) }),
      expect.objectContaining({ n: 2, endedAt: null }),
    ]);
    const second = w.attempts(id)[1]!;
    expect(second).toMatchObject({ via: 'replace', routerSession: 2 });
    const batch = w.batches(id)[0]!.text;
    const at = second.text.indexOf(batch);
    expect(at).toBeGreaterThan(0);
    const status = second.text.slice(0, at);
    for (const part of ['a shop', 'D1', 'Stripe']) expect(status).toContain(part);
    // The Status's entries stop before the batch: the words are there once, in the batch.
    expect(count(second.text, 'hello')).toBe(1);
    expect(second.text.slice(at + batch.length)).toContain('record_decision');
    await w.started(id);
    expect(w.inputs(id).map((input) => input.text)).toEqual([second.text]);
    expect(w.inputs(id, sessionId)).toHaveLength(1);
  });

  it('the turn ended in an error, then the session broke: a new session, nothing sent to the old (spec case 9)', async () => {
    const { w, id, sessionId } = await processing();
    await w.turn(id, { end: 'error' });
    w.device.fail(sessionId, 1);
    await w.settle();
    w.retry(id);
    await w.settle();
    expect(w.attempts(id)[1]).toMatchObject({ via: 'replace', routerSession: 2 });
    expect(w.inputs(id, sessionId)).toHaveLength(1);
  });

  it('uncertain: the open attempt is closed, as it was, and a new session takes the batch', async () => {
    const w = await seam();
    w.runner.next('send', { ok: false, error: { code: 'command_timeout', message: 'no answer' } });
    const id = w.create();
    w.say(id, 'hello');
    await w.settle();
    await w.started(id);
    expect(w.coordinator(id).routerReason).toMatchObject({ code: 'uncertain' });
    w.retry(id);
    await w.settle();
    expect(w.attempts(id)).toEqual([
      expect.objectContaining({ n: 1, outcome: 'uncertain', endedAt: expect.any(String) }),
      expect.objectContaining({ n: 2, via: 'replace', routerSession: 2, endedAt: null }),
    ]);
  });

  it('the session halted in the middle of the turn, still paused: a new session waits, then goes (spec case 13)', async () => {
    const { w, id } = await processing();
    w.call(id, 'record_decision', { chose: 'Stripe', why: 'they use it' });
    w.device.halt();
    await w.settle();
    expect(w.coordinator(id).routerReason).toMatchObject({ code: 'session_halted' });
    w.retry(id);
    await w.settle();
    expect(w.attempts(id)[1]).toMatchObject({ via: 'replace', routerSession: 2 });
    expect(w.runner.of('start')).toHaveLength(1);
    expect(w.coordinator(id).routerState).toBe('processing');
    await w.tick(31_000);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'waiting', routerReason: { code: 'claude_halted' } });
    w.device.unhalt();
    await w.tick(1_000);
    expect(w.runner.of('start')).toHaveLength(2);
    await w.started(id);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'processing', routerReason: null });
    expect(w.inputs(id).at(-1)!.text).toContain('record_decision');
    expect(w.attempts(id)).toHaveLength(2);
  });
});

describe('the session lost while processing: retried by itself at the next tick, twice (10a; was once, decision 9 of runtime-layering)', () => {
  const lost = (w: Seam) => {
    w.device.crash();
    w.device.connect(w.sessions);
  };
  const stops = (w: Seam, id: string) =>
    w
      .thread(id)
      .filter(
        (entry) => entry.kind === 'system.event' && (entry.content as { event: string }).event === 'router_stopped',
      );

  it('the Dispatcher went away mid-turn: a new session takes Status, batch and what was done; nobody acts', async () => {
    const { w, id, sessionId } = await processing();
    w.call(id, 'record_decision', { chose: 'Stripe', why: 'they use it' });
    lost(w);
    await w.settle();
    await w.tick(1_000);
    expect(w.attempts(id)).toEqual([
      expect.objectContaining({ n: 1, outcome: 'failed', reason: 'session_lost', endedAt: expect.any(String) }),
      expect.objectContaining({ n: 2, via: 'replace', routerSession: 2, outcome: null, endedAt: null }),
    ]);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'processing', routerReason: null });
    // What the user sees: the one record of the stop, as a manual retry leaves it; no other.
    expect(stops(w, id)).toHaveLength(1);
    expect(stops(w, id)[0]!.content).toMatchObject({ reason: { code: 'session_lost' }, batch: 1, attempt: 1 });
    expect(w.thread(id).filter((entry) => entry.kind === 'system.event')).toHaveLength(1);
    await w.started(id);
    const text = w.inputs(id).at(-1)!.text;
    expect(text).toBe(w.attempts(id)[1]!.text);
    expect(text).toContain(w.batches(id)[0]!.text);
    expect(count(text, 'record_decision')).toBe(1);
    // The Decision is not made again; nothing more went to the old session.
    expect(w.inputs(id, sessionId)).toHaveLength(1);
    await w.turn(id, { reply: 'carried on' });
    expect(w.coordinator(id).routerState).toBe('idle');
    expect(w.thread(id).at(-1)).toMatchObject({ kind: 'router.turn_end', byBatch: 1, byAttempt: 2 });
  });

  it('lost three times: given up for a person; a manual retry earns two more; lost three more: given up again', async () => {
    const { w, id } = await processing();
    for (const attempts of [2, 3]) {
      lost(w);
      await w.settle();
      await w.tick(1_000);
      expect(w.attempts(id)).toHaveLength(attempts);
      await w.started(id);
    }
    lost(w);
    await w.settle();
    expect(w.attempts(id)).toHaveLength(3);
    expect(w.coordinator(id)).toMatchObject({
      routerState: 'stopped',
      routerReason: { code: 'session_lost', final: true },
    });
    expect(stops(w, id)).toHaveLength(3);
    await w.tick(60_000);
    expect(w.attempts(id)).toHaveLength(3);

    w.retry(id);
    await w.settle();
    for (const attempts of [5, 6]) {
      await w.started(id);
      lost(w);
      await w.settle();
      await w.tick(1_000);
      expect(w.attempts(id)).toHaveLength(attempts);
      expect(w.coordinator(id).routerState).toBe('processing');
    }
    await w.started(id);
    lost(w);
    await w.settle();
    await w.tick(1_000);
    expect(w.attempts(id)).toHaveLength(6);
    expect(w.coordinator(id)).toMatchObject({
      routerState: 'stopped',
      routerReason: { code: 'session_lost', final: true },
    });
  });

  it('a manual retry after another stop, then lost: retried by itself', async () => {
    const { w, id } = await processing();
    await w.turn(id, { end: 'error' });
    w.retry(id);
    await w.settle();
    lost(w);
    await w.settle();
    await w.tick(1_000);
    expect(w.attempts(id).map((attempt) => attempt.reason)).toEqual(['turn_error', 'session_lost', null]);
    expect(w.coordinator(id).routerState).toBe('processing');
  });

  it('not only the session lost: a turn error, failed, halted and uncertain (after the grace) are retried too', async () => {
    const errored = await processing();
    await errored.w.turn(errored.id, { end: 'error' });
    const failed = await processing();
    failed.w.device.fail(failed.sessionId, 1);
    await failed.w.settle();
    const halted = await processing();
    halted.w.device.halt();
    await halted.w.settle();
    for (const [{ w, id }, code] of [
      [errored, 'turn_error'],
      [failed, 'session_failed'],
      [halted, 'session_halted'],
    ] as const) {
      expect(w.coordinator(id)).toMatchObject({ routerState: 'stopped', routerReason: { code } });
      await w.tick(1_000);
      expect(w.attempts(id)).toHaveLength(2);
      expect(w.coordinator(id).routerState).toBe('processing');
    }

    const w = await seam();
    w.runner.next('send', { ok: false, error: { code: 'command_timeout', message: 'no answer' } });
    const id = w.create();
    w.say(id, 'hello');
    await w.settle();
    await w.started(id);
    await w.tick(30_000);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'stopped', routerReason: { code: 'uncertain' } });
    expect(w.attempts(id)).toHaveLength(1);
    await w.tick(30_000);
    expect(w.attempts(id)).toHaveLength(2);
  });

  it('a restart after the retry: not retried again', async () => {
    const { w, id } = await processing();
    lost(w);
    await w.settle();
    await w.tick(1_000);
    const starts = w.runner.of('start').length;
    w.restart();
    await w.settle();
    await w.tick(60_000);
    expect(w.attempts(id)).toHaveLength(2);
    expect(w.runner.of('start')).toHaveLength(starts);
    await w.started(id);
    expect(w.coordinator(id).routerState).toBe('processing');
  });

  it('the loss handed over only after a restart: retried by the new server, once', async () => {
    const { w, id } = await processing();
    w.hold();
    lost(w);
    await w.settle();
    expect(w.coordinator(id).routerState).toBe('processing');
    w.restart();
    await w.settle();
    await w.tick(1_000);
    await w.tick(1_000);
    expect(w.attempts(id)).toHaveLength(2);
    expect(w.attempts(id)[1]).toMatchObject({ via: 'replace', outcome: null });
    expect(w.coordinator(id).routerState).toBe('processing');
  });

  it('the server stops after the loss was stored: the new one retries at its first tick, once', async () => {
    const w = await scripted();
    const id = w.create();
    w.say(id, 'hello');
    await w.settle();
    w.router.play({ end: { failed: 'session_lost' } });
    w.coordinators.close();
    w.reopen().recover();
    await w.settle();
    expect(w.attempts(id)).toHaveLength(1);
    await w.tick(1_000);
    expect(w.attempts(id)).toHaveLength(2);
    expect(w.router.unplayed()).toEqual([expect.objectContaining({ batch: 1, n: 2, via: 'replace' })]);
    w.reopen().recover();
    await w.settle();
    await w.tick(1_000);
    expect(w.attempts(id)).toHaveLength(2);
    expect(w.coordinator(id).routerState).toBe('processing');
  });

  it('no look after the loss (it threw, or never ran): the next tick retries, once', async () => {
    const w = await scripted();
    const id = w.create();
    w.say(id, 'hello');
    await w.settle();
    w.router.play({ end: { failed: 'session_lost' } });
    w.coordinators.close();
    w.reopen();
    await w.settle();
    expect(w.attempts(id)).toHaveLength(1);
    await w.tick(1_000);
    expect(w.attempts(id)).toHaveLength(2);
    await w.tick(1_000);
    expect(w.attempts(id)).toHaveLength(2);
  });

  it('the device offline when the retry is made: its start kept, waiting; back, it goes once', async () => {
    const { w, id } = await processing();
    w.hold();
    lost(w);
    await w.settle();
    w.device.disconnect();
    await w.release();
    await w.tick(1_000);
    expect(w.attempts(id)[1]).toMatchObject({ via: 'replace', routerSession: 2 });
    const starts = w.runner.of('start').length;
    await w.tick(31_000);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'waiting', routerReason: { code: 'device_offline' } });
    w.device.connect(w.sessions);
    await w.settle();
    expect(w.runner.of('start')).toHaveLength(starts + 1);
    await w.started(id);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'processing', routerReason: null });
    expect(w.inputs(id)).toHaveLength(1);
    expect(w.attempts(id)).toHaveLength(2);
  });

  it('Claude paused when the retry is made: nothing starts until the pause is lifted, then it goes once', async () => {
    const { w, id } = await processing();
    w.device.crash();
    w.device.halt();
    w.device.connect(w.sessions);
    await w.settle();
    await w.tick(1_000);
    expect(w.attempts(id)[1]).toMatchObject({ via: 'replace', routerSession: 2 });
    expect(w.runner.of('start')).toHaveLength(1);
    await w.tick(31_000);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'waiting', routerReason: { code: 'claude_halted' } });
    expect(w.runner.of('start')).toHaveLength(1);
    w.device.unhalt();
    await w.tick(1_000);
    expect(w.runner.of('start')).toHaveLength(2);
    await w.started(id);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'processing', routerReason: null });
    expect(w.attempts(id)).toHaveLength(2);
  });
});

describe('the usage limit (spec case 12)', () => {
  it('not yet time: not refused; the same session, with what was done; hit again, waiting, one more in a row', async () => {
    const { w, id, sessionId } = await processing();
    w.device.emit(sessionId, claude.rateLimit(new Date('2026-12-01T15:00:00.000Z')));
    w.call(id, 'record_decision', { chose: 'Stripe', why: 'they use it' });
    await w.turn(id, { end: 'usage_limit' });
    expect(w.coordinator(id).routerReason).toMatchObject({ code: 'usage_limit', rearms: 0, manual: false });
    w.retry(id);
    await w.settle();
    expect(w.attempts(id)[1]).toMatchObject({ via: 'deliver', routerSession: 1 });
    expect(w.inputs(id, sessionId).at(-1)!.text).toContain('record_decision');
    await w.turn(id, { end: 'usage_limit' });
    expect(w.coordinator(id).routerReason).toMatchObject({ code: 'usage_limit', rearms: 1 });
    expect(w.thread(id).filter((entry) => entry.kind === 'system.event')).toHaveLength(2);
  });

  it('hit four times in a row: for a person, too many in a row; a retry still goes', async () => {
    const { w, id, sessionId } = await processing();
    w.device.emit(sessionId, claude.rateLimit(new Date('2026-12-01T15:00:00.000Z')));
    await w.turn(id, { end: 'usage_limit' });
    for (const rearms of [1, 2, 3]) {
      w.retry(id);
      await w.settle();
      await w.turn(id, { end: 'usage_limit' });
      expect(w.coordinator(id).routerReason).toMatchObject({ rearms });
    }
    expect(w.coordinator(id).routerReason).toMatchObject({
      code: 'usage_limit',
      manual: true,
      manualReason: 'rearm_cap',
      until: null,
    });
    w.retry(id);
    await w.settle();
    expect(w.coordinator(id).routerState).toBe('processing');
  });

  it('no reset time: for a person, why written, no time to continue; the retry goes all the same', async () => {
    const { w, id } = await processing();
    await w.turn(id, { end: 'usage_limit' });
    expect(w.coordinator(id).routerReason).toMatchObject({
      code: 'usage_limit',
      manual: true,
      manualReason: 'reset_unknown',
      until: null,
    });
    w.retry(id);
    await w.settle();
    expect(w.attempts(id)[1]).toMatchObject({ via: 'deliver' });
  });

  it('paused while waiting on the limit: nothing changes; a retry then waits for the pause, and goes after it', async () => {
    const { w, id, sessionId } = await processing();
    w.device.emit(sessionId, claude.rateLimit(new Date('2026-12-01T15:00:00.000Z')));
    await w.turn(id, { end: 'usage_limit' });
    const before = w.coordinator(id);
    w.device.halt();
    await w.tick(31_000);
    expect(w.coordinator(id)).toMatchObject({
      routerState: before.routerState,
      routerReason: before.routerReason,
      routerStateSince: before.routerStateSince,
    });
    w.retry(id);
    await w.settle();
    const sent = w.inputs(id).length;
    await w.tick(31_000);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'waiting', routerReason: { code: 'claude_halted' } });
    expect(w.inputs(id)).toHaveLength(sent);
    w.device.unhalt();
    await w.tick(1_000);
    await w.started(id);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'processing', routerReason: null });
    expect(w.attempts(id)).toHaveLength(2);
  });
});
