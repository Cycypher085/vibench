import { describe, expect, it } from '@vibench/test-kit';
import { planWait, type UsageLimitWait } from '../src/index.ts';
import type { RateLimitObservation } from '../src/items.ts';
import { claude, fail } from '../src/testing.ts';
import { eventsOf, running, sent, starts, stopSession, turn } from './support/flow.ts';
import { AUTO, DEVICE, kinds, rig, sendInput, type Rig } from './support/host.ts';
import { answer, ask, reply } from './support/requests.ts';

// Usage limits (kb/plans/coordinator/sessions-recovery.md「额度」, criterion 9). The rig's clock starts at
// 10:00:00Z and its random number is 0.5: a continue is 60 s after the reset (30 + 0.5 * 60), and at
// least a minute after the hit (5 minutes on the third continue in a row).

const MINUTE = 60_000;
const START = Date.parse('2026-12-01T10:00:00.000Z');
const at = (ms: number) => new Date(START + ms).toISOString();

/** The session's input hits the limit: claude reports the limit rejected (resetting at reset), then the turn ends on it. */
async function hit(r: Rig, id: string, text: string, reset: number | null = 30 * MINUTE): Promise<string> {
  const input = sendInput(r, id, text);
  await r.settle();
  const device = r.runner.device(DEVICE);
  device.emit(id, claude.rateLimit(reset === null ? null : new Date(START + reset)));
  device.emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, text)], end: 'usage_limit' }));
  await r.settle();
  return input;
}

/** The turn that takes the package's continue (or any input): taken and done. */
async function takes(r: Rig, id: string, text: string): Promise<void> {
  r.runner.device(DEVICE).emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, text)], reply: 'ok' }));
  await r.settle();
}

function limits(r: Rig) {
  return eventsOf(r, 'turn_ended').map((event) => event.limit);
}

describe('planWait, moved from the server as it was', () => {
  const now = at(0);
  const observed = (resetsAt: string | null): RateLimitObservation => ({
    status: 'rejected',
    resetsAt,
    window: 'five_hour',
    utilization: null,
    at: now,
  });
  const continuing = (rearms: number): UsageLimitWait => ({
    phase: 'continuing',
    hitAt: now,
    resetsAt: null,
    window: null,
    continueAt: null,
    manualReason: null,
    rearms,
  });
  const half = () => 0.5;

  it('the continue is 30–90 s after the reset, by the random number', () => {
    expect(planWait(null, observed(at(30 * MINUTE)), now, () => 0, false).continueAt).toBe(at(30 * MINUTE + 30_000));
    expect(planWait(null, observed(at(30 * MINUTE)), now, half, false).continueAt).toBe(at(31 * MINUTE));
    expect(planWait(null, observed(at(30 * MINUTE)), now, () => 1, false).continueAt).toBe(at(30 * MINUTE + 90_000));
  });

  it('a reset already past: a minute after the hit', () => {
    expect(planWait(null, observed(at(-10 * MINUTE)), now, half, false).continueAt).toBe(at(MINUTE));
  });

  it('the 24-hour horizon: exactly 24 hours is planned, a millisecond more is for a person', () => {
    expect(planWait(null, observed(at(24 * 60 * MINUTE)), now, half, false)).toMatchObject({ manualReason: null });
    expect(planWait(null, observed(at(24 * 60 * MINUTE + 1)), now, half, false)).toMatchObject({
      manualReason: 'beyond_horizon',
      continueAt: null,
      resetsAt: at(24 * 60 * MINUTE + 1),
    });
  });

  it('no reset time: for a person', () => {
    expect(planWait(null, observed(null), now, half, false)).toMatchObject({
      manualReason: 'reset_unknown',
      continueAt: null,
    });
    expect(planWait(null, null, now, half, false)).toMatchObject({ manualReason: 'reset_unknown', window: null });
  });

  it('hits in a row: the second and third count up (the third waits 5 minutes at least), the fourth is for a person', () => {
    const reset = observed(at(MINUTE));
    expect(planWait(null, reset, now, half, false)).toMatchObject({ rearms: 0, continueAt: at(2 * MINUTE) });
    expect(planWait(continuing(0), reset, now, half, false)).toMatchObject({ rearms: 1, continueAt: at(2 * MINUTE) });
    expect(planWait(continuing(1), reset, now, half, false)).toMatchObject({ rearms: 2, continueAt: at(5 * MINUTE) });
    expect(planWait(continuing(2), reset, now, half, false)).toMatchObject({ rearms: 3, manualReason: 'rearm_cap' });
  });
});

