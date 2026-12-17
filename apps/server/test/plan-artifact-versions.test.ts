import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { issueItemVersions } from '../src/db/schema.ts';
import type { ReportInput } from '../src/domain/issue-sessions/reports.ts';
import type { SubmittedFile } from '../src/domain/issue-sessions/submissions.ts';
import { appliedReport, turnEnded } from './support/applied-report.ts';
import { startedBy, startedThere } from './support/engine.ts';
import type { FakeDispatcher } from './support/fake-dispatcher.ts';
import { type TestServer, startSession, startTestServer, waitFor } from './support/harness.ts';
import { emitPlan, getIssueItems, versionPath } from './support/plans.ts';

// A plan's version keeps which version of each of the issue's artifacts was the latest when it came
// (kb/plans/2026-11-14-plan-artifact-links/artifact-links.md): the review opens the one the plan meant.

const CWD = '/Users/me/Code/demo';
const PLAN_PATH = `${CWD}/kb/plans/p.md`;

function file(name: string, text: string, path = `${CWD}/kb/plans/p-mockups/${name}`): SubmittedFile {
  const bytes = Buffer.from(text);
  return { path, name, bytes, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), modifiedAt: null };
}
const artifacts = (...files: SubmittedFile[]): ReportInput => ({
  development: 'none',
  verification: 'none',
  conclusion: '设计稿',
  title: '设计稿',
  artifacts: files,
});
const withPlan = (...files: SubmittedFile[]): ReportInput => ({
  development: 'none',
  verification: 'none',
  conclusion: 'plan 写好了',
  plan: file('p.md', '# 按方案 A 实现\n设计稿：[`a.html`](p-mockups/a.html)', PLAN_PATH),
  ...(files.length ? { title: '设计稿', artifacts: files } : {}),
});

async function items(server: TestServer, issueId: string) {
  const all = await getIssueItems(server, issueId);
  const artifact = (name: string) => all.find((i) => i.type === 'artifact' && i.name === name);
  /** The id of an artifact's version by its number. */
  const versionId = (name: string, version: number): string =>
    artifact(name).versions.find((v: any) => v.version === version).id;
  const plan = (version: number) => all.find((i) => i.type === 'plan')?.versions.find((v: any) => v.version === version);
  return { all, artifact, versionId, plan };
}

function stopsSessions(dispatcher: FakeDispatcher): void {
  dispatcher.on('session.stop', (c) => {
    dispatcher.emit('event.session.ended.stopped', { sessionId: c.payload.sessionId });
    return { kind: 'result', name: c.name, ok: true, payload: {} };
  });
}

