import { describe, expect, it } from 'vitest';
import { reminderBar } from '../src/lib/coordinator-reminders.ts';

// The bar of the Router's pending reminders under the middle column's head (D296).

const NOW = new Date(2026, 11, 3, 15, 0);
const due = (id: string, dueAt: Date, text: string) => ({
  id,
  dueAt: dueAt.toISOString(),
  text,
  createdAt: new Date(2026, 11, 3, 14, 0).toISOString(),
});
const CI = due('R1', new Date(2026, 11, 3, 15, 30), '看 CI 跑完没有');
const REVIEW = due('R3', new Date(2026, 11, 3, 18, 5), '问一下 review\n第二行也看得到');
const TOMORROW = due('R2', new Date(2026, 11, 4, 9, 0), '看夜里的构建');

describe('reminderBar：没到点的提醒的信息条', () => {
  it('没有提醒就没有条', () => {
    expect(reminderBar([], NOW, { open: false })).toBeNull();
    expect(reminderBar([], NOW, { open: false, ended: true })).toBeNull();
  });

  it('一个时一行：到点的时间和那句话，没有展开的按钮', () => {
    expect(reminderBar([CI], NOW, { open: false })).toEqual({
      rows: [{ id: 'R1', at: '15:30', text: '看 CI 跑完没有' }],
      toggle: null,
      note: null,
    });
  });

  it('多行的那句：收起时几行接成一行，「展开」看全文（审阅 B4）', () => {
    const lines = due('R4', new Date(2026, 11, 3, 16, 0), '发布前核对 CI\n只检查，不发布');
    expect(reminderBar([lines], NOW, { open: false })).toEqual({
      rows: [{ id: 'R4', at: '16:00', text: '发布前核对 CI / 只检查，不发布' }],
      toggle: '展开',
      note: null,
    });
    expect(reminderBar([lines], NOW, { open: true })).toEqual({
      rows: [{ id: 'R4', at: '16:00', text: '发布前核对 CI\n只检查，不发布' }],
      toggle: '收起',
      note: null,
    });
  });

  it('一行的那句看页面上被没被截，不按字数猜：截了才有「展开」，展开后「收起」（审阅 B4）', () => {
    const long = due('R5', new Date(2026, 11, 3, 16, 0), '查'.repeat(60));
    expect(reminderBar([long], NOW, { open: false })?.toggle).toBeNull();
    expect(reminderBar([CI], NOW, { open: false, clipped: true })).toEqual({
      rows: [{ id: 'R1', at: '15:30', text: '看 CI 跑完没有' }],
      toggle: '展开',
      note: null,
    });
    expect(reminderBar([CI], NOW, { open: true, clipped: true })?.toggle).toBe('收起');
  });

  it('Coordinator 结束了，提醒还在：照样列出，说明暂不触发、Reopen 后会叫醒 Router（审阅 B3）', () => {
    expect(reminderBar([CI], NOW, { open: false, ended: true })).toEqual({
      rows: [{ id: 'R1', at: '15:30', text: '看 CI 跑完没有' }],
      toggle: null,
      note: '已经 end，这些提醒先不触发；Reopen 之后，到点的会叫醒 Coordinator',
    });
  });

  it('几个时只写最近的一个和「还有 N 个」，点开列出全部、按钮改成收起；不是今天的写日期', () => {
    expect(reminderBar([CI, REVIEW, TOMORROW], NOW, { open: false })).toEqual({
      rows: [{ id: 'R1', at: '15:30', text: '看 CI 跑完没有' }],
      toggle: '还有 2 个',
      note: null,
    });
    expect(reminderBar([CI, REVIEW, TOMORROW], NOW, { open: true })).toEqual({
      rows: [
        { id: 'R1', at: '15:30', text: '看 CI 跑完没有' },
        { id: 'R3', at: '18:05', text: '问一下 review\n第二行也看得到' },
        { id: 'R2', at: '12月4日 09:00', text: '看夜里的构建' },
      ],
      toggle: '收起',
      note: null,
    });
  });
});
