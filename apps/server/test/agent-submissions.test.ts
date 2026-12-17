import { nextPosition } from '../src/domain/issues/timeline.ts';
import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, it } from '@vibench/test-kit';
import { files, issueRunActivities, issueItems, issueItemVersions, sessionReports, sessions, submissionFiles, submissions } from '../src/db/schema.ts';
import { cliCredential } from '../src/domain/agent-access.ts';
import { SECRET, createIssue, startSession, startTestServer } from './support/harness.ts';
import { FAKE_ATTACHMENT_ROOT } from './support/fake-dispatcher.ts';

async function setup() {
  const server = await startTestServer();
  const context = await startSession(server);
  const db = server.runtime.db;
  const { issue, sessionId, dispatcher } = context;
  issue.run.deviceId = db.select().from(sessions).where(eq(sessions.id, sessionId)).get()!.deviceId;
  const at = server.clock.now().toISOString();
  const get = async (path: string) => {
    const response = await fetch(`${server.url}/agent/v1${path}`, { headers: {
      'X-Vibench-Session': sessionId, Authorization: `Bearer ${cliCredential(SECRET, sessionId)}`,
    } });
    return { status: response.status, body: await response.json() as any };
  };
  /** A file of the issue, fil_<id>; its bytes are kept unless stored is false. */
  function file(id: string, name: string, stored = true, deviceId = issue.run.deviceId, target = issue.id) {
    const bytes = Buffer.from(`  ${name} of ${id}\n\n`);
    db.insert(files).values({ id: `fil_${id}`, issueId: target, name, path: `/original/${name}`, mime: 'text/plain', size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: stored ? bytes : null, deviceId, createdAt: at }).run();
    return bytes;
  }
  /** A version of an artifact item; its file is fil_<id>. */
  function artifact(id: string, name: string, version: number) {
    const itemId = `${issue.id}_${name}`;
    if (!db.select().from(issueItems).where(eq(issueItems.id, itemId)).get())
      db.insert(issueItems).values({ id: itemId, issueId: issue.id, type: 'artifact', name, createdAt: at, updatedAt: at }).run();
    file(id, name);
    db.insert(issueItemVersions).values({ id, issueItemId: itemId, version, content: '', filePath: null, fileId: `fil_${id}`, sessionId, annotations: [], createdAt: at, updatedAt: at }).run();
  }
  function link(submissionId: string, fileId: string, role: 'report' | 'evidence' | 'artifact', position: number) {
    db.insert(submissionFiles).values({ submissionId, fileId, role, position }).run();
  }
  /** The issue's verification or Code Review number N, with a report; the second one is voided. */
  function submission(number: number, target = issue.id, kind: 'verification' | 'review' = 'verification') {
    const id = `${target}_${kind}_${number}`;
    const report = `${id}_report`;
    file(report, `${kind}-${number}.md`, true, issue.run.deviceId, target);
    db.insert(submissions).values({ id, issueId: target, sessionId, number, kind, verdict: kind === 'review' ? null : 'needs_user', confirmItems: kind === 'review' ? null : ['check phone'], conclusion: ` number ${number} `, createdAt: at, invalidatedAt: number === 2 ? at : null }).run();
    link(id, `fil_${report}`, 'report', 0);
    return { id, report };
  }
  return { ...context, server, db, at, get, file, artifact, link, submission };
}

