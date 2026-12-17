import { createHash } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import type { VerificationSubmission, ArtifactSubmission, ReviewSubmission, Submission } from '@vibench/http';
import { files, issueRunActivities, issueItems, submissionFiles, submissions, sessions } from '../src/db/schema.ts';
import { appliedReport, turnEnded } from './support/applied-report.ts';
import { startSession, startTestServer } from './support/harness.ts';

// What a Reporter's report leaves once applied (kb/plans/2026-11-10-submission-model/unified-submissions.md): at
// most one submission of each kind, numbered within the issue and the kind, the report pointing back
// at it; evidence and reports are files of a submission, never items.

function file(cwd: string, name: string, text: string = `# ${name}`) {
  const bytes = Buffer.from(text);
  return {
    path: `${cwd}/out/${name}`,
    name,
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    modifiedAt: null,
    bytes,
  };
}

async function setup(source: 'start' | 'review' = 'review') {
  const server = await startTestServer();
  const context = await startSession(server);
  await turnEnded(server, context.sessionId, context.dispatcher);
  const db = server.runtime.db;
  db.update(sessions).set({ source }).where(eq(sessions.id, context.sessionId)).run();
  const cwd = db.select().from(sessions).where(eq(sessions.id, context.sessionId)).get()!.cwd;
  const list = async (): Promise<Submission[]> =>
    (await server.api.get(`/api/issues/${context.issue.id}/submissions`)).body.submissions;
  return { ...context, server, db, cwd, list };
}

