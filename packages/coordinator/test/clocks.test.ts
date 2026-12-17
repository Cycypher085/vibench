import { describe, expect, it } from '@vibench/test-kit';
import { claude } from '@vibench/sessions/testing';
import { CLOCKS, type Clock } from '../src/clocks/index.ts';
import { setQuiet } from '../src/store.ts';
import { ScriptedRouter } from './support/scripted-router.ts';
import { scripted, seam } from './support/world.ts';

// The way in for the clocks of 10b (kb/plans/coordinator/clocks-and-recovery.md「时钟」「怎么跑」, B1): tick
// runs a round every clockEveryMs, each open coordinator's five clocks in a transaction of their own; the
// time of the last round is the package instance's own. And the one fact of a session the clocks read
// that the work layer works out: whether a Worker's reply is still on its way (replyInFlight).

/** Clocks that only write down what they were given; one of them throws when told to. */
function probes(throws: (name: string, id: string) => boolean = () => false) {
  const runs: { name: string; id: string; now: string }[] = [];
  const clocks: Clock[] = CLOCKS.map(({ name }) => ({
    name,
    run(_ctx, _tx, id, now) {
      if (throws(name, id)) throw new Error(`${name} broke`);
      runs.push({ name, id, now });
    },
  }));
  return { runs, clocks };
}

describe('the round of clocks', () => {
  it('runs the five in order: reminders, stalls, idle Workers, Questions, the quiet', () => {
    expect(CLOCKS.map((clock) => clock.name)).toEqual(['reminders', 'stall', 'idle', 'questions', 'quiet']);
  });

  it('runs once every clockEveryMs however often tick is called, the first tick of a package always', async () => {
    const { runs, clocks } = probes();
    const w = await scripted({ clockEveryMs: 5_000, clocks });
    const id = w.create();
    for (let second = 0; second <= 10; second++) await w.tick(second === 0 ? 0 : 1_000);
    const rounds = runs.filter((run) => run.name === 'reminders');
    expect(rounds.map((run) => run.now)).toEqual([
      '2026-12-01T10:00:00.000Z',
      '2026-12-01T10:00:05.000Z',
      '2026-12-01T10:00:10.000Z',
    ]);
    expect(runs.filter((run) => run.id === id)).toHaveLength(15);
  });

  it('with clockEveryMs 0 runs at every tick, at the time tick was given', async () => {
    const { runs, clocks } = probes();
    const w = await scripted({ clockEveryMs: 0, clocks });
    w.create();
    await w.tick();
    await w.tick();
    w.coordinators.tick(new Date('2026-12-01T09:00:00.000Z'));
    expect(runs.filter((run) => run.name === 'quiet').map((run) => run.now)).toEqual([
      '2026-12-01T10:00:00.000Z',
      '2026-12-01T10:00:00.000Z',
      '2026-12-01T09:00:00.000Z',
    ]);
  });

  it('keeps the time of its last round per package instance: a new one runs at its first tick', async () => {
    const { runs, clocks } = probes();
    const w = await scripted({ clockEveryMs: 5_000, clocks });
    w.create();
    const first = w.coordinators;
    first.tick();
    w.clock.advance(1_000);
    const second = w.reopen();
    second.tick();
    w.clock.advance(1_000);
    first.tick();
    second.tick();
    expect(runs.filter((run) => run.name === 'stall').map((run) => run.now)).toEqual([
      '2026-12-01T10:00:00.000Z',
      '2026-12-01T10:00:01.000Z',
    ]);
  });

  it("goes on when one clock of one coordinator throws: the others, and the other coordinators', still run", async () => {
    const { runs, clocks } = probes((name, id) => name === 'stall' && id === 'crd_1');
    const w = await scripted({ clockEveryMs: 0, clocks });
    const one = w.create();
    const two = w.create();
    await w.tick();
    expect(runs.filter((run) => run.id === one).map((run) => run.name)).toEqual([
      'reminders',
      'idle',
      'questions',
      'quiet',
    ]);
    expect(runs.filter((run) => run.id === two).map((run) => run.name)).toEqual(CLOCKS.map((clock) => clock.name));
    expect(w.logs.filter((line) => line.level === 'error')).toEqual([
      {
        level: 'error',
        message: 'a clock of a coordinator failed',
        fields: { coordinatorId: one, clock: 'stall', error: 'Error: stall broke' },
      },
    ]);
  });

  it('undoes what the clock that threw wrote, and only that', async () => {
    const w = await scripted({
      clockEveryMs: 0,
      clocks: CLOCKS.map(({ name }) => ({
        name,
        run(_ctx, tx, id) {
          if (name === 'idle') setQuiet(tx, id, { quietCount: 1 });
          if (name === 'questions') {
            setQuiet(tx, id, { quietEntry: 7 });
            throw new Error('questions broke');
          }
        },
      })),
    });
    const id = w.create();
    await w.tick();
    expect(w.coordinator(id)).toMatchObject({ quietCount: 1, quietEntry: null });
  });

  it('leaves an ended coordinator alone', async () => {
    const { runs, clocks } = probes();
    const w = await scripted({ clockEveryMs: 0, clocks });
    const open = w.create();
    const ended = w.create();
    w.coordinators.end(ended);
    await w.tick();
    expect(new Set(runs.map((run) => run.id))).toEqual(new Set([open]));
  });

  it('does nothing yet: the five are empty, a tick changes no row', async () => {
    const w = await scripted({ clockEveryMs: 0 });
    const id = w.create();
    const before = { coordinator: w.coordinator(id), thread: w.thread(id) };
    await w.tick(60 * 60_000);
    expect({ coordinator: w.coordinator(id), thread: w.thread(id) }).toEqual(before);
  });
});

