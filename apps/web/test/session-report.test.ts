import { expect, it } from 'vitest';
import { turnReportLine } from '../src/lib/turn-report.ts';
import type { TurnReport } from '../src/lib/api/types.ts';
import { session } from '../src/storybook/fixtures.ts';
import { EMPTY_REPORT } from '../src/storybook/report-fixture.ts';

const applied: TurnReport = {
  ...EMPTY_REPORT,
  id: 'a',
  turnItemId: 2,
  at: '',
  conclusion: '做好了',
  development: 'done',
  verification: 'none',
  outcome: { followUp: 'verification' },
};
it('回报的标签与历史后续分别显示，后续按实际会话编号', () => {
  const work = session();
  const check = session({ id: 'check', source: 'verification', previousSessionId: work.id });
  const line = turnReportLine(applied, work.id, [work, session({ id: 'manual' }), check]);
  expect(line.facts).toEqual([
    { label: '做了开发', framed: true },
    { label: '没做验证', framed: false },
  ]);
  expect(line.after).toBe('开了验证会话 #3');
  expect(turnReportLine(applied, work.id, []).after).toBe('即将开验证会话');
  expect(turnReportLine({ ...applied, followUpAt: 'today' }, work.id, []).after).toBe('没有开验证会话');
});
it('验证保留结论、待确认数量；合并、plan 和 Code Review 有自己的标签', () => {
  const verified = {
    ...applied,
    development: null,
    verification: 'done',
    verdict: 'needs_user',
    confirmItems: ['手机'],
  } as const;
  expect(
    turnReportLine({ ...verified, confirmItems: [...verified.confirmItems] }, '', []).facts.map((f) => f.label),
  ).toEqual(['做了验证', '待你确认 1 项']);
  for (const [report, label] of [
    [{ outcome: { merge: 'done' } }, '合并成功'],
    [{ outcome: { attention: 'plan' } }, '交了 plan'],
    [{ submissions: [{ id: 'r', kind: 'review', number: 2 }] }, '交了 Code Review'],
  ] as const)
    expect(
      turnReportLine(
        {
          ...applied,
          development: null,
          ...report,
          submissions: 'submissions' in report ? [...report.submissions] : [],
        },
        '',
        [],
      ).facts[0]?.label,
    ).toBe(label);
});
