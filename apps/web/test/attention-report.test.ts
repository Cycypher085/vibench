import { describe, expect, it } from 'vitest';
import type {
  VerificationSubmission,
  ArtifactSubmission,
  FileRef,
  ReviewSubmission,
  Session,
  Submission,
} from '../src/lib/api/types.ts';
import { attentionReport, pathTarget, reportFiles, reportParts } from '../src/lib/attention-report.ts';
import { EMPTY_REPORT } from '../src/storybook/report-fixture.ts';
import { at, issue, session } from './support/items.ts';

// 待你处理 shows the report that raised it (kb/plans/2026-11-12-pending-shows-its-report.md): the
// attention names its report, the session gives its latest applied one with the submissions it
// wrote; the card shows that report's contents only when the two are the same report.

const file = (path: string): FileRef => ({
  id: `fil_${path.replaceAll('/', '_')}`,
  name: path.split('/').at(-1)!,
  mime: path.endsWith('.png') ? 'image/png' : path.endsWith('.html') ? 'text/html' : 'text/markdown',
  size: 100,
  stored: true,
  deviceId: 'dsp_macmini',
  path,
  artifact: null,
});

const report = (id: string | null, submissions: NonNullable<Session['report']>['submissions'] = []) => ({
  ...EMPTY_REPORT,
  status: 'reported' as const,
  error: null,
  conclusion: '三版设计稿',
  at: at(30),
  id,
  submissions,
});

const waiting = (reportId: string | null, held: ReturnType<typeof report> | null) =>
  issue({
    run: {
      attention: { reason: 'turn_end', since: at(30), note: null, reportId },
      session: session({ report: held }),
    },
  });

describe('待你处理显示哪一份回报', () => {
  it('关注指着的就是会话最近一次生效的回报：显示它', () => {
    const held = report('rep_2');
    expect(attentionReport(waiting('rep_2', held))).toBe(held);
  });

  it('关注不是回报引起的（没调用工具的回合、Reporter 失败）：不显示上一份回报', () => {
    expect(attentionReport(waiting(null, report('rep_1')))).toBeNull();
  });

  it('关注指着的和会话的回报对不上，或者会话还没有生效的回报：不显示', () => {
    expect(attentionReport(waiting('rep_2', report('rep_1')))).toBeNull();
    expect(attentionReport(waiting('rep_2', report(null)))).toBeNull();
    expect(attentionReport(waiting('rep_2', null))).toBeNull();
    expect(attentionReport(issue({ run: { attention: null, session: session({ report: report('rep_2') }) } }))).toBeNull();
    expect(attentionReport(issue({ run: { attention: { reason: 'turn_end', since: at(30), note: null, reportId: 'rep_2' }, session: null } }))).toBeNull();
  });
});

describe('一份回报交了什么', () => {
  const design = file('/repo/tmp/design/a.html');
  const designB = file('/repo/tmp/design/b.html');
  const shot = file('/repo/tmp/shots/login.png');
  const verificationReport = file('/repo/tmp/verification.md');
  const reviewReport = file('/repo/tmp/review.md');
  const log = file('/repo/tmp/review-tests.log');
  const artifacts: ArtifactSubmission = {
    kind: 'artifacts', id: 'sub_art', number: 2, title: '三版设计稿', sessionId: 'ses_1', submittedAt: at(30), files: [design, designB],
  };
  const older: ArtifactSubmission = { ...artifacts, id: 'sub_old', number: 1, title: '上一版', submittedAt: at(10) };
  const verification: VerificationSubmission = {
    kind: 'verification', id: 'sub_acc', number: 3, sessionId: 'ses_1', verdict: 'pass', conclusion: '通过', confirmItems: [],
    submittedAt: at(30), invalidatedAt: null, verificationPlan: null, report: verificationReport, files: [shot],
  };
  const review: ReviewSubmission = {
    kind: 'review', id: 'sub_rev', number: 1, sessionId: 'ses_1', submittedAt: at(30), report: reviewReport, conclusion: null, files: [log],
  };
  const list: Submission[] = [older, verification, review, artifacts];

  it('按回报写的 id 从提交列表里取出验证、Code Review 和产物，不带别的回报交的', () => {
    const parts = reportParts(
      report('rep_2', [
        { id: 'sub_art', kind: 'artifacts', number: 2 },
        { id: 'sub_acc', kind: 'verification', number: 3 },
        { id: 'sub_rev', kind: 'review', number: 1 },
      ]),
      list,
    );
    expect(parts.verification).toBe(verification);
    expect(parts.review).toBe(review);
    expect(parts.artifacts).toEqual([artifacts]);
    expect(parts.missing).toEqual([]);
  });

  it('列表里还没有的（列表在回报生效之前读的）报出来；列表还没读到时全都没取到', () => {
    const held = report('rep_2', [
      { id: 'sub_art', kind: 'artifacts', number: 2 },
      { id: 'sub_new', kind: 'verification', number: 4 },
    ]);
    const parts = reportParts(held, list);
    expect(parts.artifacts).toEqual([artifacts]);
    expect(parts.verification).toBeUndefined();
    expect(parts.missing).toEqual(['sub_new']);
    expect(reportParts(held, undefined).missing).toEqual(['sub_art', 'sub_new']);
  });

  it('只交了结论的回报：什么都不取', () => {
    expect(reportParts(report('rep_2'), list)).toEqual({ verification: undefined, review: undefined, artifacts: [], missing: [] });
  });

  it('回报交的全部文件：报告、证据、产物', () => {
    const parts = reportParts(
      report('rep_2', [
        { id: 'sub_acc', kind: 'verification', number: 3 },
        { id: 'sub_rev', kind: 'review', number: 1 },
        { id: 'sub_art', kind: 'artifacts', number: 2 },
      ]),
      list,
    );
    expect(reportFiles(parts)).toEqual([verificationReport, shot, reviewReport, log, design, designB]);
  });
});

describe('Agent 话里的路径对上这份回报的文件', () => {
  const a = file('/repo/tmp/design/a.html');
  const b = file('/repo/tmp/design/b.html');
  const other = file('/elsewhere/design/a.html');
  const attachment: FileRef = { ...file('/x/spec.md'), path: null, deviceId: null };

  it('绝对路径完全相同', () => {
    expect(pathTarget('/repo/tmp/design/a.html', [a, b])).toBe(a);
  });

  it('相对路径以 / 接在文件路径的末尾', () => {
    expect(pathTarget('tmp/design/b.html', [a, b])).toBe(b);
    expect(pathTarget('b.html', [a, b])).toBe(b);
  });

  it('对上两个文件：不认', () => {
    expect(pathTarget('design/a.html', [a, b, other])).toBeUndefined();
    expect(pathTarget('/repo/tmp/design/a.html', [a, b, other])).toBe(a);
  });

  it('目录、只接上半截名字、不相干的路径、没有路径的文件：不认', () => {
    expect(pathTarget('tmp/design', [a, b])).toBeUndefined();
    expect(pathTarget('tmp/design/', [a, b])).toBeUndefined();
    expect(pathTarget('n/a.html', [a])).toBeUndefined();
    expect(pathTarget('/repo/tmp/design/c.html', [a, b])).toBeUndefined();
    expect(pathTarget('spec.md', [attachment])).toBeUndefined();
    expect(pathTarget('', [a])).toBeUndefined();
  });
});
