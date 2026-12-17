import { createHash } from 'node:crypto';
import { Hono } from 'hono';
import { afterEach, describe, expect, it } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import { loadConfig } from '../src/config.ts';
import { cliCredential } from '../src/domain/agent-access.ts';
import { reportRefusal, stageReport } from '../src/domain/issue-sessions/reports.ts';
import { sessions, sessionReports, sessionReportFiles, issueItemVersions } from '../src/db/schema.ts';
import { AppError } from '../src/errors.ts';
import { agentRoutes, type AgentCommands } from '../src/http/agent.ts';
import { reportFixture, T } from './support/report-fixture.ts';

const closed: (() => void)[] = [];
afterEach(() => { for (const close of closed.splice(0)) close(); });
const RETIRED = '这条命令已停用，直接结束回合，Vibench 会整理这一回合的结果';
function fixture() {
  const { db, reporter } = reportFixture();
  closed.push(() => db.$client.close());
  const config = loadConfig({ VIBENCH_DISPATCHER_SECRET: 'test' });
  const commands: AgentCommands = {
    issueAttachments: async () => [],
    deliverFile: async () => { throw new Error("unexpected file delivery"); },
    comment: () => { throw new Error('unexpected comment'); },
    checkReport(id) { const refusal = reportRefusal(db, db.select().from(sessions).where(eq(sessions.id, id)).get()!); if (refusal) throw refusal; },
    report(id, input) {
      const report = db.transaction(tx => stageReport(tx, db.select().from(sessions).where(eq(sessions.id, id)).get()!, input, T));
      return { report: { id: report.id, staged: true }, message: '已收下。Reporter 正常结束回合后生效；要改就再交一次，以最后一次为准。' };
    },
  };
  const app = new Hono();
  app.onError((error, c) => {
    if (!(error instanceof AppError)) throw error;
    return c.json({ error: { code: error.code, message: error.message } }, error.status as 400);
  });
  app.route('/agent/v1', agentRoutes(config, db, commands));
  const post = (path: string, body: string | FormData = '{bad', id = reporter.id) => app.request(`/agent/v1${path}`, {
    method: 'POST', headers: { 'X-Vibench-Session': id, Authorization: `Bearer ${cliCredential('test', id)}` }, body,
  });
  return { db, post };
}
function body(input: object, files: [string, string][] = []) {
  const form = new FormData(); form.set('manifest', JSON.stringify(input));
  for (const [path, content] of files) form.append('content', new File([content], path));
  return form;
}
function entry(path: string, content: string) {
  return { path, name: path.split('/').at(-1)!, size: Buffer.byteLength(content), sha256: createHash('sha256').update(content).digest('hex'), modifiedAt: null };
}
const simple = { development: 'unfinished', verification: 'none', conclusion: '还没完成' };
describe('Reporter command boundary', () => {
  it.each(['/handoff', '/submissions', '/reviews', '/artifacts'])('%s retires before parsing a body', async path => {
    const { post } = fixture(); const response = await post(path, '{bad', 's');
    expect(response.status).toBe(410);
    expect(await response.json()).toEqual({ error: { code: 'command_retired', message: RETIRED } });
  });
  it('refuses a working session before reading malformed input', async () => {
    const { post } = fixture(); const response = await post('/reports', '{bad', 's');
    expect(response.status).toBe(403); expect(await response.json()).toMatchObject({ error: { code: 'not_reporter' } });
  });
  it('refuses a replaced Reporter before reading input', async () => {
    const { db, post } = fixture(); db.update(sessions).set({ reporterSessionId: null }).where(eq(sessions.id, 's')).run();
    const response = await post('/reports'); expect(response.status).toBe(409); expect(await response.json()).toMatchObject({ error: { code: 'report_closed' } });
  });
  it('stages without applying and supersedes only after a successful replacement', async () => {
    const { db, post } = fixture(); const response = await post('/reports', body(simple));
    expect(response.status).toBe(200); expect(await response.json()).toMatchObject({ report: { staged: true }, message: expect.stringContaining('最后一次') });
    expect(db.select().from(issueItemVersions).all()).toHaveLength(0);
    expect((await post('/reports', body({ ...simple, development: undefined }))).status).toBe(422);
    expect(db.select().from(sessionReports).all().map(r => r.status)).toEqual(['staged']);
    expect((await post('/reports', body({ ...simple, conclusion: '修改后的结论' }))).status).toBe(200);
    expect(db.select().from(sessionReports).all().map(r => r.status)).toEqual(['superseded', 'staged']);
  });
  it('matches bytes by path, accepts evidence and artifacts with the same display name', async () => {
    const { post } = fixture(); const evidence = entry('/repo/check/a.png', 'image'); const artifact = entry('/repo/mock/a.png', 'mock');
    const response = await post('/reports', body({ ...simple, verification: 'done', verdict: 'needs_user', confirmItems: ['请用真机检查'], title: '设计稿', evidence: [evidence], artifacts: [artifact] }, [[evidence.path, 'image'], [artifact.path, 'mock']]));
    expect(response.status).toBe(200);
  });
  it.each([{ ...simple, subjectSessionId: 'other' }, { ...simple, unknown: true }])('rejects unknown manifest keys', async manifest => {
    const { post } = fixture(); expect((await post('/reports', body(manifest))).status).toBe(422);
  });
  it('rejects malformed JSON', async () => {
    const { post } = fixture(); const form = new FormData(); form.set('manifest', '{');
    expect((await post('/reports', form)).status).toBe(422);
  });
  it.each(['missing', 'hash', 'extra', 'duplicate'])('rejects mismatched content: %s', async kind => {
    const { post } = fixture(); const file = entry('/repo/design.md', 'abc');
    const parts: [string, string][] = kind === 'missing' ? [] : [[file.path, kind === 'hash' ? 'xyz' : 'abc']];
    if (kind === 'extra') parts.push(['/repo/extra.md', 'extra']);
    if (kind === 'duplicate') parts.push([file.path, 'abc']);
    expect((await post('/reports', body({ ...simple, title: '设计', artifacts: [file] }, parts))).status).toBe(422);
  });
});

