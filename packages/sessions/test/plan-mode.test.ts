import { describe, expect, it } from '@vibench/test-kit';
import { claude } from '../src/testing.ts';
import { DEVICE, openSession, rig, sendInput } from './support/host.ts';
import { play } from './support/play.ts';
import { ofKind } from './support/requests.ts';

// Plan mode (issue-on-sessions.md 问题 2「请求」): launch.planMode starts the session in it, and every resume again;
// the plans claude hands in wait for the session's user like its questions.

describe('plan mode', () => {
  it('the start goes in plan mode, and the resume after the process went away too', async () => {
    const r = await rig();
    const id = openSession(r, { launch: { requests: 'ask', planMode: true } });
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.started({ agentSessionId: 'claude-1' }));
    sendInput(r, id, 'plan it');
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.ended('lost'));
    await r.settle();
    sendInput(r, id, 'go on');
    await r.settle();
    const starts = r.runner.of('start').map((command) => command.payload as { planMode: boolean; resume?: unknown });
    expect(starts).toHaveLength(2);
    expect(starts.map((start) => start.planMode)).toEqual([true, true]);
    expect(starts[1]!.resume).toBeDefined();
  });

  it('without it the start is not in plan mode', async () => {
    const r = await rig();
    openSession(r, { launch: { requests: 'ask' } });
    await r.settle();
    expect(r.runner.of('start').map((command) => (command.payload as { planMode: boolean }).planMode)).toEqual([false]);
  });

  it('recorded (claude-plan): both plans wait for the user and are answered, the permissions after it are allowed by the device', async () => {
    const r = await rig();
    const played = await play(r, 'claude-plan', { launch: { requests: 'ask', planMode: true } });
    const requests = r.sessions
      .items(played.sessionId, { limit: 500 })
      .items.filter((item) => item.kind === 'request') as {
      requestId: string;
      state: string;
      request: { kind: string };
      decision?: unknown;
    }[];
    expect(requests.map((item) => [item.request.kind, item.state])).toEqual([
      ['plan', 'answered'],
      ['plan', 'answered'],
      ['permission', 'answered'],
      ['permission', 'answered'],
    ]);
    expect(requests.slice(2).map((item) => item.decision)).toEqual([
      { allow: true, auto: true },
      { allow: true, auto: true },
    ]);
    expect(ofKind(r.taken, 'request').map((event) => [event.requestKind, event.native])).toEqual([
      ['plan', true],
      ['plan', true],
    ]);
    expect(ofKind(r.taken, 'request_closed').map((event) => [event.request, event.state, event.reason])).toEqual(
      requests.slice(0, 2).map((item) => [item.requestId, 'answered', 'answered']),
    );
    // Its turn ended normally once the plan was approved.
    expect(ofKind(r.taken, 'turn_ended').map((event) => event.outcome)).toEqual(['completed']);
  });
});
