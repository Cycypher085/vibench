import { describe, expect, it } from '@vibench/test-kit';
import { claude } from '@vibench/sessions/testing';
import { clockStory, MIN, tally } from './support/clock-story.ts';
import { ScriptedRouter } from './support/scripted-router.ts';
import { seam } from './support/world.ts';

// The pace of tick (kb/plans/coordinator/clocks-and-recovery.md「实施步骤」B5, criterion 15's last line for all
// five): the same story replayed with a tick every second, seven seconds and a minute, events at the same
// times between the ticks and the Router answering after each: as many records of each kind, about each
// thing. The rounds keep the package's own pace (clockEveryMs, 5 seconds), as on a server.

/** Short limits, so that every clock has its say within the story's thirteen and a half minutes. */
const LIMITS = {
  stallSilentMs: 2 * MIN,
  stallTurnMs: 11 * MIN,
  idleRemindMs: 3 * MIN,
  questionRemindMs: 3 * MIN,
  quietMs: 3 * MIN,
};

async function replay(every: number) {
  const router = new ScriptedRouter();
  const w = await seam(LIMITS, router);
  const story = await clockStory(w, router, [4, 7]);
  const start = w.clock.at;
  let next = start;
  let nextSessionPoll = start;
  /** Ticks on the grid up to start + t, then the clock to it (an event happens there, between ticks). */
  const until = async (t: number) => {
    while (next <= start + t) {
      // Vary only the Coordinator pace. The device still needs to settle the completed
      // Worker turn, but polling its queues on every 1 s tick dominates this test.
      w.clock.advance(next - w.clock.at);
      if (next >= nextSessionPoll) {
        w.sessions.tick();
        nextSessionPoll = next + 10_000;
      }
      w.coordinators.tick();
      await w.settle();
      await story.answer();
      next += every;
    }
    w.clock.advance(start + t - w.clock.at);
  };
  await until(8 * MIN);
  // slow says something: a new spell of no output, in the same turn.
  w.device.emit(story.slow.sessionId, claude.text('Still building.'));
  await w.settle();
  await until(8.5 * MIN);
  w.say(story.still, 'Anything left?');
  await w.settle();
  await until(10.5 * MIN);
  const asked = w.coordinators.questions(story.busy)[0]!.askedEntry;
  w.coordinators.answerGroup(
    story.busy,
    asked,
    [
      { n: 1, option: 'a' },
      { n: 2, option: 'b' },
    ],
    'alice',
  );
  await w.settle();
  await until(13.5 * MIN);
  return story.records();
}

// Worked out by hand for the story: slow stalls with no output at 2 and 6 minutes, after its words at 8
// minutes again at 10, then past its turn's length at 11; done idles at 3; the Question group is noted again
// at 3 and 9 and answered before the next; the reminders fire at 4 and 7; still is quiet at 3, stirred by
// the user at 8.5 and quiet again three minutes after the Router's answer (between 11.5 and 13 minutes,
// with the pace).
const EXPECTED = {
  reminder_due: 2,
  'reminder_due crd_1': 2,
  worker_stalled: 4,
  'worker_stalled slow': 4,
  worker_idle: 1,
  'worker_idle done': 1,
  question: 2,
  'question Q1': 2,
  quiet: 2,
  'quiet crd_2': 2,
};

describe('the pace of tick', () => {
  it.each([1_000, 7_000, MIN])('a tick every %d ms: as many records of each kind, about each thing', async (every) => {
    expect(tally(await replay(every))).toEqual(EXPECTED);
  });
});
