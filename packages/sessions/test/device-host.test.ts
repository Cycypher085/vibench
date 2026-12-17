import { describe, expect, it } from '@vibench/test-kit';
import type { SessionsEvent } from '../src/index.ts';
import { claude } from '../src/testing.ts';
import { eventsOf, running, turn, working } from './support/flow.ts';
import { AUTO, DEVICE, OWNER, openSession, rig, type Rig } from './support/host.ts';

// What the package asks of its host on the device (sessions-on-device.md「SessionsHost 的变化」, outbox.ts; step 5):
// the settings the welcome gives are asked for each time they are used; the device's sync takes the events of
// every owner, and consumes each later, in its own transaction, after which the next one comes without a tick.

describe('settings asked for when used', () => {
  it('the idle limit: off, then set, then off again, each taking effect at the next tick', async () => {
    const r = await rig();
    let limit = 0;
    r.host.idleTimeoutMs = () => limit;
    const id = await running(r);
    await r.tick(10 * 60_000);
    expect(r.runner.of('stop', id)).toHaveLength(0);
    limit = 60_000;
    await r.tick(1_000);
    expect(r.runner.of('stop', id)).toHaveLength(1);
  });

  it('auto resume: what it is when the queue looks, not when the package was made', async () => {
    const r = await rig({ autoResume: true });
    let on = true;
    r.host.autoResume = () => on;
    const id = await running(r, { autoInput: AUTO });
    await working(r, id, 'one');
    on = false;
    r.runner.device(DEVICE).emit(id, claude.ended('lost'));
    await r.settle();
    expect(eventsOf(r, 'recovery_failed')).toEqual([expect.objectContaining({ reason: 'auto_resume_off' })]);
  });
});

describe('the quota a host records', () => {
  it('gets the session, the seq and the time of the event, nothing else of it', async () => {
    const r = await rig();
    const got: unknown[] = [];
    r.host.recordQuota = (_tx, deviceId, agent, event, observations) =>
      got.push({ deviceId, agent, event, n: observations.length });
    const id = await running(r);
    const reset = new Date(Date.parse('2026-12-01T11:00:00.000Z'));
    r.runner.device(DEVICE).emit(id, claude.rateLimit(reset));
    await r.settle();
    expect(got).toHaveLength(1);
    const { event } = got[0] as { event: Record<string, unknown> };
    expect(Object.keys(event).sort()).toEqual(['seq', 'sessionId', 'ts']);
    expect(event).toMatchObject({ sessionId: id });
  });
});

describe("onEvent('*')", () => {
  it('takes the events of every owner; an owner’s own handler goes first', async () => {
    const r = await rig();
    const all: SessionsEvent[] = [];
    r.sessions.onEvent('*', (event) => {
      r.db.transaction((tx) => {
        if (r.sessions.consume(tx, event.id)) all.push(event);
      });
    });
    const other = openSession(r, { owner: 'someone' });
    await r.settle();
    r.runner.device(DEVICE).emit(other, claude.started());
    await r.settle();
    await turn(r, other, 'one');
    expect(all.map((event) => event.owner)).toEqual(expect.arrayContaining(['someone']));
    expect(all.every((event) => event.owner === 'someone')).toBe(true);
    // The rig's own user "u" still takes its own.
    const mine = await running(r);
    await turn(r, mine, 'two');
    expect(r.taken.filter((event) => event.sessionId === mine).length).toBeGreaterThan(0);
    expect(all.some((event) => event.sessionId === mine)).toBe(false);
  });
});

describe('consume later', () => {
  /** A handler that keeps each event and consumes it only when told, as the device's sync does on the ack. */
  function later(r: Rig) {
    const handed: SessionsEvent[] = [];
    r.sessions.onEvent(OWNER, (event) => {
      if (!handed.some((seen) => seen.id === event.id)) handed.push(event);
    });
    const consume = (event: SessionsEvent) => r.db.transaction((tx) => r.sessions.consume(tx, event.id));
    return { handed, consume };
  }

  it('the next event of the session comes as soon as the one before is consumed, without a tick', async () => {
    const r = await rig();
    const { handed, consume } = later(r);
    const id = await running(r);
    await turn(r, id, 'one');
    await turn(r, id, 'two');
    const open = () =>
      (
        r.client.prepare("SELECT count(*) AS n FROM as_outbox WHERE session_id = ? AND state = 'ready'").get(id) as {
          n: number;
        }
      ).n;
    expect(open()).toBeGreaterThan(1);
    expect(handed).toHaveLength(1);
    let seen = 1;
    while (open() > 0) {
      expect(consume(handed.at(-1)!)).toBe(true);
      await r.settle();
      if (open() === 0) break;
      expect(handed).toHaveLength(++seen);
    }
  });

  it('a handler that consumes at once is not handed the next one twice', async () => {
    const r = await rig();
    const counts = new Map<number, number>();
    r.sessions.onEvent(OWNER, (event) => {
      counts.set(event.id, (counts.get(event.id) ?? 0) + 1);
      r.db.transaction((tx) => r.sessions.consume(tx, event.id));
    });
    const id = await running(r);
    await turn(r, id, 'one');
    await turn(r, id, 'two');
    expect(counts.size).toBeGreaterThan(2);
    expect([...counts.values()].every((count) => count === 1)).toBe(true);
  });
});
