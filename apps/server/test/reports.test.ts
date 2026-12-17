import { addRequestedVersion } from '../src/domain/issue-sessions/plans.ts';
import { listIssueItems } from '../src/domain/issue-sessions/issue-items.ts';
import { createHash } from 'node:crypto';
import { afterEach, expect, it } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import { applyReport, reportRefusal, stageReport, type ReportInput } from '../src/domain/issue-sessions/reports.ts';
import { issueRunActivities, submissionFiles, submissions, issueItems, issueItemVersions, files, issueRuns, sessionReports, sessionReportFiles, sessions, sessionItems } from '../src/db/schema.ts';
import { reportFixture, addSession, T } from './support/report-fixture.ts';
const fixtures: ReturnType<typeof reportFixture>[] = [];
function fixture(source: Parameters<typeof reportFixture>[0] = 'start') { const f = reportFixture(source); fixtures.push(f); return f; }
afterEach(() => fixtures.splice(0).forEach(({ db }) => db.$client.close()));
function file(name = 'home.png', text = 'bytes') { const bytes = Buffer.from(text); return { path: `/repo/tmp/${name}`, name, bytes, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), modifiedAt: T }; }
const basic: ReportInput = { development: 'none', verification: 'none', conclusion: '研究完成' };
function stage(f: ReturnType<typeof fixture>, input: ReportInput = basic) { return f.db.transaction(tx => stageReport(tx, f.reporter, input, T)); }
/** What the Reporter's plans asked the session's timeline to show (the device writes the item, reports.ts applyDevicePlan). */
const added: { sessionId: string; requestId: string; request: unknown }[] = [];
const timeline = { addRequest: (_tx: unknown, sessionId: string, input: { requestId: string; request: unknown }) => { added.push({ sessionId, ...input }); } } as never;
function apply(f: ReturnType<typeof fixture>, report: ReturnType<typeof stage>) { return f.db.transaction(tx => applyReport(tx, f.subject, report, T, timeline)); }
it('调研产物暂存无副作用，生效后出现一批产物和 turn_end，清掉暂存字节；重复 apply 幂等', () => {
  const f = fixture(); const r = stage(f, { ...basic, title: '研究', artifacts: [file('research.md')] });
  expect(f.db.select().from(submissions).all()).toHaveLength(0);
  expect(f.db.select().from(sessionReportFiles).get()?.bytes).not.toBeNull();
  expect(apply(f, r).followUp).toBeUndefined();
  expect(f.db.select().from(submissions).all()).toMatchObject([{ kind: 'artifacts', number: 1, title: '研究', reportId: r.id }]);
  expect(f.db.select().from(issueRuns).get()?.attentionReason).toBe('turn_end');
  expect(f.db.select().from(sessionReportFiles).get()?.bytes).toBeNull();
  expect(f.db.select().from(sessions).where(eq(sessions.id, 's')).get()?.reportStatus).toBe('reported');
  apply(f, r); expect(f.db.select().from(submissions).all()).toHaveLength(1);
});
it('最后一次成功的暂存为准，无效提交不替换之前的回报，旧暂存不能生效', () => {
  const f = fixture(); const a = stage(f, { ...basic, title: 'old', artifacts: [file()] });
  expect(() => stage(f, { ...basic, artifacts: [file()] })).toThrow();
  expect(f.db.select().from(sessionReports).get()?.status).toBe('staged');
  const b = stage(f); expect(f.db.select().from(sessionReports).where(eq(sessionReports.id, a.id)).get()?.status).toBe('superseded');
  apply(f, a); expect(f.db.select().from(issueItems).all()).toHaveLength(0);
  apply(f, b); expect(f.db.select().from(sessionReports).where(eq(sessionReports.id, b.id)).get()?.status).toBe('applied');
});
it('只认当前 Reporter，并从库中重查传来的过时会话对象', () => {
  const f = fixture(); expect(reportRefusal(f.db, f.subject)?.code).toBe('not_reporter');
  f.db.update(sessions).set({ reporterSessionId: null }).where(eq(sessions.id, 's')).run();
  expect(reportRefusal(f.db, f.reporter)?.code).toBe('report_closed');
  expect(() => stage(f)).toThrow();
});
for (const situation of ['message', 'ended', 'superseded', 'turn', 'busy', 'reporter'] as const)
  it(`${situation} 作废，既无文件也无关注，旧 Reporter 不清掉新 Reporter 的状态`, () => {
    const f = fixture(); const r = stage(f, { ...basic, title: 'a', artifacts: [file()] });
    if (situation === 'message') f.db.insert(sessionItems).values({ sessionId: 's', kind: 'user_message', data: { kind: 'user_message', text: 'new', delivery: 'delivered' }, createdAt: T, updatedAt: T }).run();
    if (situation === 'ended') f.db.update(issueRuns).set({ status: 'done', endedAt: T }).run();
    if (situation === 'superseded') addSession(f.db, 'next', 'manual');
    if (situation === 'turn') f.db.update(sessions).set({ turnCount: 2 }).where(eq(sessions.id, 's')).run();
    if (situation === 'busy') f.db.update(sessions).set({ turnActive: true }).where(eq(sessions.id, 's')).run();
    if (situation === 'reporter') f.db.update(sessions).set({ reporterSessionId: null }).where(eq(sessions.id, 's')).run();
    apply(f, r); expect(f.db.select().from(sessionReports).get()?.status).toBe('void');
    expect(f.db.select().from(issueItems).all()).toHaveLength(0);
    expect(f.db.select().from(issueRuns).get()?.attentionReason).toBeNull();
    expect(f.db.select().from(sessions).where(eq(sessions.id, 's')).get()?.reportStatus).toBe(situation === 'reporter' ? 'reporting' : null);
  });
