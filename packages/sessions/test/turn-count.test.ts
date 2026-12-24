import { describe, expect, it } from '@vibench/test-kit';
import fc from 'fast-check';
import { claude } from '../src/testing.ts';
import { DEVICE, openSession, rig, sendInput, type Rig } from './support/host.ts';

// The package hands over a turn_ended each time it counts a turn (turnCount). The Coordinator's
// replyInFlight (kb/plans/coordinator/clocks-and-recovery.md「读设备副本的地方用哪个判断」) stands on it:
// a session whose turnCount is past the turns the Thread has seen has a turn's end on its way. A turn
// counted without its event would leave that Worker's reply "on its way" for ever, and its idle and the
// quiet would never be told.

const SEED = 20261211;

type Step = 'completed' | 'error' | 'interrupted' | 'background' | 'own' | 'empty' | 'restart';
const steps = fc.array(fc.constantFrom<Step>('completed', 'error', 'interrupted', 'background', 'own', 'empty', 'restart'), {
  minLength: 1,
  maxLength: 8,
});

async function play(r: Rig, id: string, step: Step, at: number): Promise<void> {
  const device = r.runner.device(DEVICE);
  if (step === 'restart') {
    r.restart();
    await r.settle();
    return;
  }
  if (step === 'own' || step === 'empty') {
    // The turns claude opens itself: one with a reply is a turn, an empty one is none.
    device.emit(id, step === 'own' ? claude.result({ reply: 'the task is done' }) : claude.emptyResult());
    await r.settle();
    return;
  }
  const text = `step ${at}`;
  sendInput(r, id, text);
  await r.settle();
  const inputs = [r.runner.inputId(id, text)];
  const turn =
    step === 'background'
      ? claude.turn({ inputs, background: 1, reply: 'started it' })
      : claude.turn({ inputs, reply: 'done', ...(step === 'completed' ? {} : { end: step }) });
  device.emitAll(id, turn);
  await r.settle();
}

describe('a counted turn is a turn_ended handed over', () => {
  // Four draws a test: all forty in one went past its five seconds on a busy machine.
  const firsts = Array.from({ length: 10 }, (_, nth) => nth * 4);
  it.each(firsts)('property (fixed seed), from draw %i: after any run of turns, the turns counted are the turn_ended events taken', async (from) => {
    await fc.assert(
      fc.asyncProperty(steps, async (list) => {
        const r = await rig();
        const id = openSession(r, { observeGit: false });
        await r.settle();
        r.runner.device(DEVICE).emit(id, claude.started());
        await r.settle();
        for (const [at, step] of list.entries()) {
          await play(r, id, step, at);
          const ended = r.taken.filter((event) => event.kind === 'turn_ended' && event.sessionId === id);
          expect({ step, counted: r.sessions.get(id)!.turnCount }).toEqual({ step, counted: ended.length });
        }
        r.client.close();
      }),
      // A path of one number starts at that draw of the seed's.
      { seed: SEED, numRuns: 4, path: String(from) },
    );
  });
});