describe('plan 版本记下当时每个产物的最新版', () => {
  it('同一次回报交了产物和 plan：指向这次回报的产物版本，没在这次回报里的产物指向它的最新版', async () => {
    const server = await startTestServer();
    const { sessionId, issue } = await startSession(server, { initialKind: 'design' });
    await turnEnded(server, sessionId);
    appliedReport(server, sessionId, artifacts(file('a.html', 'A1'), file('c.md', 'C1')));
    appliedReport(server, sessionId, withPlan(file('a.html', 'A2'), file('b.html', 'B1')));
    const { artifact, versionId, plan } = await items(server, issue.id);
    expect(plan(1).artifactVersions).toEqual({
      [artifact('a.html').id]: versionId('a.html', 2),
      [artifact('b.html').id]: versionId('b.html', 1),
      [artifact('c.md').id]: versionId('c.md', 1),
    });
  });

  it('回报里的产物和上一版 sha256 相同、不出新版本：指向原来的最新版', async () => {
    const server = await startTestServer();
    const { sessionId, issue } = await startSession(server, { initialKind: 'design' });
    await turnEnded(server, sessionId);
    appliedReport(server, sessionId, artifacts(file('a.html', 'A1')));
    appliedReport(server, sessionId, withPlan(file('a.html', 'A1')));
    const { artifact, versionId, plan } = await items(server, issue.id);
    expect(artifact('a.html').versions).toHaveLength(1);
    expect(plan(1).artifactVersions).toEqual({ [artifact('a.html').id]: versionId('a.html', 1) });
  });

  it('之后同名产物出了新版本：已有 plan 版本的快照不变，再交的 plan 指向新版', async () => {
    const server = await startTestServer();
    const { sessionId, issue } = await startSession(server, { initialKind: 'design' });
    await turnEnded(server, sessionId);
    appliedReport(server, sessionId, withPlan(file('a.html', 'A1')));
    appliedReport(server, sessionId, artifacts(file('a.html', 'A2')));
    appliedReport(server, sessionId, withPlan());
    const { artifact, versionId, plan } = await items(server, issue.id);
    expect(artifact('a.html').versions).toHaveLength(2);
    expect(plan(1).artifactVersions).toEqual({ [artifact('a.html').id]: versionId('a.html', 1) });
    expect(plan(2).artifactVersions).toEqual({ [artifact('a.html').id]: versionId('a.html', 2) });
  });

  it('Agent 退出 plan mode 交的 plan 也有快照；Issue 没有产物时是 {}', async () => {
    const empty = await startTestServer();
    const bare = await startSession(empty, { initialKind: 'planning', planMode: true });
    emitPlan(bare.dispatcher, bare.sessionId);
    await waitFor(async () => (await items(empty, bare.issue.id)).plan(1) !== undefined, 'native plan');
    expect((await items(empty, bare.issue.id)).plan(1).artifactVersions).toEqual({});

    const server = await startTestServer();
    const run = await startSession(server, { initialKind: 'planning', planMode: true });
    await turnEnded(server, run.sessionId);
    appliedReport(server, run.sessionId, artifacts(file('a.html', 'A1')));
    emitPlan(run.dispatcher, run.sessionId);
    await waitFor(async () => (await items(server, run.issue.id)).plan(1) !== undefined, 'native plan');
    const { artifact, versionId, plan } = await items(server, run.issue.id);
    expect(plan(1)).not.toHaveProperty('via');
    expect(plan(1).artifactVersions).toEqual({ [artifact('a.html').id]: versionId('a.html', 1) });
  });

  it('列为空的老版本：接口里没有 artifactVersions；有记录的版本原样输出；产物的版本没有', async () => {
    const server = await startTestServer();
    const { sessionId, issue } = await startSession(server, { initialKind: 'design' });
    await turnEnded(server, sessionId);
    appliedReport(server, sessionId, withPlan(file('a.html', 'A1')));
    appliedReport(server, sessionId, withPlan(file('a.html', 'A2')));
    const before = await items(server, issue.id);
    server.runtime.db
      .update(issueItemVersions)
      .set({ artifactVersions: null })
      .where(eq(issueItemVersions.id, before.plan(1).id))
      .run();
    const { all, artifact, versionId, plan } = await items(server, issue.id);
    expect(plan(1)).not.toHaveProperty('artifactVersions');
    const recorded = { [artifact('a.html').id]: versionId('a.html', 2) };
    expect(plan(2).artifactVersions).toEqual(recorded);
    for (const version of artifact('a.html').versions) expect(version).not.toHaveProperty('artifactVersions');
    const planItem = all.find((i) => i.type === 'plan');
    const read = async (n: number) => (await server.api.get(versionPath(issue.id, planItem.id, n))).body.version;
    expect(await read(1)).not.toHaveProperty('artifactVersions');
    expect((await read(2)).artifactVersions).toEqual(recorded);
  });

  it('删掉交产物的会话：plan 版本的快照不变，指向已删除版本的 id 留着', async () => {
    const server = await startTestServer();
    const { dispatcher, sessionId, issue } = await startSession(server, { initialKind: 'design' });
    stopsSessions(dispatcher);
    await turnEnded(server, sessionId);
    appliedReport(server, sessionId, artifacts(file('a.html', 'A1')));
    const created = await startedBy(server, server.api.post(`/api/issues/${issue.id}/sessions`, { goal: '再出一版设计稿', templateId: 'blank',
      name: 'discuss',
      prompt: '再出一版设计稿',
      agent: 'claude',
      model: 'claude-opus-5-5',
    }), dispatcher);
    expect(created.status).toBe(200);
    const discuss: string = created.body.issue.run.session.id;
    await startedThere(dispatcher, discuss);
    await turnEnded(server, discuss, dispatcher);
    appliedReport(server, discuss, withPlan(file('a.html', 'A2')));
    const before = await items(server, issue.id);
    const snapshot = { [before.artifact('a.html').id]: before.versionId('a.html', 2) };
    expect(before.plan(1).artifactVersions).toEqual(snapshot);

    expect((await server.api.delete(`/api/sessions/${discuss}`)).status).toBe(200);
    const after = await items(server, issue.id);
    expect(after.artifact('a.html').versions.map((v: any) => v.id)).toEqual([before.versionId('a.html', 1)]);
    expect(after.plan(1)).toMatchObject({ sessionId: null, artifactVersions: snapshot });
  });
});