it('a submission is the latest or a voided earlier one, keeps its report text, and delivers each file once under its id', async () => {
  const c = await setup();
  c.db.update(sessions).set({ source: 'merge' }).where(eq(sessions.id, c.sessionId)).run();
  c.submission(1); c.submission(2); const third = c.submission(3);
  const bytes = c.file('evidence', 'screen.txt');
  c.link(third.id, 'fil_evidence', 'evidence', 0);
  const response = await c.get('/submissions/verification');
  expect(response.status).toBe(200);
  const submission = response.body.submission;
  expect(submission).toMatchObject({ kind: 'verification', number: 3, latest: true, verdict: 'needs_user', conclusion: ' number 3 ', sessionSource: 'merge', sessionIndex: 1, confirmItems: ['check phone'] });
  expect(submission.submissions.map((s: any) => [s.number, s.invalidatedAt])).toEqual([[1, null], [2, c.at], [3, null]]);
  expect(submission.report).toMatchObject({ name: 'verification-3.md', mime: 'text/plain', content: `  verification-3.md of ${third.report}\n\n` });
  expect(submission.files).toHaveLength(1);
  expect(submission.files[0].path).toBe(`${FAKE_ATTACHMENT_ROOT}/${c.issue.id}/fil_evidence/screen.txt`);
  expect(c.dispatcher.attachments.get(submission.files[0].path)?.bytes).toEqual(bytes);
  const writes = c.dispatcher.commandsNamed('attachment.write').length;
  await c.get('/submissions/verification');
  expect(c.dispatcher.commandsNamed('attachment.write')).toHaveLength(writes);
  expect((await c.get('/submissions/verification?number=2')).body.submission).toMatchObject({ number: 2, latest: false, invalidatedAt: c.at });
  expect(await c.get('/submissions/verification?number=9')).toMatchObject({ status: 404, body: { error: { code: 'not_found', message: 'verification 没有第 9 次，一共 3 次' } } });
  // The old route of the command line is gone: a newer command line falls back only on an older server.
  expect((await c.get('/records/verification')).status).toBe(404);
});

it('large files require the original device and matching size/hash; failures do not hide other files', async () => {
  const c = await setup(); const submission = c.submission(1);
  const bytes = c.file('local', 'local.bin', false);
  c.file('remote', 'remote.bin', false, 'dsp_elsewhere');
  c.file('changed', 'changed.bin', false);
  c.file('small', 'small.txt');
  for (const [position, id] of ['local', 'remote', 'changed', 'small'].entries()) c.link(submission.id, `fil_${id}`, 'evidence', position);
  c.dispatcher.on('fs.stat', command => ({ kind: 'result', name: command.name, ok: true, payload: { path: command.payload.path, exists: true, type: 'file', size: bytes.length, sha256: command.payload.path === '/original/local.bin' ? createHash('sha256').update(bytes).digest('hex') : '0'.repeat(64), modifiedAt: c.at } }));
  const response = await c.get('/submissions/verification');
  expect(response.status).toBe(200);
  const files = response.body.submission.files;
  expect(files[0]).toMatchObject({ path: '/original/local.bin', unavailable: null });
  expect(files[1]).toMatchObject({ path: null, unavailable: expect.stringContaining('只有') });
  expect(files[2]).toMatchObject({ path: null, unavailable: '文件已经改了或不在了' });
  expect(files[3].path).toContain('/fil_small/small.txt');
  expect(c.dispatcher.commandsNamed('fs.stat').every(cmd => cmd.payload.hash === true)).toBe(true);
});

it('write errors and offline devices become per-file unavailable', async () => {
  const c = await setup(); c.submission(1);
  c.dispatcher.on('attachment.write', command => ({ kind: 'result', name: command.name, ok: false, error: { code: 'fs_error', message: 'write failed', detail: 'disk full' } }));
  expect(await c.get('/submissions/verification')).toMatchObject({ status: 200, body: { submission: { report: { path: null, unavailable: 'disk full' } } } });
  await c.dispatcher.close();
  expect(await c.get('/submissions/verification')).toMatchObject({ status: 200, body: { submission: { report: { path: null, unavailable: expect.any(String) } } } });
});

it('artifacts select versions, keep distinct paths and the titles of their submissions; empty lists succeed', async () => {
  const c = await setup();
  expect((await c.get('/artifacts')).body).toEqual({ artifacts: [] });
  expect((await c.get('/artifact')).status).toBe(404);
  expect((await c.get('/submissions/verification')).body).toEqual({ submission: null });
  c.artifact('v1', 'a b.txt', 1);
  c.artifact('v2', 'a b.txt', 2);
  c.db.insert(submissions).values({ id: 'upload', issueId: c.issue.id, sessionId: c.sessionId, kind: 'artifacts', number: 1, title: 'deliverable', createdAt: c.at }).run();
  c.link('upload', 'fil_v2', 'artifact', 0);
  const latest = (await c.get('/artifacts')).body.artifacts[0];
  expect(latest).toMatchObject({ name: 'a b.txt', version: 2, versions: [{ version: 1, submissionTitle: null }, { version: 2, submissionTitle: 'deliverable', sessionIndex: 1 }] });
  const old = (await c.get('/artifacts/a%20b.txt?version=1')).body.artifact;
  expect(old.file.path).toContain('/fil_v1/'); expect(latest.file.path).toContain('/fil_v2/');
  expect((await c.get('/artifacts/a%20b.txt?version=9')).status).toBe(404);
  // Version 2 was deleted: the numbers there are named, not counted.
  c.artifact('g1', 'gap.txt', 1);
  c.artifact('g3', 'gap.txt', 3);
  const gap = await c.get('/artifacts/gap.txt?version=2');
  expect(gap.status).toBe(404);
  expect(gap.body.error.message).toBe('产物 gap.txt 没有第 2 版，现有的版本：1、3');
  expect((await c.get('/artifacts/gap.txt')).body.artifact).toMatchObject({ version: 3, versions: [{ version: 1 }, { version: 3 }] });
  expect((await c.get('/artifacts/missing')).body).toEqual({ artifact: null });
});

