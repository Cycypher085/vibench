import { describe, expect, it } from '@vibench/test-kit';
import type { EntryRow, FailReason, LimitPlan } from '../src/index.ts';
import { scripted } from './support/world.ts';

// Step 5 of kb/plans/coordinator/coordinator-loop.md「实施步骤」: the Router's four states and the table
// 「回报之后控制层做什么」, one case per row, on the scripted Router (its reports are the control layer's input).

const PLAN: LimitPlan = {
  resetsAt: '2026-12-01T15:00:00.000Z',
  continueAt: '2026-12-01T15:01:00.000Z',
  manual: false,
  manualReason: null,
  rearms: 1,
};

/** A coordinator whose Router got "hello" and is processing it. */
async function processing() {
  const w = await scripted();
  const id = w.create();
  w.say(id, 'hello');
  await w.settle();
  expect(w.coordinator(id).routerState).toBe('processing');
  return { w, id, sent: w.router.unplayed()[0]! };
}

const systemRecords = (entries: EntryRow[]) => entries.filter((entry) => entry.kind === 'system.event');

describe('after replied', () => {
  it('ends the attempt and the batch, records the reply, and the Router is idle', async () => {
    const { w, id } = await processing();
    w.router.play({ end: { replied: 'hi' } });
    await w.settle();
    expect(w.attempts(id)).toEqual([
      expect.objectContaining({ outcome: 'replied', sawTurnEnd: true, endedAt: expect.any(String) }),
    ]);
    expect(w.batches(id)[0]!.state).toBe('done');
    expect(w.thread(id).at(-1)).toMatchObject({
      kind: 'router.turn_end',
      content: { reply: 'hi' },
      byBatch: 1,
      byAttempt: 1,
      links: ['E:1'],
    });
    expect(w.coordinator(id)).toMatchObject({ routerState: 'idle', routerReason: null });
  });
});

describe('after failed on the usage limit', () => {
  it('waits for the usage limit, the plan written in at once, with one record for the user', async () => {
    const { w, id } = await processing();
    w.clock.advance(1_000);
    w.router.play({ end: { failed: 'usage_limit', sawTurnEnd: true, error: 'limit hit', limit: PLAN } });
    await w.settle();
    expect(w.attempts(id)).toEqual([
      expect.objectContaining({ outcome: 'failed', sawTurnEnd: true, reason: 'usage_limit', error: 'limit hit' }),
    ]);
    expect(w.batches(id)[0]!.state).toBe('processing');
    const records = systemRecords(w.thread(id));
    expect(records).toEqual([expect.objectContaining({ from: 'system', expects: null, inBatch: null })]);
    expect(w.coordinator(id)).toMatchObject({
      routerState: 'waiting',
      routerStateSince: '2026-12-01T10:00:01.000Z',
      routerReason: {
        code: 'usage_limit',
        until: PLAN.continueAt,
        resetsAt: PLAN.resetsAt,
        manual: false,
        manualReason: null,
        rearms: 1,
        error: 'limit hit',
        entry: records[0]!.seq,
      },
    });
    expect(records[0]!.content).toMatchObject({
      event: 'router_waiting',
      reason: { code: 'usage_limit', until: PLAN.continueAt },
    });
  });

  it('says why a person has to, with no time to wait for', async () => {
    const { w, id } = await processing();
    const plan = { ...PLAN, resetsAt: null, continueAt: null, manual: true, manualReason: 'reset_unknown' as const };
    w.router.play({ end: { failed: 'usage_limit', sawTurnEnd: true, limit: plan } });
    await w.settle();
    expect(w.coordinator(id).routerReason).toMatchObject({
      code: 'usage_limit',
      until: null,
      manual: true,
      manualReason: 'reset_unknown',
    });
  });
});