describe('a hit', () => {
  it('the turn_ended carries the plan; the session reads as waiting for it', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    await hit(r, id, 'one');
    expect(limits(r)).toEqual([
      { resetsAt: at(30 * MINUTE), continueAt: at(31 * MINUTE), manual: false, manualReason: null, rearms: 0 },
    ]);
    expect(eventsOf(r, 'turn_ended')[0]).toMatchObject({ outcome: 'usage_limit' });
    expect(r.sessions.get(id)?.wait).toEqual({
      kind: 'usage_limit',
      since: at(0),
      until: at(31 * MINUTE),
      manual: false,
      manualReason: null,
    });
  });

  it('a turn that does not hit carries no plan', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    expect(eventsOf(r, 'turn_ended')[0]).not.toHaveProperty('limit');
  });

  it('no reset time: for a person; the time never comes', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    await hit(r, id, 'one', null);
    expect(limits(r)).toEqual([
      { resetsAt: null, continueAt: null, manual: true, manualReason: 'reset_unknown', rearms: 0 },
    ]);
    await r.tick(24 * 60 * MINUTE);
    expect(sent(r, id)).toEqual(['one']);
    expect(r.sessions.get(id)?.wait).toMatchObject({ kind: 'usage_limit', manual: true });
  });
});

describe('the time comes, auto input on', () => {
  it('the continue goes with its origin; resumed is reported; the wait is over', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    await hit(r, id, 'one');
    await r.tick(31 * MINUTE - 1);
    expect(sent(r, id)).toEqual(['one']);
    await r.tick(1);
    expect(sent(r, id)).toEqual(['one', 'continue']);
    expect(eventsOf(r, 'resumed')).toEqual([expect.objectContaining({ wait: 'usage_limit', at: at(31 * MINUTE) })]);
    expect(eventsOf(r, 'resumed')[0]).not.toHaveProperty('waitSeq');
    expect(r.sessions.get(id)).toMatchObject({ wait: null, usage: { phase: 'continuing' } });
    const items = r.sessions.items(id).items.filter((item) => item.kind === 'user_message');
    expect(items.at(-1)).toMatchObject({ text: 'continue', origin: 'router' });
  });

  it('the process is gone by then: it comes back, and what goes is the continue, not the resume words', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    // At work when it hit (a task still running), then lost: its recovery yields to the limit.
    await hit(r, id, 'one');
    r.runner.device(DEVICE).emit(id, claude.background(1));
    await r.settle();
    r.runner.device(DEVICE).crash();
    r.runner.device(DEVICE).connect(r.sessions);
    await r.settle();
    expect(eventsOf(r, 'ended')).toMatchObject([{ reason: 'lost', lastEnd: { wasWorking: true } }]);
    expect(starts(r, id)).toHaveLength(1);
    expect(r.sessions.get(id)).toMatchObject({ recovering: false, wait: { kind: 'usage_limit' } });
    await r.tick(31 * MINUTE);
    expect(starts(r, id)).toHaveLength(2);
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    expect(sent(r, id)).toEqual(['one', 'continue']);
  });

  it('the time and a user’s input at the same moment: only one goes', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    await hit(r, id, 'one');
    r.clock.advance(31 * MINUTE);
    sendInput(r, id, 'go');
    await r.tick();
    await r.settle();
    expect(sent(r, id)).toEqual(['one', 'go']);
    expect(eventsOf(r, 'resumed')).toEqual([]);
  });

  it('stopped while it waits: no command when the time comes', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    await hit(r, id, 'one');
    stopSession(r, id);
    await r.settle();
    await r.tick(31 * MINUTE);
    expect(sent(r, id)).toEqual(['one']);
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.tick(MINUTE);
    expect(sent(r, id)).toEqual(['one']);
    expect(r.sessions.get(id)).toMatchObject({ wait: null, usage: null, recovering: false });
  });
});

describe('auto input off', () => {
  it('the plan is on the turn_ended; at the time nothing is sent and nothing reported', async () => {
    const r = await rig();
    const id = await running(r);
    await hit(r, id, 'one');
    const before = kinds(r.taken);
    await r.tick(2 * 60 * MINUTE);
    expect(sent(r, id)).toEqual(['one']);
    expect(kinds(r.taken)).toEqual([...before, 'settled']);
    expect(r.sessions.get(id)?.wait).toMatchObject({ kind: 'usage_limit' });
  });

  it('the user’s input goes before the time and counts as a continue: another hit counts up', async () => {
    const r = await rig();
    const id = await running(r);
    await hit(r, id, 'one');
    await hit(r, id, 'two');
    expect(sent(r, id)).toEqual(['one', 'two']);
    expect(limits(r).map((limit) => limit?.rearms)).toEqual([0, 1]);
  });

  it('an input to one for a person goes too', async () => {
    const r = await rig();
    const id = await running(r);
    await hit(r, id, 'one', null);
    sendInput(r, id, 'two');
    await r.settle();
    expect(sent(r, id)).toEqual(['one', 'two']);
    expect(r.sessions.get(id)).toMatchObject({ wait: null, usage: { phase: 'continuing' } });
  });

  it('the fourth hit in a row is for a person', async () => {
    const r = await rig();
    const id = await running(r);
    for (const text of ['one', 'two', 'three', 'four']) await hit(r, id, text, MINUTE);
    expect(limits(r).map((limit) => [limit?.rearms, limit?.manualReason])).toEqual([
      [0, null],
      [1, null],
      [2, null],
      [3, 'rearm_cap'],
    ]);
  });

  it('a turn that completes after a continue clears the plan: the next hit counts from 0', async () => {
    const r = await rig();
    const id = await running(r);
    await hit(r, id, 'one');
    sendInput(r, id, 'two');
    await r.settle();
    await takes(r, id, 'two');
    expect(r.sessions.get(id)?.usage).toBeNull();
    await hit(r, id, 'three');
    expect(limits(r).map((limit) => limit?.rearms)).toEqual([0, undefined, 0]);
  });
});

