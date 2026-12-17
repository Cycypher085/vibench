import { describe, expect, it, vi } from '@vibench/test-kit';
import { asEvents } from '../src/index.ts';
import { codex, type NativeEvent } from '../src/testing.ts';
import { DEVICE, openSession, rig } from './support/host.ts';
import { play } from './support/play.ts';
import { ofKind } from './support/requests.ts';

// Codex in plan mode (issue-on-sessions.md「Codex 的 plan」, the server's agent-plans.ts): the plan it wrote in a turn
// becomes a plan request once that turn completed. Not native: nobody's process waits on it.

const plan = (turnId: string, id: string, text: string): NativeEvent => ({
  name: 'session.message',
  payload: {
    message: {
      method: 'item/completed',
      params: { threadId: 'codex-thread', turnId, item: { type: 'plan', id, text } },
    },
  },
});

const plans = (r: Awaited<ReturnType<typeof rig>>, sessionId: string) =>
  r.sessions.items(sessionId, { limit: 500 }).items.filter((item) => item.kind === 'request') as {
    requestId: string;
    state: string;
    request: { kind: string; native: boolean; plan: { plan: string } };
  }[];

async function codexSession(r: Awaited<ReturnType<typeof rig>>, launch: Record<string, unknown>) {
  const id = openSession(r, { agent: 'codex', launch });
  await r.settle();
  r.runner
    .device(DEVICE)
    .emit(id, { name: 'session.started', payload: { agentSessionId: 'codex-thread', cwd: '/tmp/work' } });
  await r.settle();
  return id;
}

describe('Codex’s plan in plan mode', () => {
  it('recorded (codex-plan): each completed turn’s plan is a request that waits for the user, told, not native, not held', async () => {
    const r = await rig();
    const played = await play(r, 'codex-plan', { launch: { requests: 'ask', planMode: true } });
    const requests = plans(r, played.sessionId);
    expect(requests.map((item) => [item.request.kind, item.request.native, item.state])).toEqual([
      ['plan', false, 'pending'],
      ['plan', false, 'pending'],
    ]);
    expect(requests[0]!.request.plan.plan).toContain('hello.txt');
    expect(requests.every((item) => /^plan_\d+_/.test(item.requestId))).toBe(true);
    expect(ofKind(r.taken, 'request').map((event) => [event.request, event.requestKind, event.native])).toEqual(
      requests.map((item) => [item.requestId, 'plan', false]),
    );
    expect(r.sessions.get(played.sessionId)?.asking).toBe(0);
  });

  it('not in plan mode: no request', async () => {
    const r = await rig();
    const played = await play(r, 'codex-plan', { launch: { requests: 'ask' } });
    expect(plans(r, played.sessionId)).toEqual([]);
  });

  it('a turn that failed leaves its plan out; the next turn’s plan is the one, its text exactly', async () => {
    const r = await rig();
    const id = await codexSession(r, { requests: 'ask', planMode: true });
    const text = '  # Plan\n\nDo work.  \n\n';
    r.runner.device(DEVICE).emitAll(id, [codex.turnStarted('codex-thread', 't1'), plan('t1', 'p1', text)]);
    await r.settle();
    expect(plans(r, id)).toEqual([]);
    r.runner.device(DEVICE).emit(id, codex.turnCompleted('codex-thread', 't1', 'failed', 'failure'));
    await r.settle();
    expect(plans(r, id)).toEqual([]);
    r.runner
      .device(DEVICE)
      .emitAll(id, [
        codex.turnStarted('codex-thread', 't2'),
        plan('t2', 'p2', text),
        codex.turnCompleted('codex-thread', 't2'),
      ]);
    await r.settle();
    expect(plans(r, id).map((item) => item.request.plan.plan)).toEqual([text]);
    // A new turn leaves it waiting.
    r.runner.device(DEVICE).emit(id, codex.turnStarted('codex-thread', 't3'));
    await r.settle();
    expect(plans(r, id).map((item) => item.state)).toEqual(['pending']);
  });

  it('a turn that completed without a plan of its own does not take an earlier turn’s', async () => {
    const r = await rig();
    const id = await codexSession(r, { requests: 'ask', planMode: true });
    r.runner
      .device(DEVICE)
      .emitAll(id, [
        codex.turnStarted('codex-thread', 't1'),
        plan('t1', 'p1', 'one'),
        codex.turnCompleted('codex-thread', 't1', 'interrupted'),
        codex.turnStarted('codex-thread', 't2'),
        codex.turnCompleted('codex-thread', 't2'),
      ]);
    await r.settle();
    expect(plans(r, id)).toEqual([]);
  });
  // The device keeps the raw events and pages back through them from the turn's end (requests.ts eventsBefore), as the
  // server's old module did (review rl-p6-rev8 B3): a turn's end reads one page past a long history, and the plan a
  // turn named is found past the first page.
  it('pages back through the raw events: one page past a long history, a plan found across pages', async () => {
    const r = await rig();
    const id = await codexSession(r, { requests: 'ask', planMode: true });
    const device = r.runner.device(DEVICE);
    const ignored = (): NativeEvent => ({
      name: 'session.message',
      payload: { message: { method: 'ignored', params: { threadId: 'codex-thread', output: 'old output' } } },
    });
    device.emitAll(id, Array.from({ length: 160 }, ignored));
    device.emit(id, codex.turnStarted('codex-thread', 'current'));
    await r.settle();
    const reads = vi.spyOn(asEvents.payload, 'mapFromDriverValue');
    device.emit(id, codex.turnCompleted('codex-thread', 'current'));
    await r.settle();
    expect(reads.mock.calls.length).toBeGreaterThan(0);
    expect(reads.mock.calls.length).toBeLessThanOrEqual(64);
    reads.mockRestore();
    device.emitAll(id, [codex.turnStarted('codex-thread', 'next'), plan('next', 'p', 'paged plan')]);
    device.emitAll(id, Array.from({ length: 70 }, ignored));
    device.emit(id, codex.turnCompleted('codex-thread', 'next'));
    await r.settle();
    expect(plans(r, id).map((item) => item.request.plan.plan)).toEqual(['paged plan']);
  });
});
