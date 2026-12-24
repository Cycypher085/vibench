import { describe, expect, it } from '@vibench/test-kit';
import { claude } from '@vibench/sessions/testing';
import type { WorkerStalledContent } from '../src/types.ts';
import { fc, runs } from './support/property.ts';
import { ScriptedRouter } from './support/scripted-router.ts';
import { seam } from './support/world.ts';

// B3 of kb/plans/coordinator/clocks-and-recovery.md「测试与验证」, the first property: any run of time going
// on, a Worker saying something, a new turn, the Worker stopping, its device going away and back. Every
// stall told was a span really past its line; within a spell the reminders are counted one by one, each
// at least the doubled span (capped) after the one before; and however often tick runs, the same are told.
//
// What happens happens on whole minutes and the lines are whole minutes, so a tick every 30 seconds and
// one every minute see each line passed in the same minute: the only difference is when in it. Other paces,
// down to a second, are clock-pace.test.ts's. The time a story takes is all work, none of it waiting: twelve in
// one test went past its five seconds on a slow machine. Now there are four of each of three kinds, a test each.

const MIN = 60_000;
const SILENT = 2 * MIN;
const TURN = 7 * MIN;
const CAP = 16 * MIN;
const name = 'builder';

type Step = { advance: number } | 'output' | 'turn' | 'stop' | 'offline' | 'online';
const minutes = (min: number, max: number) => fc.integer({ min, max }).map((advance): Step => ({ advance }));
const event = fc.constantFrom<Step>('output', 'turn', 'stop', 'offline', 'online');
const steps = (minLength: number, maxLength: number) =>
  fc.array(fc.oneof({ arbitrary: minutes(1, 5), weight: 5 }, { arbitrary: event, weight: 4 }), { minLength, maxLength });
// Two stretches that a few runs of any steps would often not draw, with any steps around them.
/** A turn that goes past its line, with output on the way. */
const longTurn = fc
  .tuple(steps(0, 3), minutes(3, 5), minutes(3, 5), minutes(2, 5), steps(0, 3))
  .map(([before, a, b, c, after]): Step[] => [...before, 'online', 'turn', a, 'output', b, 'output', c, ...after]);
/** The device away for some minutes, with time before it. */
const awayAndBack = fc
  .tuple(steps(0, 4), minutes(1, 5), minutes(1, 5), steps(0, 4))
  .map(([before, first, away, after]): Step[] => [...before, 'online', first, 'offline', away, 'online', ...after]);

interface Told extends WorkerStalledContent {
  at: string;
}

/** Plays the steps with a tick every `every` ms; the stalls told, in order. */
async function play(steps: Step[], every: number): Promise<Told[]> {
  const router = new ScriptedRouter();
  const w = await seam(
    {
      clockEveryMs: 0,
      stallSilentMs: SILENT,
      stallTurnMs: TURN,
      backoffCapMs: CAP,
      idleRemindMs: 1_000 * MIN,
      quietMs: 1_000 * MIN,
      questionRemindMs: 1_000 * MIN,
    },
    router,
  );
  const id = w.create();
  w.say(id, 'Start');
  await w.settle();
  w.call(id, 'open_worker', { name, message: 'Build it.' });
  const answer = async () => {
    for (const sent of router.unplayed()) router.play({}, sent);
    await w.settle();
  };
  await answer();
  const sessionId = w.coordinators.worker(id, name)!.sessions[0]!.sessionId;
  await w.started(id, { sessionId });
  let input = w.inputs(id, sessionId)[0]!.inputId;
  w.device.emitAll(sessionId, claude.taken(input));
  await w.settle();
  let inTurn = true;
  let online = true;
  for (const s of steps) {
    if (typeof s === 'object') {
      for (let gone = 0; gone < s.advance * MIN; gone += every) {
        await w.tick(every);
        await answer();
      }
      continue;
    }
    if (s === 'offline' || s === 'online') {
      if (s === 'offline' && online) w.device.disconnect();
      if (s === 'online' && !online) w.device.connect(w.sessions);
      online = s === 'online';
      await w.settle();
      continue;
    }
    if (!online) continue;
    if (s === 'output' && inTurn) w.device.emit(sessionId, claude.text('working'));
    if ((s === 'stop' || s === 'turn') && inTurn) {
      w.device.emit(sessionId, claude.result({ inputs: [input], reply: 'done' }));
      inTurn = false;
    }
    await w.settle();
    if (s === 'turn' && w.call(id, 'message_worker', { name, message: 'Next.' }).ok) {
      await w.settle();
      input = w.inputs(id, sessionId).at(-1)!.inputId;
      w.device.emitAll(sessionId, claude.taken(input));
      inTurn = true;
    }
    await answer();
  }
  return w
    .thread(id)
    .filter((entry) => entry.content.event === 'worker_stalled')
    .map((entry) => ({ ...(entry.content as unknown as WorkerStalledContent), at: entry.at }));
}

const line = (told: Told) => (told.line === 'turn' ? TURN : SILENT);

describe('stall reminders (property, fixed seed)', () => {
  const kinds = [
    { what: 'anything', story: steps(4, 14) },
    { what: 'a long turn', story: longTurn },
    { what: 'the device away and back', story: awayAndBack },
  ];
  const stories = kinds.flatMap((kind) => [0, 1, 2, 3].map((nth) => ({ ...kind, nth })));
  it.each(stories)('$what, $nth: past its line, doubling in a spell, same at either pace', async ({ story, nth }) => {
    await fc.assert(
      fc.asyncProperty(story, async (steps) => {
        const fine = await play(steps, MIN / 2);
        const coarse = await play(steps, MIN);
        for (const told of [...fine, ...coarse])
          expect(Date.parse(told.at) - Date.parse(told.since)).toBeGreaterThan(line(told));
        for (const list of [fine, coarse]) {
          const spells = new Map<string, Told[]>();
          for (const told of list)
            spells.set(told.line + told.since, [...(spells.get(told.line + told.since) ?? []), told]);
          for (const spell of spells.values())
            spell.forEach((told, at) => {
              expect(told.count).toBe(at + 1);
              const before = spell[at - 1];
              if (before)
                expect(Date.parse(told.at) - Date.parse(before.at)).toBeGreaterThanOrEqual(
                  Math.min(line(told) * 2 ** before.count, CAP),
                );
            });
        }
        const shape = (list: Told[]) => list.map(({ line, since, count }) => ({ line, since, count }));
        expect(shape(coarse)).toEqual(shape(fine));
      }),
      // A path of one number starts at that story of the seed's.
      { numRuns: runs(1), path: String(nth) },
    );
  });
});