it('activity defaults to 50, caps at 200 and preserves snapshots oldest first', async () => {
  const c = await setup();
  for (let i = 0; i < 210; i++) c.db.insert(issueRunActivities).values({ position: nextPosition(c.db), id: `act_${String(i).padStart(3, '0')}`, issueId: c.issue.id, sessionId: c.sessionId, kind: 'accepted', data: { stage: 'to_merge' }, createdAt: `2027-01-01T00:00:${String(Math.floor(i / 10)).padStart(2, '0')}.${i % 10}00Z`, updatedAt: c.at }).run();
  const all = (await c.get('/activity?last=999')).body.activity;
  expect(all).toHaveLength(200);
  expect(all[0]).toMatchObject({ sessionIndex: 1, data: { stage: 'to_merge' } });
  expect(all.map((a: any) => a.at)).toEqual(all.map((a: any) => a.at).sort());
  expect((await c.get('/activity')).body.activity).toHaveLength(50);
  expect((await c.get('/activity?last=0')).status).toBe(400);
});

it('numbered reads stay in the project, review has no verdict, and all new routes validate inputs', async () => {
  const c = await setup();
  const other = await createIssue(c.server, c.project.id, { title: 'other' });
  c.submission(1, other.id, 'review');
  const read = await c.get(`/issues/${other.number}/submissions/review`);
  expect(read).toMatchObject({ status: 200, body: { submission: { kind: 'review', number: 1, verdict: null, confirmItems: [], submissions: [{ number: 1, verdict: null }] } } });
  expect((await c.get('/submissions/review')).body.submission).toBeNull();
  for (const suffix of ['/submissions/review', '/artifacts', '/artifacts/x', '/activity']) expect((await c.get(`/issues/999${suffix}`)).status).toBe(404);
  for (const path of ['/submissions/wrong', '/submissions/artifacts', '/submissions/review?number=0', '/submissions/review?version=x&number=1.5', '/artifacts/x?version=no', '/activity?last=1.5']) expect((await c.get(path)).status).toBe(400);
});

it('session notes and rendered Reporter usage direct readers to the CLI for additional commands', async () => {
  const c = await setup();
  const preview = await c.server.api.post('/api/prompts/reporter/preview', { content: '{{reportUsage}}', issueId: c.issue.id });
  const note = c.db.select().from(sessions).where(eq(sessions.id, c.sessionId)).get()!.sessionNote!;
  for (const text of [note, preview.body.text]) {
    expect(text).toContain('/vibench skill');
    expect(text).toContain('/vibench --help');
    expect(text).not.toContain('/vibench artifacts');
  }
  expect(note).not.toMatch(/record (verification|review)/);
});


it('session returns the latest applied report facts without staged reports replacing it', async () => {
  const c = await setup();
  for (const [id, status, at] of [['r1', 'applied', '2026-11-08'], ['r2', 'applied', '2026-11-09'], ['r3', 'staged', '2026-11-10']] as const) {
    c.db.insert(sessionReports).values({ id, issueId: c.issue.id, sessionId: c.sessionId, reporterSessionId: c.sessionId, turn: 1,
      development: 'done', verification: 'done', verdict: 'pass', conclusion: ` ${id} `, status, createdAt: at, appliedAt: status === 'applied' ? at : null }).run();
  }
  expect((await c.get('/sessions/1')).body.session.report).toEqual({ conclusion: ' r2 ', at: '2026-11-09', development: 'done', verification: 'done', verdict: 'pass' });
});