for (const verdict of ['pass', 'fail', 'needs_user'] as const)
  it(`${verdict}：仅截图也能验证；证据与同名产物分别保存`, () => {
    const f = fixture(); const r = stage(f, { ...basic, verification: 'done', verdict, confirmItems: verdict === 'needs_user' ? ['请真人说话'] : [], evidence: [file()], title: '设计', artifacts: [file()] });
    apply(f, r);
    const verification = f.db.select().from(submissions).where(eq(submissions.kind, 'verification')).get()!;
    expect(verification).toMatchObject({ number: 1, verdict, conclusion: basic.conclusion, reportId: r.id, confirmItems: verdict === 'needs_user' ? ['请真人说话'] : [] });
    expect(f.db.select().from(submissionFiles).where(eq(submissionFiles.submissionId, verification.id)).all().map(l => l.role)).toEqual(['evidence']);
    // The evidence is a file of the verification, the artifact of the same name a version of its item.
    expect(f.db.select().from(issueItems).all().map(i => i.type)).toEqual(['artifact']);
    expect(f.db.select().from(files).all().map(file => file.name)).toEqual(['home.png', 'home.png']);
    expect(f.db.select().from(issueRuns).get()).toMatchObject({ status: verdict === 'fail' ? 'running' : 'pending_acceptance', attentionReason: verdict === 'pass' ? 'verification_passed' : verdict === 'fail' ? 'verification_failed' : 'verification_needs_user' });
  });
