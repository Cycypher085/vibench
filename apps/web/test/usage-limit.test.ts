import { describe, expect, it } from 'vitest';
import type { UsageLimitView } from '../src/lib/api/types.ts';
import { limitFacts, manualReasonText, usageLimitDisplay, usageWindowLabel } from '../src/lib/usage-limit.ts';
import { issue, session } from './support/items.ts';

// What the web says about an issue waiting for Claude's usage limit to reset (PRD 2): Claude's own
// words, the window and when it resets in local time, and what happens next. Times here are local,
// so the tests read the same in any time zone.

const local = (day: number, hours: number, minutes = 0, seconds = 0) => new Date(2026, 9, day, hours, minutes, seconds);
const iso = (...parts: Parameters<typeof local>) => local(...parts).toISOString();
const TEXT = "You've hit your session limit · resets 5pm (Asia/Singapore)";

function waiting(fields: Partial<UsageLimitView> = {}): UsageLimitView {
  return {
    phase: 'waiting',
    hitAt: iso(21, 16, 54),
    resetsAt: iso(21, 17, 0),
    window: 'five_hour',
    continueAt: iso(21, 17, 1, 4),
    manualReason: null,
    ...fields,
  };
}

function limited(usageLimit: UsageLimitView | null) {
  return issue({
    run: {
      status: 'usage_limited',
      errorText: TEXT,
      session: session({ busy: false, usageLimit }),
    },
  });
}

describe('等待额度显示什么', () => {
  it('自动继续开着：Claude 的原文、窗口、重置时间和"约 HH:MM 自动继续"', () => {
    const shown = usageLimitDisplay(limited(waiting()), local(21, 16, 56).getTime());

    expect(shown).toEqual({
      text: TEXT,
      window: '5 小时额度',
      resets: '17:00',
      facts: '5 小时额度 · 17:00 重置',
      next: { kind: 'auto', text: '约 17:01 自动继续' },
    });
  });

  it('跨天的重置时间和自动继续时间都带日期', () => {
    const shown = usageLimitDisplay(
      limited(waiting({ resetsAt: iso(22, 9, 0), continueAt: iso(22, 9, 1), window: 'seven_day' })),
      local(21, 23, 10).getTime(),
    );

    expect(shown).toMatchObject({
      window: '7 天额度',
      resets: '10月22日 09:00',
      next: { kind: 'auto', text: '约 10月22日 09:01 自动继续' },
    });
  });

  it('需要手动继续：每种原因一句话', () => {
    const now = local(21, 16, 56).getTime();
    const cases = [
      ['beyond_horizon', '需要手动继续：重置在 24 小时以后'],
      ['reset_unknown', '需要手动继续：不知道重置时间'],
      ['rearm_cap', '需要手动继续：连续撞到额度'],
      ['cancelled', '需要手动继续：你取消了自动继续'],
      ['halted', '需要手动继续：Claude 保护暂停期间不自动继续'],
    ] as const;
    for (const [manualReason, text] of cases) {
      expect(usageLimitDisplay(limited(waiting({ continueAt: null, manualReason })), now).next).toEqual({
        kind: 'manual',
        text,
      });
    }
  });

  it('不认识的原因原样说出来，没有原因时只说需要手动继续', () => {
    const now = local(21, 16, 56).getTime();
    const future = waiting({ continueAt: null, manualReason: 'org_paused' as UsageLimitView['manualReason'] });

    expect(usageLimitDisplay(limited(future), now).next.text).toBe('需要手动继续：org_paused');
    expect(usageLimitDisplay(limited(waiting({ continueAt: null })), now).next.text).toBe('需要手动继续');
  });

  it('自动继续已经发出、还没有结果：正在继续…', () => {
    const shown = usageLimitDisplay(limited(waiting({ phase: 'continuing' })), local(21, 17, 2).getTime());

    expect(shown.next).toEqual({ kind: 'continuing', text: '正在继续…' });
  });

  it('过了继续时间两分钟还在等（例如设备离线）：已过重置时间，等设备连上后继续', () => {
    const continueAt = local(21, 17, 1, 4).getTime();

    expect(usageLimitDisplay(limited(waiting()), continueAt + 2 * 60_000).next.kind).toBe('auto');
    expect(usageLimitDisplay(limited(waiting()), continueAt + 2 * 60_000 + 1).next).toEqual({
      kind: 'overdue',
      text: '已过重置时间，等设备连上后继续',
    });
  });

  it('不知道重置时间和窗口：不编造', () => {
    const shown = usageLimitDisplay(
      limited(waiting({ resetsAt: null, window: null, continueAt: null, manualReason: 'reset_unknown' })),
      local(21, 16, 56).getTime(),
    );

    expect(shown).toMatchObject({ window: null, resets: null });
  });

  it('等待记录没有了（手动继续已认领）：原文还在，只说需要手动继续', () => {
    expect(usageLimitDisplay(limited(null), local(21, 16, 56).getTime())).toEqual({
      text: TEXT,
      window: null,
      resets: null,
      facts: '不知道重置时间',
      next: { kind: 'manual', text: '需要手动继续' },
    });
  });
});

describe('额度窗口和原因的中文名', () => {
  it('5 小时、7 天有中文名，其他原样显示，没有就是 null', () => {
    expect(usageWindowLabel('five_hour')).toBe('5 小时额度');
    expect(usageWindowLabel('seven_day')).toBe('7 天额度');
    expect(usageWindowLabel('seven_day_opus')).toBe('seven_day_opus');
    expect(usageWindowLabel(null)).toBeNull();
  });

  it('手动原因的说法', () => {
    expect(manualReasonText('cancelled')).toBe('你取消了自动继续');
    expect(manualReasonText(null)).toBeNull();
  });

  it('时间线和动态里的一行：窗口 · 重置时间，都不知道时说不知道', () => {
    const now = local(21, 16, 56).getTime();

    expect(limitFacts({ resetsAt: iso(21, 17, 0), window: 'five_hour' }, now)).toBe('5 小时额度 · 17:00 重置');
    expect(limitFacts({ resetsAt: iso(21, 17, 0), window: null }, now)).toBe('17:00 重置');
    expect(limitFacts({ resetsAt: null, window: 'seven_day' }, now)).toBe('7 天额度 · 不知道重置时间');
    expect(limitFacts(undefined, now)).toBe('不知道重置时间');
  });
});