describe('Reporter multipart snapshot limits migrated from self-verification', () => {
  const MiB = 1024 * 1024;
  it('includes exactly 1 MiB in the snapshot and accepts 50 MiB metadata only', async () => {
    const { post } = fixture();
    const small = 'a'.repeat(MiB);
    const atLimit = entry('/repo/small.md', small);
    const large = { ...entry('/repo/large.md', ''), size: 50 * MiB };
    expect((await post('/reports', body({ ...simple, title: 'Files', artifacts: [atLimit, large] }, [[atLimit.path, small]]))).status).toBe(200);
  });
  it.each(['missing-small', 'large-part', 'over-limit', 'wrong-length'])('rejects %s without creating a staged report', async kind => {
    const { db, post } = fixture();
    const file = entry('/repo/result.md', 'abc');
    if (kind === 'large-part') file.size = MiB + 1;
    if (kind === 'over-limit') file.size = 50 * MiB + 1;
    if (kind === 'wrong-length') file.size = 2;
    const response = await post('/reports', body({ ...simple, title: 'Files', artifacts: [file] }, kind === 'missing-small' || kind === 'over-limit' ? [] : [[file.path, 'abc']]));
    expect(response.status).toBe(kind === 'over-limit' ? 413 : 422);
    expect(db.select().from(sessionReports).all()).toEqual([]);
  });
});

it('multipart 同时交验证报告、plan、证据、产物，按角色保持完整字节', async () => {
  const { db, post } = fixture(); db.update(sessions).set({ purpose: 'planning' }).where(eq(sessions.id, 's')).run();
  const report = entry('/repo/report.md', 'accept'); const plan = entry('/repo/plan.md', '  # Plan\n');
  const evidence = entry('/repo/evidence.png', 'image'); const artifact = entry('/repo/mock.html', 'mock');
  // A turn that submits a plan changed no code (kb/plans/2026-11-11-plan-as-issue-data.md).
  const response = await post('/reports', body({ ...simple, development: 'none', verification: 'done', verdict: 'pass', report, plan, evidence: [evidence], artifacts: [artifact], title: '产物' },
    [[report.path, 'accept'], [plan.path, '  # Plan\n'], [evidence.path, 'image'], [artifact.path, 'mock']]));
  expect(response.status).toBe(200);
  expect(db.select().from(sessionReportFiles).all().map(f => [f.role, Buffer.from(f.bytes!).toString()]))
    .toEqual([['report', 'accept'], ['plan', '  # Plan\n'], ['evidence', 'image'], ['artifact', 'mock']]);
});
