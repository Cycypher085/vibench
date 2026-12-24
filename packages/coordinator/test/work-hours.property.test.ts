import { describe, expect, it } from '@vibench/test-kit';
import { inWorkHours, workMsBetween, workSpan } from '../src/clocks/work-hours.ts';
import { fc } from './support/property.ts';

// What holds of working hours whatever they are, in zones that set their clocks and in ones that do not.

const ZONES = [
  'Asia/Shanghai',
  'UTC',
  'America/New_York',
  'Australia/Lord_Howe',
  'Asia/Kolkata',
  'America/St_Johns',
  'Africa/Casablanca',
];
const YEAR_START = Date.parse('2026-01-01T00:00:00Z');
const YEAR = 365 * 86_400_000;
const ALL_DAY = ['00:00-24:00'];

const two = (n: number) => String(n).padStart(2, '0');
const clock = (minutes: number) => two(Math.floor(minutes / 60)) + ':' + two(minutes % 60);
const span = fc
  .tuple(fc.integer({ min: 0, max: 1439 }), fc.integer({ min: 0, max: 1440 }))
  .filter(([start, end]) => start !== end)
  .map(([start, end]) => clock(start) + '-' + clock(end));
const hours = fc.array(span, { maxLength: 4 });
const zone = fc.constantFrom(...ZONES);
const instant = fc.integer({ min: YEAR_START, max: YEAR_START + YEAR });
/** Up to twelve days, in order. */
const times = (count: number) =>
  fc
    .tuple(
      instant,
      fc.array(fc.integer({ min: 0, max: 6 * 86_400_000 }), { minLength: count - 1, maxLength: count - 1 }),
    )
    .map(([from, steps]) => steps.reduce((all, step) => [...all, all.at(-1)! + step], [from]));

describe('the working time between two times', () => {
  it('is never more than the time that passed, nor less than none', () => {
    fc.assert(
      fc.property(times(2), hours, zone, ([from, to], spans, timeZone) => {
        const worked = workMsBetween(from!, to!, spans, timeZone);
        expect(worked).toBeGreaterThanOrEqual(0);
        expect(worked).toBeLessThanOrEqual(to! - from!);
      }),
    );
  });

  it('is that of its two parts together, wherever it is cut', () => {
    fc.assert(
      fc.property(times(3), hours, zone, ([from, cut, to], spans, timeZone) => {
        const between = (a: number, b: number) => workMsBetween(a, b, spans, timeZone);
        expect(between(from!, cut!) + between(cut!, to!)).toBe(between(from!, to!));
      }),
    );
  });

  it('is all of it when the whole day is working time', () => {
    fc.assert(
      fc.property(times(2), hours, zone, ([from, to], spans, timeZone) => {
        expect(workMsBetween(from!, to!, [...spans, ...ALL_DAY], timeZone)).toBe(to! - from!);
      }),
    );
  });
});

it('a time is a working one exactly when the clock on the wall is within a span', () => {
  const walls = new Map(
    ZONES.map((timeZone) => [
      timeZone,
      new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
    ]),
  );
  fc.assert(
    fc.property(instant, hours, zone, (at, spans, timeZone) => {
      const wall = walls.get(timeZone)!.format(at);
      const within = spans.some((text) => {
        const [start, end] = text.split('-') as [string, string];
        return start < end ? start <= wall && wall < end : start <= wall || wall < end;
      });
      expect(inWorkHours(at, spans, timeZone)).toBe(within);
    }),
  );
});

it('any span that starts at one minute and ends at another is read', () => {
  fc.assert(
    fc.property(span, (text) => {
      const { start, end } = workSpan(text)!;
      expect(clock(start) + '-' + clock(end)).toBe(text);
    }),
  );
});