it('产物按最新 sha 去重，变化出新版本；两次同名证据各建一项第 1 版', () => {
  const f = fixture();
  for (const content of ['one', 'one', 'two']) {
    f.db.update(sessions).set({ reportStatus: 'reporting' }).where(eq(sessions.id, 's')).run();
    apply(f, stage(f, { ...basic, verification: 'done', verdict: 'pass', evidence: [file()], title: '设计', artifacts: [file('mockup.html', content)] }));
  }
  expect(f.db.select().from(submissions).where(eq(submissions.kind, 'artifacts')).all().map(s => s.number)).toEqual([1, 2]);
  expect(f.db.select().from(submissions).where(eq(submissions.kind, 'verification')).all().map(s => s.number)).toEqual([1, 2, 3]);
  const items = f.db.select().from(issueItems).all();
  expect(items.map(i => i.type)).toEqual(['artifact']);
  expect(f.db.select().from(submissionFiles).where(eq(submissionFiles.role, 'evidence')).all()).toHaveLength(3);
  const versions = f.db.select().from(issueItemVersions).all();
  expect(versions.map(v => v.version)).toEqual([1, 2]);
  expect(versions.every(v => v.content === '')).toBe(true);
});
it('Review 和验证同时交：报告分别归档，截图只挂验证，批次各自计数', () => {
  const f = fixture('review');
  apply(f, stage(f, { verification: 'done', verdict: 'pass', conclusion: '完成', reviewReport: file('review.md'), report: file('accept.md'), evidence: [file()] }));
  const rows = f.db.select().from(submissions).all();
  expect(rows.map(r => [r.kind, r.number])).toEqual([['review', 1], ['verification', 1]]);
  const links = f.db.select().from(submissionFiles).all();
  expect(links.map(l => [l.submissionId, l.role, l.position])).toEqual([[rows[0]!.id, 'report', 0], [rows[1]!.id, 'report', 0], [rows[1]!.id, 'evidence', 0]]);
  expect(f.db.select().from(files).all().map(r => r.name).sort()).toEqual(['home.png', 'review-report.md', 'verification-report.md']);
  expect(f.db.select().from(issueItems).all()).toHaveLength(0);
});
it('Review 未验证时截图归 Review，并持久化下一环供重启恢复', () => {
  const f = fixture('review'); const r = stage(f, { verification: 'none', conclusion: '审完', reviewReport: file('review.md'), evidence: [file()] });
  expect(apply(f, r).followUp).toBe('verification');
  expect(f.db.select().from(sessionReports).get()).toMatchObject({ status: 'applied', followUp: 'verification', followUpAt: null, outcome: { followUp: 'verification' } });
  const [review] = f.db.select().from(submissions).all();
  expect(review).toMatchObject({ kind: 'review', number: 1, reportId: r.id });
  expect(f.db.select().from(submissionFiles).all().map(l => [l.submissionId, l.role])).toEqual([[review!.id, 'report'], [review!.id, 'evidence']]);
});
it('总结只返回路径，标题只补空标题；大文件不存字节', () => {
  const f = fixture(); const large = { ...file(), size: 2 * 1024 * 1024, bytes: null };
  expect(apply(f, stage(f, { ...basic, summaryPath: 'kb/session.md', sessionTitle: '\n  第一行\n第二行', title: '图', artifacts: [large] })).summaryPath).toBe('/repo/kb/session.md');
  expect(f.db.select().from(files).get()?.bytes).toBeNull();
  expect(f.db.select().from(sessions).where(eq(sessions.id, 's')).get()?.title).toBe('第一行');
  f.db.update(sessions).set({ reportStatus: 'reporting' }).where(eq(sessions.id, 's')).run();
  apply(f, stage(f, { ...basic, sessionTitle: '不覆盖' }));
  expect(f.db.select().from(sessions).where(eq(sessions.id, 's')).get()?.title).toBe('第一行');
});
const invalid: Array<[string, Partial<ReportInput>, ('start' | 'review' | 'verification')?]> = [
  ['开发必填', { development: undefined }], ['验证必填', { verification: undefined }],
  ['验证不收开发', {}, 'verification'], ['审查不收开发', {}, 'review'],
  ['结论必填', { verification: 'done', evidence: [file()] }], ['证据必填', { verification: 'done', verdict: 'pass' }],
  ['待确认必填', { verification: 'done', verdict: 'needs_user', evidence: [file()] }],
  ['非待确认不收 confirm', { verification: 'done', verdict: 'pass', evidence: [file()], confirmItems: ['x'] }],
  ['未验证不收 verdict', { verdict: 'pass' }], ['未验证不收 report', { report: file('report.md') }],
  ['普通会话不收 review report', { reviewReport: file('review.md') }], ['游离证据', { evidence: [file()] }],
  ['产物批次名必填', { artifacts: [file()] }], ['工作区之外', { title: 'a', artifacts: [{ ...file(), path: '/repo-other/a.png' }] }],
  ['总结越界', { summaryPath: '../secret' }], ['证据同名', { verification: 'done', verdict: 'pass', evidence: [file(), file()] }],
  ['产物保留名', { title: 'a', artifacts: [file('verification-report.md')] }], ['报告必须 md', { verification: 'done', verdict: 'pass', report: file() }],
  ['小文件缺内容', { title: 'a', artifacts: [{ ...file(), bytes: null }] }],
  ['哈希不符', { title: 'a', artifacts: [{ ...file(), sha256: '0'.repeat(64) }] }],
];
for (const [name, changes, source] of invalid) it(`拒绝：${name}`, () => {
  const f = fixture(source); expect(() => stage(f, { ...basic, ...changes } as ReportInput)).toThrow();
  expect(f.db.select().from(sessionReports).all()).toHaveLength(0);
});

