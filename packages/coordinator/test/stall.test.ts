import { fc } from './support/property.ts';
import { describe, expect, it } from '@vibench/test-kit';
import { claude } from '@vibench/sessions/testing';
import { stallNextAt } from '../src/clocks/stall.ts';
import { type StallFacts, stallOf } from '../src/workers/stall.ts';
import { crdWorkers } from '../src/schema.ts';
import type { WorkerStalledContent } from '../src/types.ts';
import { FakeDeviceFiles, FakeFiles } from './support/files.ts';
import { ScriptedRouter } from './support/scripted-router.ts';
import { seam, type WorldOptions } from './support/world.ts';

// Stalls (kb/plans/coordinator/clocks-and-recovery.md「时钟」「停滞」, B3; criteria 12 and 16): stallOf
// works out from a session's facts whether a working Worker is past a line; the stall clock tells the
// Router of a spell once, then again at doubling spans; the full view reads the same.

const MIN = 60_000;
const T0 = '2026-12-01T10:00:00.000Z';
const at = (ms: number) => new Date(Date.parse(T0) + ms).toISOString();
const LIMITS = { stallSilentMs: 12 * MIN, stallTurnMs: 60 * MIN };

/** A session in a turn since T0 that has said nothing since. */
const facts = (over: Partial<StallFacts> = {}): StallFacts => ({
  status: 'running',
  inTurn: true,
  turnStartedAt: T0,
  turnEndedAt: null,
  lastOutputAt: null,
  busySince: T0,
  backgroundTasks: 0,
  replaying: false,
  ...over,
});
const stall = (
  f: StallFacts,
  now: number,
  over: Partial<Parameters<typeof stallOf>[0]> = {},
  line: 'turn' | 'silent' = 'silent',
) =>
  stallOf(
    { sessionId: 'as_1', facts: f, blocked: null, state: 'working', limits: LIMITS, now: at(now), ...over },
    line,
  );

