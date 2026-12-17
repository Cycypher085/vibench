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
// What happens happens on whole minutes and the lines are whole minutes, so a tick every 15 seconds and
// one every minute see each line passed in the same minute: the only difference is when in it.

const MIN = 60_000;
const SILENT = 2 * MIN;
const TURN = 7 * MIN;
const CAP = 16 * MIN;
const name = 'builder';

type Step = { advance: number } | 'output' | 'turn' | 'stop' | 'offline' | 'online';
const step: fc.Arbitrary<Step> = fc.oneof(
  { arbitrary: fc.integer({ min: 1, max: 5 }).map((minutes): Step => ({ advance: minutes })), weight: 5 },
  { arbitrary: fc.constantFrom<Step>('output', 'turn', 'stop', 'offline', 'online'), weight: 4 },
);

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
  it('each one past its line, doubling within a spell, the same however often tick runs', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(step, { minLength: 4, maxLength: 14 }), async (steps) => {
        const fine = await play(steps, 15_000);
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
      { numRuns: runs(12) },
    );
  });
});