describe('一份回报生效后的提交', () => {
  it('验证、Code Review、产物各一条：序号从 1 起，文件按角色放好，都指回这份回报', async () => {
    const c = await setup();
    const applied = appliedReport(c.server, c.sessionId, {
      verification: 'done',
      verdict: 'needs_user',
      confirmItems: ['看一下手机上的样子'],
      conclusion: '基本可以',
      report: file(c.cwd, 'accept.md', '# 验证\n全部通过'),
      reviewReport: file(c.cwd, 'review.md', '# 审查'),
      evidence: [file(c.cwd, 'home.png', 'png-1'), file(c.cwd, 'checks.log', '9 tests passed\n')],
      title: '设计稿',
      artifacts: [file(c.cwd, 'mockup.html', '<p>1</p>')],
    });

    const list = await c.list();
    expect(list.map((s) => [s.kind, s.number])).toEqual([
      ['artifacts', 1],
      ['review', 1],
      ['verification', 1],
    ]);
    const artifacts = list[0] as ArtifactSubmission;
    const review = list[1] as ReviewSubmission;
    const verification = list[2] as VerificationSubmission;
    expect(verification).toMatchObject({
      sessionId: c.sessionId,
      verdict: 'needs_user',
      conclusion: '基本可以',
      confirmItems: ['看一下手机上的样子'],
      verificationPlan: null,
      invalidatedAt: null,
      report: { name: 'verification-report.md', mime: 'text/markdown', stored: true, artifact: null },
    });
    expect(verification.files.map((f) => [f.name, f.artifact])).toEqual([
      ['home.png', null],
      ['checks.log', null],
    ]);
    const log = verification.files.find((f) => f.name === 'checks.log')!;
    expect(log.mime).toBe('text/plain');
    const response = await fetch(`${c.server.url}/api/issues/${c.issue.id}/files/${log.id}`, { headers: c.server.api.headers() });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('9 tests passed\n');
    expect(review).toMatchObject({
      sessionId: c.sessionId,
      conclusion: '基本可以',
      report: { name: 'review-report.md', artifact: null },
      files: [],
    });
    expect(artifacts).toMatchObject({ title: '设计稿', sessionId: c.sessionId });
    expect(artifacts.files).toHaveLength(1);
    expect(artifacts.files[0]).toMatchObject({
      name: 'mockup.html',
      mime: 'text/html',
      path: `${c.cwd}/out/mockup.html`,
      artifact: { version: 1 },
    });
    for (const ref of [verification.report!, ...verification.files, review.report, ...artifacts.files]) {
      expect(ref.id).toMatch(/^fil_/);
      expect(ref.deviceId).toBe(c.db.select().from(sessions).where(eq(sessions.id, c.sessionId)).get()!.deviceId);
    }

    // The rows: sub_ ids, the report's id, and each file's role and position.
    const rows = c.db.select().from(submissions).orderBy(asc(submissions.createdAt)).all();
    expect(rows.every((row) => row.id.startsWith('sub_') && row.reportId === applied.report.id)).toBe(true);
    const roles = (id: string) =>
      c.db
        .select()
        .from(submissionFiles)
        .where(eq(submissionFiles.submissionId, id))
        .orderBy(asc(submissionFiles.role), asc(submissionFiles.position))
        .all()
        .map((row) => `${row.role} ${row.position}`);
    // Positions count within a role: the order of the evidence, the order of a batch's artifacts.
    expect(roles(verification.id)).toEqual(['evidence 0', 'evidence 1', 'report 0']);
    expect(roles(review.id)).toEqual(['report 0']);
    expect(roles(artifacts.id)).toEqual(['artifact 0']);

    // Only the artifact is an item; only it was pushed as an item update.
    const items = (await c.server.api.get(`/api/issues/${c.issue.id}/items`)).body.items;
    expect(items.map((item: any) => [item.type, item.name])).toEqual([['artifact', 'mockup.html']]);
    expect(items[0].versions[0].file).toMatchObject({ id: artifacts.files[0]!.id, path: `${c.cwd}/out/mockup.html` });
    expect(items[0].versions[0].filePath).toBeNull();
    expect(artifacts.files[0]!.artifact).toEqual({ itemId: items[0].id, version: 1 });
    const pushed = applied.webEvents.filter((event) => event.type === 'issue.item.updated');
    expect(pushed.map((event) => 'item' in event && event.item.name)).toEqual(['mockup.html']);
  });

  it('每种各自编号；产物没变就不建提交；动态写 number 和 submissionId', async () => {
    const c = await setup('start');
    const work = {
      development: 'done' as const,
      verification: 'done' as const,
      verdict: 'pass' as const,
      conclusion: '完成',
    };
    appliedReport(c.server, c.sessionId, {
      ...work,
      evidence: [file(c.cwd, 'a.png', '1')],
      title: '第一批',
      artifacts: [file(c.cwd, 'spec.md', 'v1')],
    });
    appliedReport(c.server, c.sessionId, {
      ...work,
      evidence: [file(c.cwd, 'a.png', '2')],
      title: '没变',
      artifacts: [file(c.cwd, 'spec.md', 'v1')],
    });
    appliedReport(c.server, c.sessionId, {
      ...work,
      verdict: 'fail',
      evidence: [file(c.cwd, 'a.png', '3')],
      title: '第二批',
      artifacts: [file(c.cwd, 'spec.md', 'v2')],
    });

    const list = await c.list();
    expect(list.filter((s) => s.kind === 'verification').map((s) => s.number)).toEqual([1, 2, 3]);
    const batches = list.filter((s): s is ArtifactSubmission => s.kind === 'artifacts');
    expect(batches.map((s) => [s.number, s.title, s.files[0]!.artifact?.version])).toEqual([
      [1, '第一批', 1],
      [2, '第二批', 2],
    ]);
    // Evidence of the same name is a new file each time, never a version of anything.
    const evidence = list.filter((s): s is VerificationSubmission => s.kind === 'verification').map((s) => s.files[0]!);
    expect(new Set(evidence.map((f) => f.id)).size).toBe(3);
    expect(evidence.every((f) => f.artifact === null && f.name === 'a.png')).toBe(true);

    const activities = c.db.select().from(issueRunActivities).orderBy(asc(issueRunActivities.createdAt)).all();
    expect(activities.filter((a) => a.kind === 'verification_submitted').map((a) => a.data)).toEqual([
      { number: 1, verdict: 'pass' },
      { number: 2, verdict: 'pass' },
      { number: 3, verdict: 'fail' },
    ]);
    expect(activities.filter((a) => a.kind === 'artifacts_submitted').map((a) => a.data)).toEqual([
      { submissionId: batches[0]!.id, title: '第一批', count: 1 },
      { submissionId: batches[1]!.id, title: '第二批', count: 1 },
    ]);
    expect(activities.some((a) => (a.kind as string) === 'artifacts_uploaded')).toBe(false);
  });

  it('会话上写它最新的验证和 Code Review 的序号', async () => {
    const c = await setup();
    appliedReport(c.server, c.sessionId, {
      verification: 'none',
      conclusion: '审完',
      reviewReport: file(c.cwd, 'review.md'),
    });
    appliedReport(c.server, c.sessionId, {
      verification: 'done',
      verdict: 'pass',
      conclusion: '通过',
      report: file(c.cwd, 'accept.md'),
      reviewReport: file(c.cwd, 'review.md', '# 第二次'),
    });
    const session = (await c.server.api.get(`/api/sessions/${c.sessionId}`)).body.session;
    expect(session.review).toMatchObject({ number: 2 });
    expect(session.verification).toMatchObject({ number: 1, verdict: 'pass' });
    expect(session.review).not.toHaveProperty('round');
  });

  it('文件按自己的 id 读：字节、状态；别的 Issue 下的文件不存在', async () => {
    const c = await setup('start');
    appliedReport(c.server, c.sessionId, {
      development: 'done',
      verification: 'done',
      verdict: 'pass',
      conclusion: '完成',
      report: file(c.cwd, 'accept.md', '# 报告正文'),
    });
    const [verification] = (await c.list()) as VerificationSubmission[];
    const url = `${c.server.url}/api/issues/${c.issue.id}/files/${verification!.report!.id}`;
    const response = await fetch(url, { headers: c.server.api.headers() });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('# 报告正文');
    expect(response.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(
      (await c.server.api.get(`/api/issues/${c.issue.id}/files/${verification!.report!.id}/state`)).body,
    ).toMatchObject({ state: 'stored' });
    const other = await c.server.api.post(`/api/projects/${c.project.id}/issues`, {
      title: '另一个',
      description: 'x',
      workspace: 'main',
      initialKind: 'default',
      planMode: false,
    });
    expect((await c.server.api.get(`/api/issues/${other.body.issue.id}/files/${verification!.report!.id}`)).status).toBe(
      404,
    );
    expect((await c.server.api.get(`/api/issues/${c.issue.id}/files/fil_missing/state`)).status).toBe(404);
    expect((await c.server.api.get('/api/issues/absent/submissions')).status).toBe(404);
    expect(c.db.select().from(files).all()).toHaveLength(1);
    expect(c.db.select().from(issueItems).all()).toHaveLength(0);
  });
});