describe('stallOf', () => {
  it('cannot see a session its device cannot be reached for, or one still catching up, whatever else it shows', () => {
    const late = 90 * MIN;
    expect(stall(facts(), late, { blocked: 'device_offline' })).toEqual({ kind: 'unseen' });
    expect(stall(facts(), late, { blocked: 'claude_halted' })).toEqual({ kind: 'unseen' });
    expect(stall(facts({ replaying: true }), late)).toEqual({ kind: 'unseen' });
    expect(stall(facts({ replaying: true }), late, { state: 'idle' })).toEqual({ kind: 'unseen' });
  });

  it('sees no stall in a Worker not working, or a session not running (starting, coming back)', () => {
    const late = 90 * MIN;
    for (const state of ['idle', 'waiting_system', 'waiting_user', 'error', null] as const)
      expect(stall(facts(), late, { state })).toEqual({ kind: 'none' });
    for (const status of ['starting', 'ended'] as const)
      expect(stall(facts({ status }), late)).toEqual({ kind: 'none' });
  });

  it('no output: a little before the line, on it, past it', () => {
    expect(stall(facts(), 12 * MIN - 1)).toEqual({ kind: 'none' });
    expect(stall(facts(), 12 * MIN)).toEqual({ kind: 'none' });
    expect(stall(facts(), 12 * MIN + 1)).toEqual({
      kind: 'stalled',
      line: 'silent',
      since: T0,
      key: `silent:as_1:${T0}`,
    });
  });

  it('the length of the turn: a little before the line, on it, past it, however much it says', () => {
    const talking = (now: number) => facts({ lastOutputAt: at(now - 1_000) });
    expect(stall(talking(60 * MIN - 1), 60 * MIN - 1, {}, 'turn')).toEqual({ kind: 'none' });
    expect(stall(talking(60 * MIN), 60 * MIN, {}, 'turn')).toEqual({ kind: 'none' });
    expect(stall(talking(60 * MIN + 1), 60 * MIN + 1, {}, 'turn')).toEqual({
      kind: 'stalled',
      line: 'turn',
      since: T0,
      key: `turn:as_1:${T0}`,
    });
  });

  it('counts no output from the latest of the four times, whichever it is', () => {
    const times = { lastOutputAt: 3, busySince: 4, turnStartedAt: 2, turnEndedAt: 1 } as const;
    for (const latest of Object.keys(times) as (keyof typeof times)[]) {
      const f = facts(
        Object.fromEntries(
          Object.entries(times).map(([name, minutes]) => [name, at((name === latest ? 5 : minutes) * MIN)]),
        ) as Partial<StallFacts>,
      );
      expect(stall(f, 5 * MIN + 12 * MIN + 1)).toMatchObject({ line: 'silent', since: at(5 * MIN) });
      expect(stall(f, 5 * MIN + 12 * MIN)).toEqual({ kind: 'none' });
    }
  });

  it('a turn that ended with background tasks left counts both lines from its end; with none, there is no turn line', () => {
    const ended = facts({ inTurn: false, turnEndedAt: at(30 * MIN), lastOutputAt: at(29 * MIN), backgroundTasks: 1 });
    expect(stall(ended, 42 * MIN)).toEqual({ kind: 'none' });
    expect(stall(ended, 42 * MIN + 1)).toMatchObject({ line: 'silent', since: at(30 * MIN) });
    const silentLate = { limits: { stallSilentMs: 200 * MIN, stallTurnMs: 60 * MIN } };
    expect(stall(ended, 90 * MIN + 1, silentLate, 'turn')).toMatchObject({ line: 'turn', since: at(30 * MIN) });
    // Given words, no turn yet and nothing running: only the line of no output, from the words.
    const given = facts({ inTurn: false, turnStartedAt: at(0), turnEndedAt: at(MIN), busySince: at(40 * MIN) });
    expect(stall(given, 120 * MIN, silentLate, 'turn')).toEqual({ kind: 'none' });
    expect(stall(given, 52 * MIN + 1)).toMatchObject({ line: 'silent', since: at(40 * MIN) });
  });

  it('both lines past: silence is visible', () => {
    expect(stall(facts(), 61 * MIN)).toMatchObject({ line: 'silent', since: T0 });
  });

  it('a new spell when there is output or a new turn; the turn line stays the same spell whatever it says', () => {
    const quiet = stall(facts({ lastOutputAt: at(MIN) }), 14 * MIN);
    const spoke = stall(facts({ lastOutputAt: at(2 * MIN) }), 15 * MIN);
    const newTurn = stall(facts({ turnStartedAt: at(3 * MIN), busySince: at(3 * MIN) }), 16 * MIN);
    const keys = [quiet, spoke, newTurn].map((s) => (s.kind === 'stalled' ? s.key : s.kind));
    expect(new Set(keys).size).toBe(3);
    const long = (output: number) => stall(facts({ lastOutputAt: at(output) }), 70 * MIN, {}, 'turn');
    expect(long(65 * MIN)).toEqual(long(69 * MIN));
  });
});

describe('when the next one is due', () => {
  const limits = { ...LIMITS, backoffCapMs: 24 * 60 * MIN };
  it('the first at twice the line, then doubling', () => {
    expect(stallNextAt('silent', 1, limits, T0)).toBe(at(24 * MIN));
    expect(stallNextAt('silent', 2, limits, T0)).toBe(at(48 * MIN));
    expect(stallNextAt('turn', 1, limits, T0)).toBe(at(120 * MIN));
  });

  it('never past backoffCapMs, even the first when the cap is below twice the line', () => {
    expect(stallNextAt('silent', 20, limits, T0)).toBe(at(24 * 60 * MIN));
    expect(stallNextAt('turn', 1, { ...limits, backoffCapMs: 90 * MIN }, T0)).toBe(at(90 * MIN));
  });
});

const name = 'builder';
const SILENT = 3 * MIN;
const TURN = 10 * MIN;

/**
 * A Worker in its first turn: the Router (scripted) opened it and is done; the Worker took the words and
 * said one thing, at the world's start. The other clocks are far away.
 */