function planningFixture() {
  const f = fixture();
  f.db.update(sessions).set({ purpose: 'planning' }).where(eq(sessions.id, 's')).run();
  f.db.update(issueRuns).set({ autoReview: true, verificationMode: 'auto' }).run();
  return f;
}
it('规划文件只在生效时成为非原生 plan、版本和关注；最后提交胜出，重复生效幂等', () => {
  const f = planningFixture();
  const old = stage(f, { ...basic, plan: file('plan.md', 'old') });
  const text = '  # 方案\n原文\n  ';
  const report = stage(f, { ...basic, plan: file('plan.md', text) });
  expect(f.db.select().from(issueItemVersions).all()).toHaveLength(0);
  apply(f, old);
  const result = apply(f, report);
  expect(result.followUp).toBeUndefined();
  const version = f.db.select().from(issueItemVersions).get()!;
  expect(version).toMatchObject({ version: 1, content: text, filePath: '/repo/tmp/plan.md', requestId: `plan_report_${report.id}` });
  expect(added.at(-1)).toEqual({ sessionId: 's', requestId: `plan_report_${report.id}`, request: { kind: 'plan', native: false, via: 'reporter', plan: { plan: text, planFilePath: '/repo/tmp/plan.md' } } });
  expect(listIssueItems(f.db, 'i')[0]!.versions[0]).toMatchObject({ via: 'reporter', state: 'pending' });
  const activity = f.db.select().from(issueRunActivities).all().find(a => a.kind === 'plan_version')!;
  expect(activity.data).toMatchObject({ version: 1, versionId: version.id });
  expect(f.db.select().from(issueRuns).get()).toMatchObject({ attentionReason: 'plan', attentionActivityId: activity.id });
  expect(result.webEvents.map(e => e.type)).toEqual(expect.arrayContaining(['issue.item.updated']));
  apply(f, report);
  expect(f.db.select().from(issueItemVersions).all()).toHaveLength(1);
});
// Any initial or added session without plan mode may submit one (kb/plans/2026-11-11-plan-as-issue-data.md):
for (const [purpose, source, planMode] of [
  [null, 'execute', false], ['planning', 'start', true],
] as const) it(`拒绝 plan：${purpose}/${source}/${planMode}`, () => {
  const f = fixture(source);
  f.db.update(sessions).set({ purpose, planMode }).where(eq(sessions.id, 's')).run();
  expect(() => stage(f, { ...basic, plan: file('plan.md') })).toThrow(expect.objectContaining({ status: 422, code: 'invalid_report' }));
});
for (const bad of ['extension', 'size', 'empty', 'utf8', 'outside', 'missing', 'hash'] as const)
  it(`拒绝无效 plan 文件：${bad}`, () => {
    const f = planningFixture();
    const plan = file(bad === 'extension' ? 'plan.txt' : 'plan.md', bad === 'empty' ? ' \n ' : '# Plan');
    if (bad === 'size') plan.size = 1024 * 1024 + 1;
    if (bad === 'outside') plan.path = '/other/plan.md';
    if (bad === 'utf8') { plan.bytes = Buffer.from([0xff]); plan.size = 1; plan.sha256 = createHash('sha256').update(plan.bytes).digest('hex'); }
    if (bad === 'hash') plan.sha256 = '0'.repeat(64);
    expect(() => stage(f, { ...basic, plan: { ...plan, bytes: bad === 'missing' ? null : plan.bytes } })).toThrow(expect.objectContaining({ status: 422, code: 'invalid_report' }));
  });
it('新输入使暂存 plan 作废，不创建请求或版本', () => {
  const f = planningFixture(); const report = stage(f, { ...basic, plan: file('plan.md') });
  f.db.insert(sessionItems).values({ sessionId: 's', kind: 'user_message', data: { kind: 'user_message', text: 'new', delivery: 'delivered' }, createdAt: T, updatedAt: T }).run();
  apply(f, report);
  expect(f.db.select().from(issueItemVersions).all()).toHaveLength(0);
  expect(f.db.select().from(sessionReports).get()?.status).toBe('void');
});

it('Reporter 与原生 plan 共用编号；Agent 来源不因有路径而变成 reporter', () => {
  const f = planningFixture();
  // The native plan's version, as its request event writes it on the device path (reactions/request.ts).
  f.db.transaction(tx => addRequestedVersion(tx, f.subject, 'native-plan', { plan: '# Native', planFilePath: '/repo/tmp/native.md' }, false, T));
  apply(f, stage(f, { ...basic, plan: file('plan.md') }));
  const versions = listIssueItems(f.db, 'i')[0]!.versions;
  expect(versions.map(v => v.version)).toEqual([1, 2]);
  expect(versions[0]).not.toHaveProperty('via');
  expect(versions[1]).toMatchObject({ via: 'reporter', state: 'pending' });
});
it('恰好 1 MiB 的 plan 接受，UTF-8 BOM 和首尾空白保留在快照', () => {
  const f = planningFixture();
  const content = '\uFEFF' + ' '.repeat(1024 * 1024 - 5) + '#\n';
  const plan = file('PLAN.MD', content);
  expect(plan.size).toBe(1024 * 1024);
  const report = stage(f, { ...basic, plan });
  plan.bytes.fill(0);
  apply(f, report);
  expect(f.db.select().from(issueItemVersions).get()?.content).toBe(content);
});
