import { and, eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from '@vibench/test-kit';
import { asCommands, asReplicaItems } from '../src/remote/schema.ts';
import { claude } from '../src/testing.ts';
import type { SessionChange, SessionsEvent } from '../src/types.ts';
import { deviceDb } from './support/db.ts';
import { copyOf, DEVICE, ProxyWorld, removeCopies, rowsOf } from './support/proxy.ts';

// The review of step 8 (kb/reviews/2026-12-09-rl-p5-s8-rev.md), one example each: B2–B4 and S1–S3 (B1 is in
// proxy-credentials, B5 mended where the tests were). Each was seen failing before the fix.

afterAll(removeCopies);

async function world(): Promise<ProxyWorld> {
  const w = await ProxyWorld.create();
  w.connect();
  await w.settle();
  return w;
}

async function running(w: ProxyWorld, options: Parameters<ProxyWorld['open']>[0] = {}): Promise<string> {
  const id = w.open(options);
  await w.settle();
  w.started(id);
  w.emit(id, claude.turn({ reply: 'ready' }));
  await w.tick(5_000);
  return id;
}

const of = <K extends SessionsEvent['kind']>(events: SessionsEvent[], kind: K) =>
  events.filter((event): event is Extract<SessionsEvent, { kind: K }> => event.kind === kind);
const waits = (w: ProxyWorld) =>
  w
    .taken()
    .flatMap((event) =>
      event.kind === 'waiting' || event.kind === 'resumed' ? [`${event.kind}:${event.wait}:${event.waitSeq}`] : [],
    );

/** Runs `act` with the session's frames lost, then the device's store goes back to before it. */
async function lostWithStore(w: ProxyWorld, id: string, act: () => void): Promise<void> {
  const before = copyOf(w.store);
  w.dropUp = (frame) => frame.kind !== 'sessions.synced' && 'sessionId' in frame && frame.sessionId === id;
  act();
  await w.settle();
  w.dropUp = undefined;
  w.restartDevice(before);
  await w.tick(1_000);
}

describe('B2: a command run, its answer lost, sent again with the wait: the device ends the wait', () => {
  it('a running session: one resumed with the proxy number', async () => {
    const w = await world();
    const id = await running(w);
    w.holdAnswer = (name) => name === 'sessions.send';
    const input = w.send(id, 'hello');
    await w.settle();
    w.disconnect();
    w.holdAnswer = undefined;
    await w.settle();
    await w.tick(31_000);
    expect(waits(w)).toEqual(['waiting:device_offline:-1']);
    w.connect();
    await w.tick(1_000);
    expect(w.commands.filter((command) => command.name === 'sessions.send').at(-1)?.payload).toMatchObject({
      wait: { waitSeq: -1 },
    });
    expect(waits(w)).toEqual(['waiting:device_offline:-1', 'resumed:device_offline:-1']);
    expect(w.syncRow(id)?.offline).toBe(null);
    expect(rowsOf(w, id).device.session?.offline).toBe(null);
    expect(w.device.runner.of('send', id).map((command) => (command.payload as { inputId: string }).inputId)).toEqual([
      input,
    ]);
  });

  it('a session that has ended meanwhile, with nothing to do: the resumed comes at once', async () => {
    const w = await world();
    const id = await running(w);
    w.holdAnswer = (name) => name === 'sessions.send';
    const input = w.send(id, 'hello');
    await w.settle();
    w.disconnect();
    w.holdAnswer = undefined;
    await w.settle();
    // While away, the agent answers it and the process ends; the session has nothing left to do.
    w.emit(id, claude.turn({ inputs: [input], reply: 'done' }));
    w.emit(id, [claude.ended('lost')]);
    await w.tick(31_000);
    expect(w.device.sessions.get(id)).toMatchObject({ status: 'ended', recovering: false });
    expect(waits(w)).toEqual(['waiting:device_offline:-1']);
    w.connect();
    await w.tick(1_000);
    expect(waits(w)).toEqual(['waiting:device_offline:-1', 'resumed:device_offline:-1']);
    expect(rowsOf(w, id).device.session?.offline).toBe(null);
  });
});

describe('B3: the server back to a snapshot from before a stop it saw: no stop again', () => {
  for (const reconnected of [true, false])
    it(`stopped${reconnected ? ', reconnected' : ''}, snapshot, brought back by an input, server back: it keeps running`, async () => {
      const w = await world();
      const id = await running(w);
      w.stop(id);
      await w.settle();
      w.emit(id, [claude.ended('stopped')]);
      await w.tick(1_000);
      if (reconnected) {
        w.disconnect();
        w.connect();
        await w.settle();
      }
      const snapshot = copyOf(w.server);
      w.send(id, 'resume work');
      await w.tick(1_000);
      w.started(id);
      await w.settle();
      expect(w.device.sessions.get(id)).toMatchObject({ status: 'running', stopRequested: false });
      w.restartServer(snapshot);
      await w.tick(1_000);
      expect(w.commandRows(id).filter((row) => row.kind === 'stop')).toHaveLength(1);
      expect(w.device.runner.of('stop', id)).toHaveLength(1);
      expect(w.device.sessions.get(id)).toMatchObject({ status: 'running', stopRequested: false });
      const rows = rowsOf(w, id);
      expect(rows.replica).toEqual(rows.device);
    });
});

describe('B4: the device loses its store while an answer is on its way: each input once, none it handled', () => {
  it('an input in the replica, queued, its answer not back: listed once', async () => {
    const w = await world();
    w.device.runner.hold('start');
    const id = w.open();
    await w.settle();
    w.holdAnswer = (name) => name === 'sessions.send';
    const input = w.send(id, 'queued on the device, answer lost');
    await w.settle();
    w.holdAnswer = undefined;
    expect(rowsOf(w, id).replica.items.map((item) => item.inputUuid)).toEqual([input]);
    expect(w.commandRows(id).at(-1)?.state).toBe('sent');
    w.restartDevice(await deviceDb());
    await w.tick(1_000);
    expect(of(w.taken(), 'recovery_failed').map((event) => event.inputs)).toEqual([[input]]);
  });

  it('an input the agent got, its answer not back: in ended.lastEnd.handed, not in recovery_failed', async () => {
    const w = await world();
    const id = await running(w);
    w.holdAnswer = (name) => name === 'sessions.send';
    const input = w.send(id, 'handed, answer lost');
    await w.settle();
    w.emit(id, claude.taken(input, 'handed, answer lost'));
    await w.settle();
    w.holdAnswer = undefined;
    expect(w.commandRows(id).at(-1)?.state).toBe('sent');
    w.restartDevice(await deviceDb());
    await w.tick(1_000);
    expect(of(w.taken(), 'ended').at(-1)?.lastEnd.handed).toEqual([input]);
    expect(of(w.taken(), 'recovery_failed').map((event) => event.inputs)).toEqual([[]]);
  });
});

describe('S1: a stop goes on being the stop when an interrupt or a refused input comes after it', () => {
  it('stop, then interrupt, while the device is away: reads stopped', async () => {
    const w = await world();
    const id = await running(w);
    w.device.runner.hold('send');
    w.send(id, 'working');
    await w.settle();
    w.disconnect();
    w.stop(id);
    expect(w.proxy.get(id)?.stopRequested).toBe(true);
    w.interrupt(id);
    expect(w.proxy.get(id)?.stopRequested).toBe(true);
  });

  it('stop, then a refused input, before the replica shows the stop: reads stopped', async () => {
    const w = await world();
    const id = await running(w);
    // The device's frames of the session are late: the replica does not show the stop yet.
    w.dropUp = (frame) => 'sessionId' in frame && frame.sessionId === id;
    w.stop(id);
    w.answerWith = (name) =>
      name === 'sessions.send' ? { ok: false, error: { code: 'invalid_command', message: 'no' } } : undefined;
    w.send(id, 'refused');
    await w.settle();
    expect(w.commandRows(id).map((row) => [row.kind, row.state])).toEqual([
      ['open', 'done'],
      ['stop', 'done'],
      ['send', 'failed'],
    ]);
    expect(rowsOf(w, id).replica.session?.stopRequested).toBe(false);
    expect(w.proxy.get(id)?.stopRequested).toBe(true);
  });

  it('stop, then an input, both lost with the store: the input fails, the stop is put in line again', async () => {
    const w = await world();
    const id = await running(w);
    let input = '';
    await lostWithStore(w, id, () => {
      w.stop(id);
      input = w.send(id, 'after the stop');
    });
    expect(of(w.taken(), 'input_failed').map((event) => [event.input, event.error.code])).toEqual([
      [input, 'lost_on_device'],
    ]);
    expect(w.commandRows(id).filter((row) => row.kind === 'stop')).toHaveLength(2);
    expect(rowsOf(w, id).device.session).toMatchObject({ stopRequested: true });
  });

  it('stop, then interrupt, lost with the store: the stop is put in line again', async () => {
    const w = await world();
    const id = await running(w);
    w.device.runner.hold('send');
    w.send(id, 'working');
    await w.settle();
    await lostWithStore(w, id, () => {
      w.stop(id);
      w.interrupt(id);
    });
    const stops = w.commandRows(id).filter((row) => row.kind === 'stop');
    expect(stops).toHaveLength(2);
    expect(rowsOf(w, id).device.session).toMatchObject({ stopRequested: true });
  });
});

describe('S2: what the device pushes beside its rows is checked', () => {
  /** A last frame on top of the replica as it is: the session row the device has, and the given reports. */
  const frame = (w: ProxyWorld, id: string, extra: Record<string, unknown>) => {
    const replicaSeq = w.syncRow(id)!.replicaSeq;
    return {
      kind: 'sessions.replica' as const,
      sessionId: id,
      base: replicaSeq,
      seq: replicaSeq + 1,
      items: [],
      last: true as const,
      session: rowsOf(w, id).device.session!,
      reports: [],
      ...extra,
    };
  };
  const balance = (userId: string) => ({
    rev: 1,
    kind: 'balance' as const,
    payload: { userId, version: 'v1', at: '2026-12-01T10:00:00.000Z', low: true },
  });

  it('a balance of a subscription session: not passed on', async () => {
    const w = await world();
    const id = await running(w, { provider: 'subscription', userId: 'alice' });
    const out = w.frameFrom(DEVICE, frame(w, id, { reports: [balance('mallory')] }));
    expect(out.rejected).toBeUndefined();
    expect(w.balances).toEqual([]);
  });

  it('a balance of an API session: for the user the server recorded', async () => {
    const w = await world();
    const id = await running(w, { provider: 'api', userId: 'alice' });
    w.frameFrom(DEVICE, frame(w, id, { reports: [balance('mallory')] }));
    expect(w.balances).toEqual([{ sessionId: id, userId: 'alice' }]);
  });

  it('a report whose payload is not what it says: a protocol error', async () => {
    const w = await world();
    const id = await running(w);
    const out = w.frameFrom(
      DEVICE,
      frame(w, id, { reports: [{ rev: 1, kind: 'quota', payload: { seq: 'x', observations: 3 } }] }),
    );
    expect(out.rejected?.message).toMatch(/report/);
  });

  it('a batch that goes back (seq below base): a protocol error', async () => {
    const w = await world();
    const id = await running(w);
    const replicaSeq = w.syncRow(id)!.replicaSeq;
    const out = w.frameFrom(DEVICE, frame(w, id, { seq: replicaSeq - 1 }));
    expect(out.rejected?.message).toMatch(/seq/);
    expect(w.syncRow(id)?.replicaSeq).toBe(replicaSeq);
  });

  it('a whole push whose items are out of order or not after `after`: a protocol error, not a database one', async () => {
    const w = await world();
    const id = await running(w);
    const items = rowsOf(w, id).device.items;
    expect(items.length).toBeGreaterThan(1);
    const full = { full: true, after: 0, eventId: 0 };
    const backwards = w.frameFrom(DEVICE, frame(w, id, { ...full, items: [...items].reverse() }));
    expect(backwards.rejected?.message).toMatch(/order/);
    const before = w.frameFrom(DEVICE, frame(w, id, { ...full, after: items[0]!.id as number, items }));
    expect(before.rejected?.message).toMatch(/order/);
  });

  it('a whole push in which two items swap places: told as updated', async () => {
    const w = await world();
    const id = await running(w);
    w.device.runner.hold('send');
    w.send(id, 'one');
    w.send(id, 'two');
    await w.settle();
    const all = rowsOf(w, id).device.items;
    const items = all.filter((item) => item.kind === 'user_message');
    expect(items.map((item) => item.ord === null)).toEqual([false, false]);
    const swapped: Record<string, unknown>[] = [
      { ...items[0]!, ord: items[1]!.ord },
      { ...items[1]!, ord: items[0]!.ord },
    ];
    const changes: SessionChange[] = [];
    w.proxy.onChange((change) => changes.push(change));
    const out = w.frameFrom(
      DEVICE,
      frame(w, id, {
        full: true,
        after: 0,
        eventId: w.syncRow(id)!.eventId,
        items: all.map((item) => swapped.find((other) => other.id === item.id) ?? item),
      }),
    );
    expect(out.rejected).toBeUndefined();
    expect(changes.map(({ created, updated }) => ({ created, updated }))).toEqual([
      { created: [], updated: swapped.map((item) => item.id as number) },
    ]);
  });
});

describe('S3: the answered commands of a session ended 30 days ago are cleared', () => {
  it('done and failed rows go; a session not ended keeps them', async () => {
    const w = await world();
    const ended = await running(w);
    w.send(ended, 'one');
    await w.settle();
    w.stop(ended);
    await w.settle();
    w.emit(ended, [claude.ended('stopped')]);
    await w.tick(1_000);
    const open = await running(w);
    w.send(open, 'two');
    await w.settle();
    expect(w.commandRows(ended).length).toBeGreaterThan(0);
    await w.tick(29 * 24 * 3600_000);
    expect(w.commandRows(ended).length).toBeGreaterThan(0);
    await w.tick(2 * 24 * 3600_000);
    expect(w.commandRows(ended)).toEqual([]);
    expect(w.commandRows(open).map((row) => row.kind)).toEqual(['open', 'send']);
    // What input reads is the replica's then.
    const left = w.server.db
      .select()
      .from(asReplicaItems)
      .where(and(eq(asReplicaItems.sessionId, ended), eq(asReplicaItems.kind, 'user_message')))
      .all();
    expect(left).toHaveLength(1);
    expect(
      w.server.db
        .select()
        .from(asCommands)
        .all()
        .every((row) => row.sessionId === open),
    ).toBe(true);
  });
});
