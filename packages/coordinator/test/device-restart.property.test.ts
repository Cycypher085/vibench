import { expect, it } from '@vibench/test-kit';
import type { LocalCommandPayload } from '@vibench/sessions';
import { fc, runs } from './support/property.ts';
import { type Seam, seam, type WorldOptions } from './support/world.ts';

// Any run of words, answers, failed turns, connections lost, restarts of the device and of the server, on two
// Coordinators of one device. What counts is what the Router was given and which start the device was on at that
// moment, not when the text was written: an input says that the device restarted exactly when the last input of an
// earlier batch (the first of its own when there is none) was given on another start.

type Step =
  | { say: number }
  | { turn: number; end: 'completed' | 'error' }
  /** The device goes, if it is there; words come while it is away, or do not; it comes back, or stays away. */
  | { device: 'back' | 'restarts' | 'stays away'; said: number | null }
  | { server: true };

const who = fc.integer({ min: 0, max: 1 });
const step: fc.Arbitrary<Step> = fc.oneof(
  { arbitrary: who.map((say): Step => ({ say })), weight: 4 },
  { arbitrary: fc.record({ turn: who, end: fc.constantFrom('completed' as const, 'error' as const) }), weight: 4 },
  {
    arbitrary: fc
      .record({
        device: fc.constantFrom('back' as const, 'restarts' as const, 'restarts' as const, 'stays away' as const),
        said: fc.option(who),
      })
      .map((gone): Step => gone),
    weight: 4,
  },
  { arbitrary: fc.constant<Step>({ server: true }), weight: 1 },
);

interface Given {
  inputId: string;
  boot: string;
  facts: number;
}

async function run(steps: Step[]): Promise<{ given: Given[]; w: Seam; ids: string[] }> {
  const at = (n: number) => new Date(Date.parse('2026-11-01T00:00:00.000Z') + n * 86_400_000).toISOString();
  let start = 1;
  let connected = true;
  const options: WorldOptions = { boot: { id: 'boot-1', at: at(1) } };
  const w = await seam(options);
  const ids = [w.create(), w.create()];
  const given: Given[] = [];
  let seen = 0;
  /** What went out since the last look, on the start the device is on. */
  const look = () => {
    const sends = w.runner.of('send');
    for (const { payload } of sends.slice(seen)) {
      const { text, inputId } = payload as LocalCommandPayload<'session.send'>;
      given.push({
        inputId: inputId!,
        boot: options.boot!.id,
        facts: text.split('The device restarted at').length - 1,
      });
    }
    seen = sends.length;
  };
  const rest = async () => {
    await w.settle();
    await w.tick(1_000);
    if (connected)
      for (const id of ids)
        if (
          w.routerSessions(id).some((row) => row.endedAt === null) &&
          w.sessions.get(w.current(id))?.status === 'starting'
        )
          await w.started(id);
    look();
  };
  const comes = () => {
    connected = true;
    w.coordinators.deviceConnected('mac');
    w.device.connect(w.sessions);
  };
  const turn = async (id: string, end: 'completed' | 'error') => {
    const open = w.attempts(id).at(-1);
    if (!connected || !open || open.endedAt !== null || w.sessions.get(w.current(id))?.status !== 'running') return;
    if (w.inputs(id).at(-1)?.inputId === open.inputId) await w.turn(id, { end });
  };
  for (const action of steps) {
    if ('say' in action) w.say(ids[action.say]!, 'words');
    else if ('turn' in action) await turn(ids[action.turn]!, action.end);
    else if ('server' in action) w.restart({ connect: connected });
    else {
      if (connected) w.device.crash();
      connected = false;
      if (action.said !== null) w.say(ids[action.said]!, 'words while away');
      await rest();
      if (action.device === 'restarts') options.boot = { id: `boot-${++start}`, at: at(start) };
      if (action.device !== 'stays away') comes();
    }
    await rest();
  }
  return { given, w, ids };
}

// A draw a test: all 25 in one took 1.5 s on an idle machine and needed a limit of its own, 60 s.
const draws = Array.from({ length: 25 }, (_, nth) => nth);
let told = 0;

it.each(draws)('draw %i: an input says that the device restarted exactly when nothing on this start was given before its batch', async (nth) => {
  await fc.assert(
    fc.asyncProperty(fc.array(step, { minLength: 4, maxLength: 10 }), async (steps) => {
      const { given, w, ids } = await run(steps);
      for (const id of ids) {
        const batchOf = new Map(w.attempts(id).map((attempt) => [attempt.inputId, attempt.batch]));
        const mine = given.filter(({ inputId }) => batchOf.has(inputId));
        mine.forEach((input, n) => {
          const batch = batchOf.get(input.inputId)!;
          const earlier = mine.slice(0, n);
          const last = earlier.findLast((other) => batchOf.get(other.inputId)! < batch) ?? earlier[0];
          const due = last !== undefined && last.boot !== input.boot;
          expect({ n, facts: input.facts > 0 }).toEqual({ n, facts: due });
          told += input.facts;
        });
      }
    }),
    // A path of one number starts at that draw of the seed's.
    { numRuns: runs(1), path: String(nth) },
  );
});

it('the draws above are about something: inputs that say the device restarted', () => {
  expect(told).toBeGreaterThan(15);
});
