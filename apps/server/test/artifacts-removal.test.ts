import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import {
  files,
  issueRunActivities,
  issueRuns,
  sessionItems,
  sessions,
  submissionFiles,
  submissions,
} from '../src/db/schema.ts';
import { appliedReport } from './support/applied-report.ts';
import { createIssue, getIssue, startSession, startTestServer } from './support/harness.ts';
import { turnEnds } from './support/queue.ts';
import { getIssueItems } from './support/plans.ts';
import { openStream } from './support/stream.ts';

// Deleting a batch of artifacts the agent submitted (kb/plans/2026-11-24-delete-plan-version-and-artifact-batch.md):
// the batch goes with the artifact versions it brought; an artifact that had no other version goes as a whole,
// the others fall back to their latest remaining version. Numbers are not used again. Only Vibench's data
// changes: nothing goes to the dispatcher, the files on the device stay.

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

async function setup() {
  const server = await startTestServer();
  const context = await startSession(server);
  // A report comes after a turn: the first one over.
  await turnEnds(context.dispatcher, context.sessionId);
  const db = server.runtime.db;
  const cwd = db.select().from(sessions).where(eq(sessions.id, context.sessionId)).get()!.cwd;
  const list = async (): Promise<any[]> =>
    (await server.api.get(`/api/issues/${context.issue.id}/submissions`)).body.submissions;
  const artifacts = (title: string, ...given: [string, string][]) =>
    appliedReport(server, context.sessionId, {
      development: 'none',
      verification: 'none',
      conclusion: title,
      title,
      artifacts: given.map(([name, text]) => file(cwd, name, text)),
    });
  const remove = (submissionId: string, issueId = context.issue.id) =>
    server.api.delete(`/api/issues/${issueId}/submissions/${submissionId}`);
  return { ...context, server, db, cwd, list, artifacts, remove };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/** Batch A: a.html V1 and b.md V1. Batch B: a.html V2 and c.png V1. */
async function twoBatches() {
  const c = await setup();
  c.artifacts('方案 A', ['a.html', '<p>1</p>'], ['b.md', '# b']);
  c.artifacts('方案 B', ['a.html', '<p>2</p>'], ['c.png', 'png']);
  const [a, b] = await c.list();
  const items = await getIssueItems(c.server, c.issue.id);
  const named = (name: string) => items.find((i) => i.name === name);
  return { ...c, a, b, named };
}

function versionsOf(items: any[]): Record<string, number[]> {
  return Object.fromEntries(items.map((i) => [i.name, i.versions.map((v: any) => v.version)]));
}

/** Nothing in the database points at what was deleted; artifacts_deleted keeps the id as a snapshot. */
function expectNoReferences(
  c: Setup,
  submissionId: string,
  versionIds: string[],
  fileIds: string[],
  activityIds: string[],
): void {
  const db = c.db;
  expect(db.$client.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  expect(db.select().from(submissions).where(eq(submissions.id, submissionId)).all()).toEqual([]);
  expect(db.select().from(submissionFiles).where(eq(submissionFiles.submissionId, submissionId)).all()).toEqual([]);
  expect(
    db
      .select()
      .from(files)
      .all()
      .filter((f) => fileIds.includes(f.id)),
  ).toEqual([]);
  expect(
    db
      .select()
      .from(sessionItems)
      .all()
      .filter((i) => versionIds.includes(i.issueItemVersionId ?? '')),
  ).toEqual([]);
  const activities = db.select().from(issueRunActivities).all();
  expect(activities.filter((a) => activityIds.includes(a.id))).toEqual([]);
  expect(
    activities.filter((a) => a.kind === 'artifacts_submitted' && (a.data as any).submissionId === submissionId),
  ).toEqual([]);
  expect(
    db
      .select()
      .from(issueRuns)
      .all()
      .filter((i) => activityIds.includes(i.attentionActivityId ?? '')),
  ).toEqual([]);
}

describe('删除一批产物', () => {
  it('删掉批次 B：只在 B 里有版本的 c.png 整个没了，a.html 退回 V1，b.md 不动；B 的「交了产物」换成「删除了一批产物」；推送按顺序；不发命令', async () => {
    const c = await twoBatches();
    const aV2 = c.named('a.html').versions[1];
    const cV1 = c.named('c.png').versions[0];
    const fileIds = c.b.files.map((f: any) => f.id);
    const activityIds = c.db
      .select()
      .from(issueRunActivities)
      .all()
      .filter((a) => a.kind === 'artifacts_submitted' && (a.data as any).submissionId === c.b.id)
      .map((a) => a.id);
    expect(activityIds).toHaveLength(1);
    // The issue's attention points at the activity that goes.
    c.db.update(issueRuns).set({ attentionActivityId: activityIds[0] }).where(eq(issueRuns.issueId, c.issue.id)).run();
    const sessionBefore = (await getIssue(c.server, c.issue.id)).run.sessions.find((s: any) => s.id === c.sessionId);
    expect(sessionBefore.report.submissions.map((s: any) => s.id)).toEqual([c.b.id]);
    const stream = await openStream(c.server);
    const commands = c.dispatcher.commands.length;

    const removed = await c.remove(c.b.id);

    expect(removed.status).toBe(200);
    expect(removed.body.deleted).toEqual({ itemIds: [c.named('c.png').id], versionIds: [aV2.id] });
    expect(c.dispatcher.commands.length).toBe(commands);
    expect((await c.list()).map((s) => s.id)).toEqual([c.a.id]);
    const items = await getIssueItems(c.server, c.issue.id);
    expect(versionsOf(items)).toEqual({ 'a.html': [1], 'b.md': [1] });
    const activities = c.db.select().from(issueRunActivities).where(eq(issueRunActivities.issueId, c.issue.id)).all();
    expect(activities.filter((a) => a.kind === 'artifacts_submitted').map((a) => (a.data as any).submissionId)).toEqual(
      [c.a.id],
    );
    expect(activities.find((a) => a.kind === 'artifacts_deleted')?.data).toEqual({
      submissionId: c.b.id,
      title: '方案 B',
      count: 2,
    });
    expect(c.db.select().from(issueRuns).where(eq(issueRuns.issueId, c.issue.id)).get()!.attentionActivityId).toBeNull();
    expect(
      (await getIssue(c.server, c.issue.id)).run.sessions.find((s: any) => s.id === c.sessionId).report.submissions,
    ).toEqual([]);
    // Batch A's files are still there; B's are gone.
    expect(
      c.db
        .select()
        .from(files)
        .all()
        .map((f) => f.id)
        .sort(),
    ).toEqual(c.a.files.map((f: any) => f.id).sort());
    expectNoReferences(c, c.b.id, [aV2.id, cV1.id], fileIds, activityIds);

    await stream.waitForEvent('issue.updated', (e) => e.issue.id === c.issue.id);
    const pushed = stream.events.filter((e) => e.type !== 'ready' && e.type !== 'ping');
    await stream.close();
    expect(pushed[0]).toEqual({ type: 'issue.item.versions.deleted', issueId: c.issue.id, versionIds: [aV2.id] });
    expect(pushed[1]).toEqual({ type: 'issue.item.deleted', issueId: c.issue.id, itemId: c.named('c.png').id });
    expect(pushed[2]).toMatchObject({
      type: 'issue.item.updated',
      item: { id: c.named('a.html').id, versions: [{ version: 1 }] },
    });
    const at = (match: (e: any) => boolean) => pushed.findIndex(match);
    const session = at((e) => e.type === 'session.updated' && e.session.id === c.sessionId);
    const activity = at((e) => e.type === 'issue.activity.updated' && e.activity.kind === 'artifacts_deleted');
    const issue = at((e) => e.type === 'issue.updated');
    expect(session).toBeGreaterThan(2);
    expect(pushed[session].session.report.submissions).toEqual([]);
    expect(activity).toBeGreaterThan(session);
    expect(issue).toBeGreaterThan(activity);
    expect(pushed.filter((e) => e.type === 'issue.updated')).toHaveLength(1);
  });

  it('删掉一批里某个产物的最新一版之后，同名的再交上来接着最大的号编；整个没了的从 V1 开始', async () => {
    const c = await twoBatches();
    expect((await c.remove(c.b.id)).status).toBe(200);
    c.artifacts('方案 C', ['a.html', '<p>3</p>'], ['c.png', 'png 2']);
    expect(versionsOf(await getIssueItems(c.server, c.issue.id))).toEqual({
      'a.html': [1, 3],
      'b.md': [1],
      'c.png': [1],
    });
  });

  it('删掉最早的批次 A：b.md 整个没了，a.html 只剩 V2，号不变', async () => {
    const c = await twoBatches();
    const removed = await c.remove(c.a.id);
    expect(removed.status).toBe(200);
    expect(removed.body.deleted).toEqual({
      itemIds: [c.named('b.md').id],
      versionIds: [c.named('a.html').versions[0].id],
    });
    expect(versionsOf(await getIssueItems(c.server, c.issue.id))).toEqual({ 'a.html': [2], 'c.png': [1] });
  });

  it('只能删产物批次：验证、Code Review 返回 422；不存在、别的 Issue 的返回 404；什么都不改', async () => {
    const c = await setup();
    c.db.update(sessions).set({ source: 'review' }).where(eq(sessions.id, c.sessionId)).run();
    appliedReport(c.server, c.sessionId, {
      verification: 'done',
      verdict: 'pass',
      conclusion: '通过',
      report: file(c.cwd, 'verification-report.md', '# 验证'),
      reviewReport: file(c.cwd, 'review-report.md', '# Review'),
    });
    const before = await c.list();
    expect(before.map((s) => s.kind).sort()).toEqual(['review', 'verification']);
    for (const submission of before) {
      const refused = await c.remove(submission.id);
      expect(refused.status).toBe(422);
      expect(refused.body.error).toMatchObject({ code: 'invalid_request', message: '只能删除产物批次' });
    }
    expect((await c.remove('sub_missing')).status).toBe(404);
    const other = await createIssue(c.server, c.project.id);
    expect((await c.remove(before[0].id, other.id)).status).toBe(404);
    expect(await c.list()).toEqual(before);
  });

  it('Issue 已结束：409 issue_ended，先重新打开', async () => {
    const c = await twoBatches();
    expect((await c.server.api.post(`/api/issues/${c.issue.id}/cancel`, {})).status).toBe(200);
    const refused = await c.remove(c.b.id);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('issue_ended');
    expect((await c.list()).map((s) => s.id)).toEqual([c.a.id, c.b.id]);
  });
});
