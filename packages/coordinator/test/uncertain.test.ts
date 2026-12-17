import { describe, expect, it } from '@vibench/test-kit';
import { claude } from '@vibench/sessions/testing';
import { type Seam, seam } from './support/world.ts';

// Step 8 of kb/plans/coordinator/coordinator-loop.md「实施步骤」: after uncertain, the three ways on; an
// attribution only inferred is not taken; stray. On the seam (spec case 6): the input went out, the
// server restarted before its receipt.

const records = (w: Seam, id: string) => w.thread(id).filter((entry) => entry.kind === 'system.event');

/** "hello" went out; the server restarts before the receipt; the device connects again, with the echo or not. */
async function restartedBeforeReceipt(echo: boolean) {
  const w = await seam();
  const id = w.create();
  w.say(id, 'hello');
  await w.settle();
  w.runner.hold('send');
  await w.started(id);
  const sessionId = w.current(id);
  const [input] = w.inputs(id);
  w.restart({ connect: false });
  w.runner.release('send');
  if (echo) w.device.emitAll(sessionId, claude.taken(input!.inputId, 'hello'));
  // Until the device has resent what it has, nothing is known: the Router is still processing.
  expect(w.coordinator(id)).toMatchObject({ routerState: 'processing', routerReason: null });
  w.device.connect(w.sessions);
  await w.settle();
  return { w, id, sessionId, inputId: input!.inputId };
}

describe('the resent messages have the input', () => {
  it('processing all along, never stopped; the reply is taken, idle', async () => {
    const { w, id, sessionId, inputId } = await restartedBeforeReceipt(true);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'processing', routerReason: null });
    w.device.emitAll(sessionId, [claude.text('hi'), claude.result({ inputs: [inputId], reply: 'hi' })]);
    await w.settle();
    expect(w.coordinator(id).routerState).toBe('idle');
    expect(records(w, id)).toEqual([]);
    expect(w.attempts(id)).toEqual([expect.objectContaining({ outcome: 'replied' })]);
  });
});

describe('they do not: uncertain, then', () => {
  it('stopped, not known whether it arrived, the attempt open', async () => {
    const { w, id } = await restartedBeforeReceipt(false);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'stopped', routerReason: { code: 'uncertain' } });
    expect(w.attempts(id)).toEqual([expect.objectContaining({ outcome: 'uncertain', endedAt: null })]);
    expect(records(w, id)).toHaveLength(1);
  });

  it('its reply comes, the turn listing the input: taken, the batch done, idle', async () => {
    const { w, id, sessionId, inputId } = await restartedBeforeReceipt(false);
    w.device.emitAll(sessionId, claude.turn({ inputs: [inputId], reply: 'late but here' }));
    await w.settle();
    expect(w.coordinator(id)).toMatchObject({ routerState: 'idle', routerReason: null });
    expect(w.attempts(id)).toEqual([expect.objectContaining({ outcome: 'replied', endedAt: expect.any(String) })]);
    expect(w.batches(id)).toEqual([expect.objectContaining({ state: 'done' })]);
    expect(w.thread(id).at(-1)).toMatchObject({
      kind: 'router.turn_end',
      byBatch: 1,
      content: { reply: 'late but here' },
    });
  });

  it("a turn listing the input ends in an error: failed, the turn's end seen", async () => {
    const { w, id, sessionId, inputId } = await restartedBeforeReceipt(false);
    w.device.emitAll(sessionId, claude.turn({ inputs: [inputId], end: 'error', errorText: 'API Error: 529' }));
    await w.settle();
    expect(w.coordinator(id)).toMatchObject({
      routerState: 'stopped',
      routerReason: { code: 'turn_error', error: 'API Error: 529' },
    });
    expect(w.attempts(id)).toEqual([
      expect.objectContaining({
        outcome: 'failed',
        reason: 'turn_error',
        sawTurnEnd: true,
        endedAt: expect.any(String),
      }),
    ]);
  });

  it('its reply comes, the turn not listing what it took (inferred): not taken; a reply of no batch, still stopped', async () => {
    const { w, id, sessionId, inputId } = await restartedBeforeReceipt(false);
    w.device.emitAll(sessionId, claude.turn({ inputs: [inputId], listInputs: false, reply: 'probably for you' }));
    await w.settle();
    expect(w.thread(id).at(-1)).toMatchObject({
      kind: 'router.turn_end',
      byBatch: null,
      content: { reply: 'probably for you' },
    });
    expect(w.coordinator(id)).toMatchObject({ routerState: 'stopped', routerReason: { code: 'uncertain' } });
    expect(w.attempts(id)).toEqual([expect.objectContaining({ outcome: 'uncertain', endedAt: null })]);
    expect(records(w, id)).toHaveLength(1);
    w.retry(id);
    await w.settle();
    expect(w.attempts(id)[1]).toMatchObject({ via: 'replace', routerSession: 2 });
  });

  it("retried first: a new session takes the brief, batch and calls; the old one's reply and calls count for nothing", async () => {
    const { w, id, sessionId, inputId } = await restartedBeforeReceipt(false);
    w.call(id, 'record_decision', { chose: 'Stripe', why: 'they use it' });
    w.retry(id);
    await w.settle();
    const fresh = w.current(id);
    expect(fresh).not.toBe(sessionId);
    expect(w.runner.of('stop', sessionId)).toHaveLength(1);
    await w.started(id);
    const text = w.inputs(id)[0]!.text;
    expect(text.indexOf('This is a new session of the Router.')).toBe(0);
    expect(text).toContain('Status of this Coordinator');
    expect(text).toContain('hello');
    expect(text).toContain('record_decision');
    const before = w.thread(id).length;
    expect(w.call(id, 'record_decision', { chose: 'Old', why: 'old' }, sessionId)).toMatchObject({ ok: false });
    w.device.emitAll(sessionId, claude.turn({ inputs: [inputId], reply: 'from the old session' }));
    await w.settle();
    expect(w.thread(id)).toHaveLength(before);
    expect(w.attempts(id)[1]).toMatchObject({ outcome: null, endedAt: null, routerSession: 2 });
    expect(w.coordinator(id)).toMatchObject({ routerState: 'processing', routerReason: null });
    await w.turn(id, { reply: 'from the new one' });
    expect(w.coordinator(id).routerState).toBe('idle');
    expect(w.thread(id).at(-1)).toMatchObject({ byBatch: 1, byAttempt: 2, content: { reply: 'from the new one' } });
  });
});

describe('a turn no attempt brought about (spec case 15)', () => {
  it('a reply of no batch; the Router as it was', async () => {
    const w = await seam();
    const id = w.create();
    w.say(id, 'hello');
    await w.settle();
    await w.started(id);
    await w.turn(id, { reply: 'hi' });
    const before = w.coordinator(id);
    w.device.emitAll(w.current(id), claude.turn({ reply: 'on my own' }));
    await w.settle();
    expect(w.thread(id).at(-1)).toMatchObject({
      kind: 'router.turn_end',
      byBatch: null,
      byAttempt: null,
      content: { reply: 'on my own' },
    });
    expect(w.coordinator(id)).toMatchObject({
      routerState: before.routerState,
      routerStateSince: before.routerStateSince,
    });
  });
});
