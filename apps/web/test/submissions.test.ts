import { describe, expect, it } from 'vitest';
import type { VerificationSubmission, IssueActivity, Session } from '../src/lib/api/types.ts';
import {
  awaitedVerification,
  pastNeedsUser,
  reportParagraph,
  reviewOf,
  submittedAny,
  verdictOf,
  voided,
} from '../src/lib/submissions.ts';
import { EMPTY_REPORT } from '../src/storybook/report-fixture.ts';
import { at, issue, session } from './support/items.ts';

// Agent verification and Code Review on the web (M3「申请验收」「验证记录」, follow-up plan): what the
// session list and the card show of a verdict and of a report, and the start of a report in the
// pending action. The issue form's rows are follow-ups.test.ts. The rules are the server's (kb/docs/server-api.md); the
// web only shows them.

describe('会话列表和卡片上的申请与结论', () => {
  it('Code Review 会话按报告：交过、还没交；别的会话没有报告这回事', () => {
    expect(reviewOf(session({ source: 'review', review: { number: 1, submittedAt: at(3) } }))).toBe('submitted');
    expect(reviewOf(session({ source: 'review', review: null }))).toBe('none');
    expect(reviewOf(session({ source: 'manual' }))).toBeUndefined();
  });

  it('验证会话按结论：通过、不通过、还没有结论；不认识的结论原样；没交的别的会话没有结论这回事', () => {
    const verification = (verdict: string | null) =>
      session({
        source: 'verification',
        verification: verdict === null ? null : { number: 1, verdict, submittedAt: at(3) },
      });
    expect(verdictOf(verification('pass'))).toBe('pass');
    expect(verdictOf(verification('fail'))).toBe('fail');
    expect(verdictOf(verification(null))).toBe('none');
    expect(verdictOf(verification('partial'))).toBe('unknown');
  });

  it('别的会话自己验证过就按它最近一次的结论着色；没交过就没有结论这回事（不写「还没有」）', () => {
    const own = (verdict: string | null, source: Session['source'] = 'manual') =>
      session({ source, verification: verdict === null ? null : { number: 2, verdict, submittedAt: at(3) } });
    expect(verdictOf(own('pass'))).toBe('pass');
    expect(verdictOf(own('fail', 'start'))).toBe('fail');
    expect(verdictOf(own('partial', 'execute'))).toBe('unknown');
    expect(verdictOf(own(null))).toBeUndefined();
    expect(verdictOf(own(null, 'start'))).toBeUndefined();
  });
});

describe('待你确认只标 Issue 正在等的那一次', () => {
  // A session's report that handed in verification `number`, as the main session holds it.
  const handedIn = (id: string, number: number) => ({
    ...EMPTY_REPORT,
    status: 'reported' as const,
    error: null,
    conclusion: '验证要你确认',
    at: at(30),
    id,
    submissions: [{ id: `sub_${number}`, kind: 'verification' as const, number }],
  });
  const needsUser = (number: number) => ({ number, verdict: 'needs_user', submittedAt: at(30) });
  const attention = (reason: string, reportId: string | null) => ({ reason, since: at(30), note: null, reportId });

  it('关注由交这次验证的回报引起：Issue 在等它，不算过期', () => {
    const waiting = issue({
      run: {
        attention: attention('verification_needs_user', 'rep_1'),
        session: session({ report: handedIn('rep_1', 1), verification: needsUser(1) }),
      },
    });
    expect(awaitedVerification(waiting)).toBe(1);
    expect(pastNeedsUser(waiting, needsUser(1))).toBe(false);
  });

  it('#33：做事会话的第 1 次已经过期，合并会话交的第 2 次在等', () => {
    const merging = issue({
      run: {
        status: 'pending_merge',
        attention: attention('merge_needs_user', 'rep_4'),
        session: session({ id: 'ses_4', source: 'merge', report: handedIn('rep_4', 2), verification: needsUser(2) }),
      },
    });
    expect(awaitedVerification(merging)).toBe(2);
    expect(pastNeedsUser(merging, needsUser(1))).toBe(true);
    expect(pastNeedsUser(merging, needsUser(2))).toBe(false);
  });

  it('确认通过进了 To Merge（merge_ready 不带回报）：过期', () => {
    const ready = issue({
      run: {
        status: 'pending_merge',
        attention: attention('merge_ready', null),
        session: session({ report: handedIn('rep_1', 1), verification: needsUser(1) }),
      },
    });
    expect(awaitedVerification(ready)).toBeNull();
    expect(pastNeedsUser(ready, needsUser(1))).toBe(true);
  });

  it('关注清掉了，或者 Issue 已经结束：过期', () => {
    const held = session({ report: handedIn('rep_1', 1), verification: needsUser(1) });
    expect(pastNeedsUser(issue({ run: { attention: null, session: held } }), needsUser(1))).toBe(true);
    expect(pastNeedsUser(issue({ run: { status: 'done', attention: null, session: held } }), needsUser(1))).toBe(true);
  });

  it('关注指着的回报和主会话的对不上：过期', () => {
    const other = issue({
      run: {
        attention: attention('verification_needs_user', 'rep_2'),
        session: session({ report: handedIn('rep_1', 1), verification: needsUser(1) }),
      },
    });
    expect(awaitedVerification(other)).toBeNull();
    expect(pastNeedsUser(other, needsUser(1))).toBe(true);
  });

  it('通过、不通过和不认识的结论从不算过期的待你确认；没有结论也不算', () => {
    const over = issue({ run: { attention: null } });
    for (const verdict of ['pass', 'fail', 'partial']) {
      expect(pastNeedsUser(over, { number: 1, verdict })).toBe(false);
    }
    expect(pastNeedsUser(over, null)).toBe(false);
  });
});

