import { describe, expect, it } from '@vibench/test-kit';
import { DEFAULT_WORK_HOURS, inWorkHours, workMsBetween, workSpan } from '../src/clocks/work-hours.ts';

// Working hours as coordinator.yaml has them (kb/plans/2026-12-22-coordinator-self-check.md). For any hours and
// times: work-hours.property.test.ts.

const HOUR = 3_600_000;
const SHANGHAI = 'Asia/Shanghai';
const NEW_YORK = 'America/New_York';
/** That time on the wall in Shanghai, which never sets its clock. */
const shanghai = (local: string) => Date.parse(local + '+08:00');
const hoursBetween = (from: number, to: number, hours: readonly string[], zone: string) =>
  workMsBetween(from, to, hours, zone) / HOUR;

describe('a span of working hours', () => {
  it.each([
    ['09:00-13:00', { start: 540, end: 780 }],
    ['9:30-13:05', { start: 570, end: 785 }],
    ['00:00-24:00', { start: 0, end: 1440 }],
    ['22:00-02:00', { start: 1320, end: 120 }],
    ['22:00-00:00', { start: 1320, end: 0 }],
  ])('%s', (text, span) => expect(workSpan(text)).toEqual(span));

  it.each([
    '',
    '9-13',
    '09:00',
    '09:00–13:00',
    '09:00 - 13:00',
    '09:60-10:00',
    '09:00-24:01',
    '25:00-26:00',
    '24:00-08:00',
    '09:00-09:00',
  ])('not one: %j', (text) => expect(workSpan(text)).toBeNull());
});

describe('the default working hours, 9 to 13 and 15 to 23', () => {
  it.each([
    ['08:59:59.999', false],
    ['09:00:00.000', true],
    ['12:59:59.999', true],
    ['13:00:00.000', false],
    ['14:59:59.999', false],
    ['15:00:00.000', true],
    ['22:59:59.999', true],
    ['23:00:00.000', false],
    ['03:00:00.000', false],
  ])('at %s: %s', (time, working) => {
    expect(inWorkHours(shanghai('2026-12-01T' + time), DEFAULT_WORK_HOURS, SHANGHAI)).toBe(working);
  });

  it.each([
    ['2026-12-01T12:00', '2026-12-01T16:00', 2],
    ['2026-12-01T13:00', '2026-12-01T15:00', 0],
    ['2026-12-01T22:30', '2026-12-02T09:30', 1],
    ['2026-12-01T00:00', '2026-12-02T00:00', 12],
    ['2026-12-01T10:00', '2026-12-08T10:00', 7 * 12],
    ['2026-12-01T16:00', '2026-12-01T12:00', 0],
  ])('from %s to %s: %d working hours', (from, to, hours) => {
    expect(hoursBetween(shanghai(from), shanghai(to), DEFAULT_WORK_HOURS, SHANGHAI)).toBe(hours);
  });

  it('are those of the zone given', () => {
    const at = shanghai('2026-12-01T10:00');
    expect(inWorkHours(at, DEFAULT_WORK_HOURS, SHANGHAI)).toBe(true);
    expect(inWorkHours(at, DEFAULT_WORK_HOURS, 'UTC')).toBe(false);
  });
});

describe('working hours', () => {
  it('may cross midnight', () => {
    const night = ['22:00-02:00'];
    const at = (local: string) => inWorkHours(shanghai(local), night, SHANGHAI);
    expect([at('2026-12-01T21:59'), at('2026-12-01T22:00'), at('2026-12-02T01:59'), at('2026-12-02T02:00')]).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect(hoursBetween(shanghai('2026-12-01T23:00'), shanghai('2026-12-02T22:30'), night, SHANGHAI)).toBe(3.5);
  });

  it('none: no time is a working time', () => {
    expect(inWorkHours(shanghai('2026-12-01T10:00'), [], SHANGHAI)).toBe(false);
    expect(hoursBetween(shanghai('2026-12-01T10:00'), shanghai('2026-12-09T10:00'), [], SHANGHAI)).toBe(0);
  });

  it('count once where two overlap', () => {
    const from = shanghai('2026-12-01T00:00');
    expect(hoursBetween(from, from + 24 * HOUR, ['09:00-13:00', '12:00-14:00', '10:00-11:00'], SHANGHAI)).toBe(5);
  });

  it('go by the clock on the wall on the day it is set', () => {
    const early = ['01:00-04:00'];
    // 2 to 3 is skipped on March 8, 1 to 2 comes twice on November 1.
    expect(
      hoursBetween(Date.parse('2026-03-08T00:00-05:00'), Date.parse('2026-03-08T12:00-04:00'), early, NEW_YORK),
    ).toBe(2);
    expect(
      hoursBetween(Date.parse('2026-11-01T00:00-04:00'), Date.parse('2026-11-01T12:00-05:00'), early, NEW_YORK),
    ).toBe(4);
  });
});
