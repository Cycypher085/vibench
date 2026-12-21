import { describe, expect, it } from 'vitest';
import { fc } from '../../../packages/connection/test/support/property.ts';
import { clockOn, dayLabel, dayLine, formatFull, fullTime } from '../src/lib/format.ts';

describe('Thread 里条目的时间（clockOn）', () => {
  const today = new Date(2026, 11, 21, 15, 40);
  const at = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m, d, h, min).toISOString();
  it('今天只写时:分，昨天写「昨天」，今年更早的写月日，往年带年份', () => {
    expect(clockOn(at(2026, 11, 21, 14, 32), today)).toBe('14:32');
    expect(clockOn(at(2026, 11, 20, 9, 5), today)).toBe('昨天 09:05');
    expect(clockOn(at(2026, 11, 19, 14, 32), today)).toBe('12月19日 14:32');
    expect(clockOn(at(2025, 11, 31, 23, 59), today)).toBe('2025年12月31日 23:59');
  });
  it('跨零点：00:00 是今天，前一分钟是昨天；1 月 1 日的昨天是去年', () => {
    expect(clockOn(at(2026, 11, 21, 0, 0), today)).toBe('00:00');
    expect(clockOn(at(2026, 11, 20, 23, 59), today)).toBe('昨天 23:59');
    expect(clockOn(at(2026, 11, 31, 23, 59), new Date(2027, 0, 1, 0, 1))).toBe('昨天 23:59');
    expect(clockOn(at(2026, 11, 30, 23, 59), new Date(2027, 0, 1, 0, 1))).toBe('2026年12月30日 23:59');
  });
  it('同一天只有时:分；别的天以日期开头、以时:分结尾', () => {
    fc.assert(
      fc.property(
        fc.date({ min: new Date(2020, 0, 1), max: new Date(2030, 0, 1), noInvalidDate: true }),
        fc.date({ min: new Date(2020, 0, 1), max: new Date(2030, 0, 1), noInvalidDate: true }),
        (when, now) => {
          const text = clockOn(when.toISOString(), now);
          const clock = `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
          if (when.toDateString() === now.toDateString()) expect(text).toBe(clock);
          else {
            expect(text).toMatch(/^(昨天|(\d{4}年)?\d{1,2}月\d{1,2}日) \d\d:\d\d$/);
            expect(text.endsWith(' ' + clock)).toBe(true);
          }
        },
      ),
    );
  });
});

describe('完整时间（鼠标移到 Thread 的时间上）', () => {
  it('年月日、周几、时分秒', () => {
    expect(fullTime(new Date(2026, 11, 21, 14, 32, 5).toISOString())).toBe('2026年12月21日 周一 14:32:05');
    expect(fullTime(new Date(2027, 0, 3, 3, 4, 5).toISOString())).toBe('2027年1月3日 周日 03:04:05');
  });
});

describe('换天的日期线（dayLine）', () => {
  const today = new Date(2026, 11, 21, 15, 40);
  it('今天、昨天带名字，更早的只写日期和周几，往年带年份', () => {
    expect(dayLine(new Date(2026, 11, 21, 9, 0).toISOString(), today)).toBe('今天 · 12月21日 周一');
    expect(dayLine(new Date(2026, 11, 20, 23, 0).toISOString(), today)).toBe('昨天 · 12月20日 周日');
    expect(dayLine(new Date(2026, 11, 19, 8, 0).toISOString(), today)).toBe('12月19日 周六');
    expect(dayLine(new Date(2025, 11, 19, 8, 0).toISOString(), today)).toBe('2025年12月19日 周五');
  });
});

describe('哪一天（动态、Issue 栏的头部）', () => {
  const now = new Date(2026, 9, 27, 0, 30);
  it('今天、昨天，别的日子写日期，不是今年的带年份', () => {
    expect(dayLabel(new Date(2026, 9, 27, 0, 5), now)).toBe('今天');
    expect(dayLabel(new Date(2026, 9, 26, 23, 50), now)).toBe('昨天');
    expect(dayLabel(new Date(2026, 9, 12, 9, 3), now)).toBe('10月12日');
    expect(dayLabel(new Date(2025, 11, 31, 9, 3), now)).toBe('2025年12月31日');
  });
});

describe('完整时间（鼠标停在时间上时显示）', () => {
  it('本地时间的年月日时分秒，补零', () => {
    expect(formatFull(new Date(2026, 9, 21, 18, 17, 9).toISOString())).toBe('2026-10-21 18:17:09');
    expect(formatFull(new Date(2027, 0, 2, 3, 4, 5).toISOString())).toBe('2027-01-02 03:04:05');
  });
});