describe('the empty turn while it waits (claude-code-behavior L2)', () => {
  it('stored, but no turn_ended, not a turn, the wait as it was', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    await hit(r, id, 'one');
    const before = r.sessions.get(id)!;
    r.runner.device(DEVICE).emit(id, claude.emptyResult());
    await r.settle();
    expect(eventsOf(r, 'turn_ended')).toHaveLength(1);
    expect(r.sessions.currentTurn(id)).toBe(2);
    expect(r.sessions.get(id)).toMatchObject({ wait: before.wait, usage: before.usage });
    expect(r.sessions.items(id).items.filter((item) => item.kind === 'turn_end')).toHaveLength(2);
  });

  it('not waiting: the same empty result is a turn', async () => {
    const r = await rig();
    const id = await running(r);
    r.runner.device(DEVICE).emit(id, claude.emptyResult());
    await r.settle();
    expect(eventsOf(r, 'turn_ended')).toHaveLength(1);
  });
});

describe('an Issue’s session (policy.statusItems)', () => {
  const issue = { statusItems: true } as const;

  it('a user’s input ends the wait, as the old module’s endWait: the next hit counts from 0', async () => {
    const r = await rig();
    const id = await running(r, { policy: issue });
    await hit(r, id, 'one');
    sendInput(r, id, 'two');
    await r.settle();
    expect(sent(r, id)).toEqual(['one', 'two']);
    expect(r.sessions.get(id)).toMatchObject({ wait: null, usage: null });
    await hit(r, id, 'three');
    expect(limits(r).map((limit) => limit?.rearms)).toEqual([0, 0]);
  });

  it('the continue the time brings that fails ends the wait; the failure says why, the process’s text too', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO, policy: issue });
    await hit(r, id, 'one');
    r.runner.next('send', { ok: false, error: { code: 'spawn_failed', message: 'failed', detail: ' original failure\n' } });
    await r.tick(31 * MINUTE);
    await r.settle();
    expect(eventsOf(r, 'input_failed')).toMatchObject([{ error: { code: 'spawn_failed', detail: ' original failure\n' } }]);
    expect(r.sessions.get(id)).toMatchObject({ wait: null, usage: null });
    await r.tick(2 * 60 * MINUTE);
    expect(sent(r, id)).toEqual(['one', 'continue']);
  });

  it('the continue that no one answered ends the wait too', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO, policy: issue });
    await hit(r, id, 'one');
    r.runner.next('send', fail('command_timeout', 'no answer'));
    await r.tick(31 * MINUTE);
    await r.settle();
    expect(eventsOf(r, 'input_unknown')).toHaveLength(1);
    expect(r.sessions.get(id)).toMatchObject({ wait: null, usage: null });
  });

  it('the Agent at work by itself (native evidence) ends the wait, so that no continue goes to it; an empty turn does not', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO, policy: issue });
    await hit(r, id, 'one');
    r.runner.device(DEVICE).emit(id, claude.emptyResult());
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ usage: { phase: 'waiting' } });
    r.runner.device(DEVICE).emit(id, claude.text('working'));
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ wait: null, usage: null });
    await r.tick(2 * 60 * MINUTE);
    expect(sent(r, id)).toEqual(['one']);
  });

  it('the user’s answer to a question the process holds ends the wait too (it goes as the process’s reply, not an input)', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO, policy: issue, launch: { requests: 'ask' } });
    sendInput(r, id, 'one');
    await r.settle();
    ask(r, id, 'req-q');
    await r.settle();
    const device = r.runner.device(DEVICE);
    device.emit(id, claude.rateLimit(new Date(START + 30 * MINUTE)));
    device.emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'one')], end: 'usage_limit' }));
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ usage: { phase: 'waiting' } });
    answer(r, id, 'req-q', reply({ behavior: 'allow', updatedInput: { answers: { 'Which colour?': 'Red' } } }));
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ usage: null });
    await r.tick(2 * 60 * MINUTE);
    expect(sent(r, id)).toEqual(['one']);
  });

  it('a Coordinator’s session is as it was: the input is the continue, the failed continue leaves the plan', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    await hit(r, id, 'one');
    r.runner.next('send', fail('spawn_failed', 'failed'));
    await r.tick(31 * MINUTE);
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ usage: { phase: 'continuing' } });
  });
});
