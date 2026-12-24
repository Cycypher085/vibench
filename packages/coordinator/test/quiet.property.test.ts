import { describe, expect, it } from '@vibench/test-kit';
import { type BallFacts, ballOf, HOLDERS } from '../src/clocks/quiet.ts';
import { fc } from './support/property.ts';

// B4 of kb/plans/coordinator/clocks-and-recovery.md「测试与验证」, the second property: for any facts (the
// Workers' states and replyInFlight, Questions, reminders, the Router's state, what pendingForRouter says),
// ballOf says where the ball is as the table in「全局静默」does, row by row. Written against the pure
// function, no world.

const facts: fc.Arbitrary<BallFacts> = fc.record({
  workers: fc.array(
    fc.record({
      state: fc.constantFrom('working', 'waiting_system', 'waiting_user', 'idle', 'error', null),
      replyInFlight: fc.boolean(),
    }),
    { maxLength: 4 },
  ),
  openQuestions: fc.nat({ max: 3 }),
  openReviews: fc.nat({ max: 3 }),
  blockingFlag: fc.boolean(),
  pendingReminders: fc.nat({ max: 3 }),
  mutedTask: fc.boolean(),
  routerState: fc.constantFrom('idle', 'processing', 'waiting', 'stopped' as const),
  pending: fc.record({ wakes: fc.boolean(), blockedBy: fc.option(fc.integer({ min: 1, max: 50 }), { nil: null }) }),
});

/** The table, one row after another. */
function byTheTable(f: BallFacts): string[] {
  const rows: [string, boolean][] = [
    ['working', f.workers.some((w) => w.state === 'working')],
    ['waiting_system', f.workers.some((w) => w.state === 'waiting_system')],
    ['waiting_user', f.workers.some((w) => w.state === 'waiting_user')],
    ['question', f.openQuestions > 0],
    ['review', f.openReviews > 0],
    ['flag', f.blockingFlag],
    ['reminder', f.pendingReminders > 0],
    ['muted', f.mutedTask === true],
    ['router', f.routerState !== 'idle'],
    ['pending', f.pending.wakes || f.pending.blockedBy !== null],
    ['reply', f.workers.some((w) => w.replyInFlight)],
  ];
  return rows.filter(([, holds]) => holds).map(([ball]) => ball);
}

describe('where the ball is (property, fixed seed)', () => {
  it('ballOf says what the table says, row by row', () => {
    fc.assert(
      fc.property(facts, (f) => {
        expect([...ballOf(f)].sort()).toEqual(byTheTable(f).sort());
      }),
    );
  });

  it('someone has it: the eight of the first kind; the Router or on its way: the other three', () => {
    expect([...HOLDERS].sort()).toEqual([
      'flag',
      'muted',
      'question',
      'reminder',
      'review',
      'waiting_system',
      'waiting_user',
      'working',
    ]);
  });

  it('nobody and nothing: nowhere', () => {
    const none: BallFacts = {
      workers: [{ state: 'idle', replyInFlight: false }],
      openQuestions: 0,
      openReviews: 0,
      blockingFlag: false,
      pendingReminders: 0,
      routerState: 'idle',
      pending: { wakes: false, blockedBy: null },
    };
    expect(ballOf(none)).toEqual([]);
  });
});
