import { describe, expect, it } from 'vitest';
import { dayLabel, formatFull } from '../src/lib/format.ts';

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
