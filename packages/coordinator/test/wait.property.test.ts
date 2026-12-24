import { describe, expect, it } from '@vibench/test-kit';
import { waitCheckOf } from '../src/workers/stall.ts';
import { fc } from './support/property.ts';

// The times of the wait check for any background tasks and any stretches in which nothing can be sent (a turn,
// the user talking with the Worker, its device away), looked at once a minute as the clock does
// (kb/plans/2026-12-22-background-wait-check.md, acceptance criteria 2 to 5). Minutes everywhere.

const MIN = 60_000;
const CHECK = 20;
const REPEAT = 30;
const LIMITS = { waitCheckMs: CHECK * MIN, waitRepeatMs: REPEAT * MIN, backoffCapMs: 24 * 60 * MIN };
const END = 600;
const iso = (minute: number) => new Date(Date.parse('2026-12-01T10:00:00.000Z') + minute * MIN).toISOString();

interface Span {
  from: number;
  length: number;
}
interface Check {
  at: number;
  count: number;
  /** When the oldest task then began. */
  since: number;
}
const covers = ({ from, length }: Span, minute: number) => from <= minute && minute < from + length;

/** The checks sent over END minutes. */
function play(tasks: Span[], blocked: Span[], cacheTtlMinutes: number): Check[] {
  const checks: Check[] = [];
  for (let minute = 0; minute <= END; minute++) {
    const starts = tasks.filter((task) => covers(task, minute)).map((task) => task.from);
    if (!starts.length || blocked.some((span) => covers(span, minute))) continue;
    const since = Math.min(...starts);
    const last = checks.at(-1);
    const asked = { waitCheckedAt: last ? iso(last.at) : null, waitCount: last?.count ?? 0 };
    const count = waitCheckOf({ since: iso(since), cacheTtlMinutes }, asked, LIMITS, iso(minute));
    if (count !== null) checks.push({ at: minute, count, since });
  }
  return checks;
}

const span = (longest: number) =>
  fc.record({ from: fc.integer({ min: 0, max: END }), length: fc.integer({ min: 1, max: longest }) });
const cache = fc.constantFrom(5, 60);

describe('the times of the wait check (property, fixed seed)', () => {
  it('one task: counted one by one, the k-th never before its time, every gap short of the cache unless blocked', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 60 }), fc.array(span(90), { maxLength: 5 }), (from, blocked) => {
        const task = { from, length: END };
        const free = play([task], [], 60);
        expect(free.map((check) => check.at)).toEqual(
          Array.from({ length: free.length }, (_, k) => from + CHECK + k * REPEAT),
        );
        expect(free.at(-1)!.at).toBeGreaterThan(END - REPEAT);
        const checks = play([task], blocked, 60);
        checks.forEach((check, k) => {
          expect(check.count).toBe(k + 1);
          expect(check.at).toBeGreaterThanOrEqual(from + CHECK + k * REPEAT);
          expect(blocked.some((each) => covers(each, check.at))).toBe(false);
          // Late only because something was in the way, and then at once.
          const due = k === 0 ? from + CHECK : checks[k - 1]!.at + REPEAT;
          for (let minute = due; minute < check.at; minute++)
            expect(blocked.some((each) => covers(each, minute))).toBe(true);
        });
      }),
    );
  });

  it('one task, a cache of 5 minutes: at waitCheckMs × (2^k − 1)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 60 }), (from) => {
        expect(play([{ from, length: END }], [], 5).map((check) => check.at - from)).toEqual([20, 60, 140, 300]);
      }),
    );
  });

  it('any tasks: goes on for one that ran at the last check, starts again for one begun since, never two close together', () => {
    fc.assert(
      fc.property(
        fc.array(span(200), { minLength: 1, maxLength: 8 }),
        fc.array(span(60), { maxLength: 4 }),
        cache,
        (tasks, blocked, cacheTtlMinutes) => {
          const checks = play(tasks, blocked, cacheTtlMinutes);
          checks.forEach((check, k) => {
            const before = checks[k - 1];
            const goesOn = before !== undefined && check.since < before.at;
            expect(check.count).toBe(goesOn ? before.count + 1 : 1);
            if (goesOn) expect(check.at - before.at).toBeGreaterThanOrEqual(REPEAT);
            else expect(check.at - check.since).toBeGreaterThanOrEqual(CHECK);
          });
        },
      ),
    );
  });
});