async function working(options: WorldOptions = {}) {
  const router = new ScriptedRouter();
  const w = await seam(
    {
      clockEveryMs: 0,
      stallSilentMs: SILENT,
      stallTurnMs: TURN,
      idleRemindMs: 1_000 * MIN,
      quietMs: 1_000 * MIN,
      questionRemindMs: 1_000 * MIN,
      ...options,
    },
    router,
  );
  const id = w.create();
  w.say(id, 'Start');
  await w.settle();
  expect(w.call(id, 'open_worker', { name, message: 'Build it.' }).ok).toBe(true);
  router.play();
  await w.settle();
  const worker = () => w.coordinators.worker(id, name)!;
  const sessionId = worker().sessions[0]!.sessionId;
  await w.started(id, { sessionId });
  const input = w.inputs(id, sessionId)[0]!.inputId;
  w.device.emitAll(sessionId, [...claude.taken(input), claude.text('Looking.')]);
  await w.settle();
  const stalls = () =>
    w
      .thread(id)
      .filter((entry) => entry.content.event === 'worker_stalled')
      .map((entry) => ({ ...entry, content: entry.content as unknown as WorkerStalledContent }));
  /** The Router reads what it was sent and does nothing. */
  const answer = async () => {
    for (const sent of router.unplayed()) router.play({}, sent);
    await w.settle();
  };
  const say = async (text: string) => {
    w.device.emit(sessionId, claude.text(text));
    await w.settle();
  };
  const row = () => w.db.select().from(crdWorkers).get()!;
  return { w, id, router, sessionId, input, worker, stalls, answer, say, row };
}

