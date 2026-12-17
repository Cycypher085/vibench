import { describe, expect, it } from '@vibench/test-kit';
import { claude, fail } from '../src/testing.ts';
import { eventsOf, running, starts, stopSession, working } from './support/flow.ts';
import { AUTO, DEVICE, rig, sendInput, type Rig } from './support/host.ts';

// A stop fails the package's own words quietly (decision 4; kb/plans/coordinator/sessions-recovery.md
// 「包自己写的话在哪都不列」): no input_failed for them, and an ended does not list them in failed. The
// user's own inputs still fail as usual. Three cases: not claimed yet, the usage limit's continue queued
// (review cb-p4-rv R5: the device gone when its time comes, no recover yet to name it as the package's
// own); claimed, the start not out; the start out (stopped as any, the ended after it).

const MINUTE = 60_000;

/** Hit the usage limit (continue at 10:30), lost, the device gone when the time comes: the continue is queued. */
async function continueQueued(r: Rig): Promise<string> {
  const id = await running(r, { autoInput: AUTO });
  sendInput(r, id, 'one');
  await r.settle();
  r.runner.device(DEVICE).emit(id, claude.rateLimit(new Date(Date.parse('2026-12-01T10:30:00.000Z'))));
  r.runner.device(DEVICE).emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'one')], end: 'usage_limit' }));
  await r.settle();
  r.runner.device(DEVICE).crash();
  r.runner.device(DEVICE).connect(r.sessions);
  await r.settle();
  r.runner.device(DEVICE).disconnect();
  await r.tick(31 * MINUTE);
  expect(r.sessions.get(id)).toMatchObject({ status: 'ended', recovering: true, usage: { phase: 'continuing' } });
  return id;
}

const userMessages = (r: Rig, id: string) => r.sessions.items(id).items.filter((item) => item.kind === 'user_message');

describe('a stop before the continue is claimed', () => {
  it('the continue fails quietly: no input_failed', async () => {
    const r = await rig();
    const id = await continueQueued(r);
    stopSession(r, id);
    await r.settle();
    expect(userMessages(r, id).at(-1)).toMatchObject({ text: 'continue', origin: 'router', delivery: 'failed' });
    expect(eventsOf(r, 'input_failed')).toEqual([]);
  });

  it('an input of its user queued with it still fails with input_failed', async () => {
    const r = await rig();
    const id = await continueQueued(r);
    const two = sendInput(r, id, 'two');
    await r.settle();
    stopSession(r, id);
    await r.settle();
    expect(eventsOf(r, 'input_failed')).toMatchObject([{ input: two }]);
  });
});

/** Lost at work (auto input on), the Dispatcher back: the resume words queued and the start claimed (and refused). */
async function lostAtWork(r: Rig, refusal?: string): Promise<string> {
  const id = await running(r, { autoInput: AUTO });
  await working(r, id, 'one');
  if (refusal) r.runner.next('start', fail(refusal));
  r.runner.device(DEVICE).crash();
  r.runner.device(DEVICE).connect(r.sessions);
  await r.settle();
  return id;
}

const ownWords = (r: Rig, id: string, text: string) => userMessages(r, id).find((item) => item.text === text)!;

describe('a stop once the recovery is claimed', () => {
  it('its start not out: the resume words fail quietly; the user’s input with input_failed', async () => {
    // Refused with claude_halted, then held by the pause (as in halt-queue.test.ts): claimed, not out.
    const paused = { on: false };
    const r = await rig({ claudeBlocked: () => paused.on });
    const id = await lostAtWork(r, 'claude_halted');
    paused.on = true;
    await r.tick(MINUTE);
    expect(r.sessions.get(id)).toMatchObject({ status: 'starting' });
    expect(starts(r, id)).toHaveLength(2);
    const two = sendInput(r, id, 'two');
    await r.settle();
    stopSession(r, id);
    await r.settle();
    expect(ownWords(r, id, AUTO.resume.text)).toMatchObject({ origin: 'router', delivery: 'failed' });
    expect(eventsOf(r, 'input_failed')).toMatchObject([{ input: two }]);
    expect(eventsOf(r, 'ended')).toHaveLength(1);
  });

  it('its start out: stopped; the ended lists the user’s input, not the resume words, which fail quietly', async () => {
    const r = await rig();
    const id = await lostAtWork(r);
    expect(starts(r, id)).toHaveLength(2);
    const two = sendInput(r, id, 'two');
    await r.settle();
    stopSession(r, id);
    await r.settle();
    r.runner.device(DEVICE).emitAll(id, [claude.started(), claude.ended('stopped')]);
    await r.settle();
    const words = ownWords(r, id, AUTO.resume.text);
    expect(eventsOf(r, 'ended').at(-1)).toMatchObject({ reason: 'stopped', lastEnd: { failed: [two], queued: [] } });
    expect(eventsOf(r, 'ended').at(-1)?.lastEnd.failed).not.toContain(words.id);
    expect(words).toMatchObject({ origin: 'router', delivery: 'failed' });
    expect(eventsOf(r, 'input_failed')).toEqual([]);
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', recovering: false });
  });

  it('its start out with the usage limit’s continue: the ended does not list the continue', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    sendInput(r, id, 'one');
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.rateLimit(new Date(Date.parse('2026-12-01T10:30:00.000Z'))));
    r.runner.device(DEVICE).emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'one')], end: 'usage_limit' }));
    await r.settle();
    r.runner.device(DEVICE).crash();
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    await r.tick(31 * MINUTE);
    expect(starts(r, id)).toHaveLength(2);
    stopSession(r, id);
    await r.settle();
    r.runner.device(DEVICE).emitAll(id, [claude.started(), claude.ended('stopped')]);
    await r.settle();
    expect(eventsOf(r, 'ended').at(-1)).toMatchObject({ reason: 'stopped', lastEnd: { failed: [], queued: [] } });
    expect(ownWords(r, id, AUTO.continue.text)).toMatchObject({ delivery: 'failed' });
    expect(eventsOf(r, 'input_failed')).toEqual([]);
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', recovering: false });
  });
});

describe('a stop of a live process whose continue the device gone holds', () => {
  it('the ended does not list the continue; it fails quietly', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    sendInput(r, id, 'one');
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.rateLimit(new Date(Date.parse('2026-12-01T10:30:00.000Z'))));
    r.runner.device(DEVICE).emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'one')], end: 'usage_limit' }));
    await r.settle();
    r.runner.device(DEVICE).disconnect();
    await r.tick(31 * MINUTE);
    expect(r.sessions.get(id)).toMatchObject({ status: 'running', usage: { phase: 'continuing' } });
    stopSession(r, id);
    await r.settle();
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    expect(r.runner.order(id).at(-1)).toBe('stop');
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.settle();
    expect(eventsOf(r, 'ended').at(-1)).toMatchObject({ reason: 'stopped', lastEnd: { failed: [], queued: [] } });
    expect(ownWords(r, id, AUTO.continue.text)).toMatchObject({ delivery: 'failed' });
    expect(eventsOf(r, 'input_failed')).toEqual([]);
  });
});