describe('after failed for any other reason', () => {
  it.each<[FailReason, boolean]>([
    ['turn_error', true],
    ['interrupted', true],
    ['session_halted', false],
    ['session_failed', false],
    ['session_stopped', false],
    ['recovery_failed', false],
    ['start_failed', false],
    ['input_failed', false],
  ])('%s: stopped with the reason and the error, one record', async (reason, sawTurnEnd) => {
    const { w, id } = await processing();
    w.router.play({ end: { failed: reason, sawTurnEnd, error: 'what it said' } });
    await w.settle();
    expect(w.attempts(id)).toEqual([
      expect.objectContaining({
        outcome: 'failed',
        sawTurnEnd,
        reason,
        error: 'what it said',
        endedAt: expect.any(String),
      }),
    ]);
    const records = systemRecords(w.thread(id));
    expect(records).toHaveLength(1);
    expect(records[0]!.content).toMatchObject({
      event: 'router_stopped',
      reason: { code: reason, error: 'what it said' },
    });
    expect(w.coordinator(id)).toMatchObject({
      routerState: 'stopped',
      routerReason: { code: reason, error: 'what it said', entry: records[0]!.seq },
    });
    expect(w.batches(id)[0]!.state).toBe('processing');
  });

  it('session_lost: the one record, then retried by itself in a new session at the next tick (10a)', async () => {
    const { w, id } = await processing();
    w.router.play({ end: { failed: 'session_lost', error: 'what it said' } });
    await w.settle();
    await w.tick(1_000);
    expect(w.attempts(id)).toEqual([
      expect.objectContaining({ n: 1, outcome: 'failed', reason: 'session_lost', error: 'what it said' }),
      expect.objectContaining({ n: 2, via: 'replace', outcome: null, endedAt: null }),
    ]);
    const records = systemRecords(w.thread(id));
    expect(records).toHaveLength(1);
    expect(records[0]!.content).toMatchObject({
      event: 'router_stopped',
      reason: { code: 'session_lost', error: 'what it said' },
    });
    expect(w.coordinator(id)).toMatchObject({ routerState: 'processing', routerReason: null });
    expect(w.router.unplayed()).toEqual([expect.objectContaining({ batch: 1, n: 2, via: 'replace' })]);
    // Lost again: the second retry in a new session; a third time: given up, for a person (10a).
    w.router.play({ end: { failed: 'session_lost' } });
    await w.settle();
    await w.tick(1_000);
    expect(w.attempts(id)).toHaveLength(3);
    w.router.play({ end: { failed: 'session_lost' } });
    await w.settle();
    await w.tick(1_000);
    expect(w.attempts(id)).toHaveLength(3);
    expect(w.coordinator(id)).toMatchObject({ routerState: 'stopped', routerReason: { code: 'session_lost', final: true } });
  });

  it('leaves out an error the event did not have', async () => {
    const { w, id } = await processing();
    w.router.play({ end: { failed: 'session_failed' } });
    await w.settle();
    expect(w.coordinator(id).routerReason).toMatchObject({ code: 'session_failed' });
    expect(w.coordinator(id).routerReason).not.toHaveProperty('error');
    expect(w.attempts(id)[0]!.error).toBeNull();
  });

  it('keeps the words said meanwhile until a person decides', async () => {
    const { w, id } = await processing();
    w.say(id, 'more');
    w.router.play({ end: { failed: 'turn_error', sawTurnEnd: true } });
    await w.settle();
    await w.tick(10_000);
    expect(w.batches(id)).toHaveLength(1);
    expect(w.thread(id).find((entry) => entry.seq === 2)!.inBatch).toBeNull();
  });
});

describe('after uncertain', () => {
  it('keeps the attempt open, marked, and the Router is stopped', async () => {
    const { w, id } = await processing();
    w.router.play({ end: { uncertain: true } });
    await w.settle();
    expect(w.attempts(id)).toEqual([expect.objectContaining({ outcome: 'uncertain', endedAt: null })]);
    const records = systemRecords(w.thread(id));
    expect(records).toHaveLength(1);
    expect(w.coordinator(id)).toMatchObject({
      routerState: 'stopped',
      routerReason: { code: 'uncertain', entry: records[0]!.seq },
    });
  });
});