describe('the stall clock', () => {
  it('reports the foreground start on the turn, the wait check and both reads (2026-12-16)', async () => {
    const { w, id, router, sessionId, input, answer } = await working({ waitCheckMs: 5 * MIN });
    const task = { task_id: 'brv8whp04', description: 'Prototype the full text view read-only' };
    w.device.emit(sessionId, {
      name: 'session.message',
      payload: {
        message: {
          type: 'system',
          subtype: 'task_started',
          ...task,
          is_backgrounded: false,
        },
      },
    });
    await w.tick(2 * MIN);
    w.device.emitAll(sessionId, [
      {
        name: 'session.message',
        payload: {
          message: {
            type: 'system',
            subtype: 'background_tasks_changed',
            tasks: [{ ...task, start_time: Date.parse(T0) }],
          },
        },
      },
      claude.result({ inputs: [input], reply: 'Running.' }),
    ]);
    await w.settle();
    const detail = (minutes: number) =>
      task.description +
      ' · running for ' +
      minutes +
      ' minutes (since ' +
      T0 +
      ') · exceeded its foreground time limit and was moved to the background';
    expect(router.sent.at(-1)?.text).toContain(detail(2));
    await answer();
    await w.tick(3 * MIN);
    expect(w.inputs(id, sessionId).at(-1)?.text).toContain(detail(5));
    for (const result of [w.call(id, 'list', { what: 'workers' }), w.call(id, 'read', { id: name })]) {
      if (!result.ok) throw new Error(result.reason);
      expect(result.text).toContain(detail(5));
      expect(result.text).toContain('waiting for background tasks since ' + at(2 * MIN));
      expect(result.text).not.toContain('stalled:');
    }
  });

  it('shows at most five tasks and does not infer a timeout without a start', async () => {
    const { w, id, sessionId } = await working();
    w.device.emit(sessionId, claude.background(7));
    await w.settle();
    const result = w.call(id, 'list', { what: 'workers' });
    if (!result.ok) throw new Error(result.reason);
    expect(result.text).toContain('task 5 · running');
    expect(result.text).not.toContain('task 6');
    expect(result.text).toContain('2 more');
    expect(result.text).not.toContain('exceeded');
  });
  it('keeps the path a Worker reads in a private conversation out of stall records', async () => {
    const { w, id, sessionId, stalls } = await working();
    w.coordinators.takeOver(id, name);
    w.coordinators.say(id, 'Read this.', { to: name, via: 'session', takenOver: true });
    w.device.emit(sessionId, claude.background(1));
    w.device.emit(sessionId, claude.toolCall('private-read', 'Read', { file_path: '/att/cfl_1/private-notes.md' }));
    await w.settle();
    await w.tick(SILENT + 1);
    expect(stalls()).toHaveLength(1);
    expect(stalls()[0]!.content.activity).toBeNull();
    expect(stalls()[0]!.content.backgroundTaskDetails).toMatchObject([{ description: null }]);
    expect(w.call(id, 'read', { id: name })).toMatchObject({ ok: true, text: expect.not.stringContaining('task 1') });
  });

  it('omits a private attachment name from tool activity still running after hand-back', async () => {
    const files = new FakeFiles();
    const { w, id, sessionId, stalls } = await working({ files, deviceFiles: new FakeDeviceFiles() });
    const file = files.keep(id, 'private-name.md', 'private');
    w.coordinators.takeOver(id, name);
    w.coordinators.say(id, 'Read it.', { to: name, via: 'session', takenOver: true, attachments: [file] });
    await w.settle();
    w.device.emit(sessionId, claude.background(1));
    w.device.emit(sessionId, claude.toolCall('private-read', 'Read', { file_path: '/att/' + file.name }));
    await w.settle();
    w.coordinators.handBack(id, name, true);
    await w.tick(SILENT + 1);
    expect(stalls()).toHaveLength(1);
    expect(stalls()[0]!.content.activity).toBeNull();
    expect(stalls()[0]!.content.backgroundTaskDetails).toMatchObject([{ description: null }]);
    expect(w.call(id, 'read', { id: name })).toMatchObject({ ok: true, text: expect.not.stringContaining('task 1') });
  });

  it('a working Worker with no output past the line: stalled in the full view, the Router told once', async () => {
    const { w, id, worker, stalls, router } = await working();
    await w.tick(SILENT);
    expect(stalls()).toEqual([]);
    expect(worker().stalled).toBeNull();
    await w.tick(1);
    expect(worker().stalled).toEqual({ line: 'silent', since: T0 });
    expect(stalls()).toHaveLength(1);
    const [told] = stalls();
    expect(told).toMatchObject({
      from: 'system',
      expects: 'act',
      links: [name],
      content: {
        event: 'worker_stalled',
        worker: name,
        session: 1,
        line: 'silent',
        count: 1,
        since: T0,
        lastOutputAt: T0,
        backgroundOnly: false,
        tasks: [],
      },
    });
    // The Router is woken with it.
    expect(told!.inBatch).not.toBeNull();
    expect(router.unplayed()).toHaveLength(1);
    await w.tick(1);
    await w.tick(SILENT);
    expect(stalls()).toHaveLength(1);
  });

  it("the Router's list of Workers and its read of one say the stall, only once it is stalled", async () => {
    const { w, id } = await working();
    const list = () => w.call(id, 'list', { what: 'workers' });
    const read = () => w.call(id, 'read', { id: name });
    await w.tick(SILENT);
    expect(list()).toMatchObject({ ok: true, text: expect.not.stringContaining('stalled') });
    expect(read()).toMatchObject({ ok: true, text: expect.not.stringContaining('stalled') });
    await w.tick(1);
    expect(list()).toMatchObject({ text: expect.stringContaining(`stalled: no output since ${T0}`) });
    expect(read()).toMatchObject({ text: expect.stringContaining(`stalled: no output since ${T0}`) });
  });

  it('one that keeps talking, its turn short of the line: never stalled', async () => {
    const { w, worker, stalls, say } = await working();
    for (let minute = 1; minute < 10; minute++) {
      await w.tick(MIN);
      await say(`step ${minute}`);
    }
    await w.tick(MIN - 1);
    expect(worker().stalled).toBeNull();
    expect(stalls()).toEqual([]);
  });

  it('past the length of the turn: told once, then not again before the doubled span however much it says', async () => {
    const { w, worker, stalls, say, answer } = await working({ stallSilentMs: 5 * MIN });
    for (let minute = 1; minute <= 10; minute++) {
      await w.tick(MIN);
      await say(`step ${minute}`);
    }
    await w.tick(1);
    expect(stalls().map((s) => s.content)).toMatchObject([{ line: 'turn', count: 1, since: T0 }]);
    expect(worker().stalled).toBeNull();
    expect(worker().longTurnSince).toBe(T0);
    await answer();
    // The next is due at twice the line from the first: 20 minutes on.
    for (let minute = 1; minute < 20; minute++) {
      await w.tick(MIN);
      await say(`more ${minute}`);
    }
    expect(stalls()).toHaveLength(1);
    await w.tick(MIN);
    expect(stalls().map((s) => s.content.count)).toEqual([1, 2]);
  });

  it('recent activity keeps a long turn out of stalled, even across gaps', () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.nat(30), fc.boolean()), { minLength: 5 }), (events) => {
        let now = 61 * MIN;
        let last = 0;
        for (const [gap, output] of events) {
          now += gap * MIN;
          if (output) last = now;
          const result = stall(facts({ lastOutputAt: at(last) }), now);
          expect(result.kind === 'stalled' && result.line === 'silent').toBe(now - last > LIMITS.stallSilentMs);
        }
      }),
    );
  });

  it('silence starting and stopping does not reset the long turn backoff', async () => {
    const { w, worker, stalls, answer, say } = await working({ ...LIMITS, backoffCapMs: 1000 * MIN });
    const counts = () =>
      stalls()
        .filter((s) => s.content.line === 'turn')
        .map((s) => s.content.count);
    await w.tick(61 * MIN);
    expect(worker().stalled?.line).toBe('silent');
    expect(counts()).toEqual([1]);
    await answer();
    await say('checking');
    await w.tick(0);
    expect(worker().stalled).toBeNull();
    await w.tick(119 * MIN);
    expect(counts()).toEqual([1]);
    await w.tick(MIN);
    expect(counts()).toEqual([1, 2]);
    await answer();
    await say('still checking');
    await w.tick(239 * MIN);
    expect(counts()).toEqual([1, 2]);
    await w.tick(MIN);
    expect(counts()).toEqual([1, 2, 3]);
  });

  it('a turn ended with background tasks still running: no stall by either line; in a turn again, told of', async () => {
    const { w, id, sessionId, input, worker, stalls, answer } = await working({ stallSilentMs: 30 * MIN, waitCheckMs: 1_000 * MIN });
    await w.tick(5 * MIN);
    w.device.emitAll(sessionId, claude.turn({ inputs: [input], background: 1, reply: 'Running the suite.' }).slice(2));
    await w.settle();
    expect(worker().state?.state).toBe('working');
    expect(w.thread(id).some((entry) => entry.kind === 'worker.turn_end')).toBe(true);
    await answer();
    await w.tick(100 * MIN);
    expect(worker().stalled).toBeNull();
    expect(stalls()).toEqual([]);
    w.device.emit(sessionId, claude.text('Back at it.'));
    await w.settle();
    await w.tick(TURN + 1);
    expect(stalls().map((s) => s.content)).toMatchObject([
      { line: 'turn', since: at(105 * MIN), backgroundOnly: false, count: 1 },
    ]);
  });

  it('words to a Worker idle for half an hour: not stalled; no first message after them, from when they were taken', async () => {
    const { w, id, sessionId, input, worker, stalls, answer } = await working({ stallSilentMs: 3 * MIN });
    w.device.emitAll(sessionId, claude.turn({ inputs: [input], reply: 'Done.' }).slice(3));
    await w.settle();
    await answer();
    await w.tick(30 * MIN);
    expect(worker().state?.state).toBe('idle');
    expect(w.call(id, 'message_worker', { name, message: 'One more thing.' }).ok).toBe(true);
    await w.settle();
    const given = at(30 * MIN);
    expect(worker().state).toMatchObject({ state: 'working', since: given });
    await w.tick(0);
    expect(worker().stalled).toBeNull();
    await w.tick(3 * MIN);
    expect(stalls()).toEqual([]);
    await w.tick(1);
    expect(stalls().map((s) => s.content)).toMatchObject([{ line: 'silent', since: given, count: 1 }]);
  });

  it('a Worker coming back (its start still on its way): not stalled however long', async () => {
    const { w, sessionId, input, worker, stalls, answer } = await working();
    w.device.emitAll(sessionId, claude.turn({ inputs: [input], background: 1, reply: 'On it.' }).slice(2));
    await w.settle();
    await answer();
    w.runner.hold('start');
    w.device.crash();
    w.device.connect(w.sessions);
    await w.tick(0);
    expect(worker().state?.state).toBe('working');
    await w.tick(3 * TURN);
    expect(worker().stalled).toBeNull();
    expect(stalls()).toEqual([]);
  });

  it.each(['offline', 'halted', 'replaying'] as const)(
    'past the line while it cannot be seen (%s): not stalled, nothing changes; still stalled once seen, the span goes on',
    async (how) => {
      const { w, sessionId, worker, stalls, answer, row } = await working({ stallTurnMs: 1_000 * MIN });
      await w.tick(SILENT + 1);
      expect(stalls()).toHaveLength(1);
      await answer();
      const kept = row();
      expect(kept).toMatchObject({ stallCount: 1, stallNextAt: at(SILENT + 1 + 2 * SILENT) });
      if (how === 'halted') w.device.halted = true;
      else w.device.disconnect();
      if (how === 'replaying') {
        // An event the server has not had yet: the device resends it once connected.
        w.device.emit(sessionId, {
          name: 'session.message',
          payload: { message: { type: 'system', subtype: 'status' } },
        });
        w.device.connect(w.sessions, { replay: false });
        await w.settle();
        expect(w.sessions.get(sessionId)!.replaying).toBe(true);
      }
      await w.tick(4 * SILENT);
      expect(worker().stalled).toBeNull();
      expect(stalls()).toHaveLength(1);
      expect(row()).toEqual(kept);
      if (how === 'halted') w.device.halted = false;
      else if (how === 'offline') w.device.connect(w.sessions);
      else w.device.replay();
      await w.settle();
      await w.tick(0);
      expect(worker().stalled).toEqual({ line: 'silent', since: T0 });
      expect(stalls().map((s) => s.content.count)).toEqual([1, 2]);
    },
  );

  it('output after a reminder: no longer stalled; stopping again counts from the start, not the doubled span', async () => {
    const { w, worker, stalls, say, answer, row } = await working({ stallTurnMs: 1_000 * MIN });
    await w.tick(SILENT + 1);
    await answer();
    await w.tick(SILENT * 2);
    expect(stalls().map((s) => s.content.count)).toEqual([1, 2]);
    await answer();
    await say('Back at it.');
    const spoke = w.clock.now().toISOString();
    await w.tick(0);
    expect(worker().stalled).toBeNull();
    expect(row()).toMatchObject({ stallKey: null, stallCount: 0, stallNextAt: null });
    await w.tick(SILENT + 1);
    expect(stalls().map((s) => s.content)).toMatchObject([{ count: 1 }, { count: 2 }, { count: 1, since: spoke }]);
    expect(row()).toMatchObject({
      stallCount: 1,
      stallNextAt: at(Date.parse(spoke) - Date.parse(T0) + SILENT + 1 + 2 * SILENT),
    });
  });

  it('the full view read when the clock tells it says the same: the line and since of the record', async () => {
    const { w, id, worker, stalls } = await working();
    w.clock.advance(SILENT + 1);
    w.coordinators.tick();
    const view = w.coordinators.workers(id)[0]!.stalled;
    const [told] = stalls();
    expect(view).toEqual({ line: told!.content.line, since: told!.content.since });
    expect(worker().stalled).toEqual(view);
  });

  it('a Worker that hit a usage limit waits for the system: not stalled, no reminder; it works again after', async () => {
    const { w, id, sessionId, input, worker, stalls, answer } = await working();
    const resets = new Date(Date.parse(T0) + 60 * MIN);
    w.device.emit(sessionId, claude.rateLimit(resets));
    w.device.emitAll(sessionId, claude.turn({ inputs: [input], end: 'usage_limit' }).slice(2));
    await w.settle();
    await answer();
    expect(worker().state).toMatchObject({ state: 'waiting_system', reason: { kind: 'usage_limit' } });
    for (let minute = 0; minute < 59; minute++) await w.tick(MIN);
    expect(worker().stalled).toBeNull();
    expect(stalls()).toEqual([]);
    await w.tick(2 * MIN);
    expect(worker().state?.state).toBe('working');
    expect(w.thread(id).some((entry) => entry.content.event === 'resumed')).toBe(true);
  });
});