describe('reopen', () => {
  it('notes when, and the quiet starts again', async () => {
    const w = await scripted();
    const id = w.create();
    expect(w.coordinator(id)).toMatchObject({ reopenedAt: null, quietCount: 0, quietNextAt: null, quietEntry: null });
    setQuiet(w.db, id, { quietCount: 2, quietNextAt: '2026-12-01T11:00:00.000Z', quietEntry: 4 });
    w.coordinators.end(id);
    w.clock.advance(2 * 24 * 60 * 60_000);
    w.coordinators.reopen(id);
    expect(w.coordinator(id)).toMatchObject({
      reopenedAt: '2026-12-03T10:00:00.000Z',
      quietCount: 0,
      quietNextAt: null,
      quietEntry: null,
    });
  });
});

describe("a Worker's reply on its way (replyInFlight)", () => {
  const name = 'builder';

  /** A Worker whose first turn ended on the device, its event held: the session shows it, the Thread does not. */
  async function turnHeld() {
    const w = await seam({}, new ScriptedRouter());
    const id = w.create();
    w.say(id, 'Start');
    await w.settle();
    expect(w.call(id, 'open_worker', { name, message: 'Study it.' }).ok).toBe(true);
    await w.settle();
    const worker = () => w.coordinators.worker(id, name)!;
    const sessionId = worker().sessions[0]!.sessionId;
    await w.started(id, { sessionId });
    expect(worker().replyInFlight).toBe(false);
    w.hold();
    const input = w.inputs(id, sessionId)[0]!.inputId;
    w.device.emitAll(sessionId, claude.turn({ inputs: [input], reply: 'Read it all.' }));
    await w.settle();
    return { w, id, sessionId, worker };
  }

  it('is true while the turn ended on the session and its event is held, false once it is in the Thread', async () => {
    const { w, id, worker } = await turnHeld();
    expect(worker().replyInFlight).toBe(true);
    expect(w.coordinators.workers(id).map((row) => row.replyInFlight)).toEqual([true]);
    await w.release();
    expect(w.thread(id).some((entry) => entry.kind === 'worker.turn_end')).toBe(true);
    expect(worker().replyInFlight).toBe(false);
  });

  it('is false for a dead session: its events may never come', async () => {
    const { w, sessionId, worker } = await turnHeld();
    const api = w.host.sessions!;
    const { get } = api;
    api.get = (sid, tx) => {
      const facts = get(sid, tx);
      return sid === sessionId && facts ? { ...facts, dead: true, status: 'ended' } : facts;
    };
    expect(worker().replyInFlight).toBe(false);
  });

  it('is false for an archived Worker', async () => {
    const { w, id, worker } = await turnHeld();
    expect(w.call(id, 'archive_worker', { name }).ok).toBe(true);
    expect(worker()).toMatchObject({ status: 'archived', replyInFlight: false });
    expect(w.coordinators.workers(id, true).map((row) => row.replyInFlight)).toEqual([false]);
  });
});
