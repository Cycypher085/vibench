import { describe, expect, it } from '@vibench/test-kit';
import { SessionsError } from '../src/host.ts';
import { claude } from '../src/testing.ts';
import { DEVICE, openSession, rig } from './support/host.ts';
import { ofKind, requestOf } from './support/requests.ts';

// addRequest (issue-on-sessions.md「对外接口」, I11): the session's user adds a request that is not native to its
// timeline (the Reporter's plan). The device writes it; the request event carries its item's number.

const PLAN = { kind: 'plan' as const, native: false, via: 'reporter' as const, plan: { plan: '1. change\n2. test' } };

describe('adding a request', () => {
  it('writes the item and a request event with its number, not native; the session is not asking', async () => {
    const r = await rig();
    const id = openSession(r, { launch: { requests: 'ask' } });
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    r.db.transaction((tx) => r.sessions.addRequest(tx, id, { requestId: 'plan_report_1', request: PLAN }));
    await r.settle();
    const item = requestOf(r, id, 'plan_report_1');
    expect(item).toMatchObject({ kind: 'request', state: 'pending', toolName: 'Plan', request: PLAN });
    expect(ofKind(r.taken, 'request')).toEqual([
      expect.objectContaining({ request: 'plan_report_1', item: item.id, requestKind: 'plan', native: false, turn: 1 }),
    ]);
    expect(r.sessions.get(id)?.asking).toBe(0);
    // Nothing goes to the device's process.
    expect(r.runner.of('answer')).toEqual([]);
  });

  it('the same request id again changes nothing', async () => {
    const r = await rig();
    const id = openSession(r);
    await r.settle();
    for (let i = 0; i < 2; i++)
      r.db.transaction((tx) => r.sessions.addRequest(tx, id, { requestId: 'plan_report_1', request: PLAN }));
    await r.settle();
    expect(r.sessions.items(id).items.filter((item) => item.kind === 'request')).toHaveLength(1);
    expect(ofKind(r.taken, 'request')).toHaveLength(1);
  });

  it('a session that declines its requests and one that has ended take it too', async () => {
    const r = await rig();
    const id = openSession(r);
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.started());
    r.runner.device(DEVICE).emit(id, claude.ended('exited', { exitCode: 0 }));
    await r.settle();
    r.db.transaction((tx) => r.sessions.addRequest(tx, id, { requestId: 'plan_report_2', request: PLAN }));
    await r.settle();
    expect(requestOf(r, id, 'plan_report_2')).toMatchObject({ state: 'pending' });
    expect(ofKind(r.taken, 'request')).toHaveLength(1);
    // It does not bring the session back.
    expect(r.runner.of('start')).toHaveLength(1);
  });

  it('a session it does not know: not_found', () =>
    rig().then((r) =>
      expect(() =>
        r.db.transaction((tx) => r.sessions.addRequest(tx, 'as_none', { requestId: 'x', request: PLAN })),
      ).toThrow(SessionsError),
    ));
});

describe('adding a request to a dead session (review rl-p6-rev1 S5)', () => {
  it('is refused as session_dead, as send is', async () => {
    const r = await rig();
    const id = openSession(r);
    await r.settle();
    r.client.prepare('update as_sessions set dead = 1 where id = ?').run(id);
    expect(() =>
      r.db.transaction((tx) => r.sessions.addRequest(tx, id, { requestId: 'plan_report_1', request: PLAN })),
    ).toThrow(expect.objectContaining({ code: 'session_dead' }));
  });
});