describe('waiting for the device', () => {
  it("while processing: waits, with why and the wait's seq, one record; the attempt is as it was", async () => {
    const { w, id, sent } = await processing();
    w.clock.advance(30_000);
    w.router.waiting(sent, 'device_offline', 4);
    await w.settle();
    const records = systemRecords(w.thread(id));
    expect(records).toHaveLength(1);
    expect(records[0]!.content).toMatchObject({
      event: 'router_waiting',
      reason: { code: 'device_offline', waitSeq: 4 },
    });
    expect(w.coordinator(id)).toMatchObject({
      routerState: 'waiting',
      routerStateSince: '2026-12-01T10:00:30.000Z',
      routerReason: { code: 'device_offline', waitSeq: 4, entry: records[0]!.seq },
    });
    expect(w.attempts(id)).toEqual([expect.objectContaining({ outcome: null, endedAt: null })]);
  });

  it('the same wait with another reason: the reason and the seq change, the time and the record do not', async () => {
    const { w, id, sent } = await processing();
    w.router.waiting(sent, 'device_offline', 4);
    await w.settle();
    const before = w.coordinator(id);
    w.clock.advance(60_000);
    w.router.waiting(sent, 'claude_halted', 5);
    await w.settle();
    expect(systemRecords(w.thread(id))).toHaveLength(1);
    expect(w.coordinator(id)).toMatchObject({
      routerState: 'waiting',
      routerStateSince: before.routerStateSince,
      routerReason: { code: 'claude_halted', waitSeq: 5, entry: before.routerReason!.entry },
    });
  });

  it('resumed by the same wait: processing again, nothing recorded', async () => {
    const { w, id, sent } = await processing();
    w.router.waiting(sent, 'device_offline', 4);
    await w.settle();
    w.router.resumed(sent, 4);
    await w.settle();
    expect(w.coordinator(id)).toMatchObject({ routerState: 'processing', routerReason: null });
    expect(systemRecords(w.thread(id))).toHaveLength(1);
  });

  it('resumed by another wait, or while not waiting: nothing', async () => {
    const { w, id, sent } = await processing();
    w.router.resumed(sent, 3);
    await w.settle();
    expect(w.coordinator(id)).toMatchObject({ routerState: 'processing', routerReason: null });
    w.router.waiting(sent, 'device_offline', 4);
    w.router.resumed(sent, 3);
    await w.settle();
    expect(w.coordinator(id)).toMatchObject({ routerState: 'waiting', routerReason: { waitSeq: 4 } });
  });

  it('while stopped, or waiting for the usage limit, or with no attempt open: nothing', async () => {
    const stopped = await processing();
    stopped.w.router.play({ end: { uncertain: true } });
    stopped.w.router.waiting(stopped.sent, 'device_offline', 2);
    await stopped.w.settle();
    expect(stopped.w.coordinator(stopped.id).routerReason).toMatchObject({ code: 'uncertain' });

    const limited = await processing();
    limited.w.router.play({ end: { failed: 'usage_limit', sawTurnEnd: true, limit: PLAN } });
    limited.w.router.waiting(limited.sent, 'claude_halted', 2);
    await limited.w.settle();
    expect(limited.w.coordinator(limited.id).routerReason).toMatchObject({ code: 'usage_limit' });
    expect(systemRecords(limited.w.thread(limited.id))).toHaveLength(1);

    const done = await processing();
    done.w.router.play({ end: { replied: 'hi' } });
    await done.w.settle();
    done.w.router.waiting(done.sent, 'device_offline', 2);
    await done.w.settle();
    expect(done.w.coordinator(done.id)).toMatchObject({ routerState: 'idle', routerReason: null });
  });
});

describe('a stray turn', () => {
  it("is a reply of no batch, and the Router's state stays", async () => {
    const { w, id } = await processing();
    w.router.play({ end: { stray: 'by the way' } });
    await w.settle();
    expect(w.thread(id).at(-1)).toMatchObject({
      kind: 'router.turn_end',
      content: { reply: 'by the way' },
      byBatch: null,
      byAttempt: null,
    });
    expect(w.coordinator(id).routerState).toBe('processing');
    expect(w.attempts(id)).toEqual([expect.objectContaining({ outcome: null, endedAt: null })]);
  });
});

describe('a session that cannot be used', () => {
  it('is replaced by the next batch, the brief before it', async () => {
    const { w, id, sent } = await processing();
    w.router.play({ end: { replied: 'hi' } });
    await w.settle();
    w.router.unusable.add(sent.sessionId);
    w.say(id, 'again');
    await w.settle();
    const next = w.router.unplayed()[0]!;
    expect(next).toMatchObject({ batch: 2, n: 1, via: 'replace' });
    expect(next.sessionId).not.toBe(sent.sessionId);
    expect(next.text.startsWith('This is a new session of the Router.')).toBe(true);
    expect(next.text).toContain('Status of this Coordinator');
    expect(next.text.endsWith(w.batches(id)[1]!.text)).toBe(true);
    expect(w.routerSessions(id)).toEqual([
      expect.objectContaining({ n: 1, endedAt: expect.any(String) }),
      expect.objectContaining({ n: 2, endedAt: null }),
    ]);
    expect(w.attempts(id)[1]).toMatchObject({ via: 'replace', routerSession: 2 });
  });
});