describe('验证记录：有没有提交，哪一次作废了', () => {
  it('只交方案也读取验证记录，不影响 Code Review 记录', () => {
    const uploaded = { kind: 'verification_plan_uploaded' } as IssueActivity;
    expect(submittedAny([session()], [uploaded])).toBe(true);
    expect(submittedAny([session()], [uploaded], 'review')).toBe(false);
  });

  const submitted = (sessionId: string): IssueActivity =>
    ({
      id: 'act_1',
      issueId: 'iss_1',
      kind: 'verification_submitted',
      data: { number: 1, verdict: 'pass' },
      sessionId,
      sessionItemId: null,
      attention: null,
      createdAt: at(2),
      updatedAt: at(2),
    }) as IssueActivity;

  it('会话有最近一次提交，或者动态里交过结论（那一次作废了，会话上就没有了）：有提交可读；都没有就不读', () => {
    const own = session({ verification: { number: 1, verdict: 'pass', submittedAt: at(3) } });
    expect(submittedAny([session(), own], undefined)).toBe(true);
    expect(submittedAny([session()], [submitted('ses_1')])).toBe(true);
    expect(submittedAny([session()], [])).toBe(false);
    expect(submittedAny([session()], undefined)).toBe(false);
  });

  it('Code Review 记录：会话交过报告，或者动态里交过报告；验证的提交不算', () => {
    const reviewed = session({ source: 'review', review: { number: 1, submittedAt: at(3) } });
    const verdict = session({ verification: { number: 1, verdict: 'pass', submittedAt: at(3) } });
    const report = { ...submitted('ses_1'), kind: 'review_submitted', data: { number: 1 } } as IssueActivity;
    expect(submittedAny([session(), reviewed], undefined, 'review')).toBe(true);
    expect(submittedAny([session()], [report], 'review')).toBe(true);
    expect(submittedAny([verdict], [submitted('ses_1')], 'review')).toBe(false);
    expect(submittedAny([reviewed], [report])).toBe(false);
  });

  it('作废的一次：invalidatedAt 有值；null 不算', () => {
    const submission = { number: 1, sessionId: 'ses_3', verdict: 'pass', submittedAt: at(3) } as VerificationSubmission;
    expect(voided({ ...submission, invalidatedAt: at(4) })).toBe(true);
    expect(voided({ ...submission, invalidatedAt: null })).toBe(false);
  });
});


describe('卡片上报告的第一段', () => {
  it('跳过开头的标题和空行，取第一段，去掉 Markdown 的记号，连成一行', () => {
    const report = '# 验证报告：登录接口\n\n结论：**通过**。三条要求都满足。\n\n1. 锁定：满足';
    expect(reportParagraph(report)).toBe('结论：通过。三条要求都满足。');
    expect(reportParagraph('第一行\n第二行 `pnpm test`\n\n第二段')).toBe('第一行 第二行 pnpm test');
  });

  it('开头的 frontmatter 不算；第一段是列表时照样取，去掉列表的记号', () => {
    expect(reportParagraph('---\nverdict: fail\n---\n\n## 结果\n- 第 2 条不满足\n- 其余满足')).toBe(
      '第 2 条不满足 其余满足',
    );
  });

  it('只有标题或者什么都没有：没有第一段', () => {
    expect(reportParagraph('# 验证报告\n\n## 依据\n')).toBeUndefined();
    expect(reportParagraph('  \n')).toBeUndefined();
  });
});
