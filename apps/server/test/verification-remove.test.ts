import { nextPosition } from '../src/domain/issues/timeline.ts';
import { runOf } from '../src/domain/issue-sessions/runs.ts';
import { placementOf } from '../src/domain/kanban/categories.ts';
import { eq } from 'drizzle-orm';
import { insertIssue } from './support/insert-issue.ts';
import { format } from 'node:util';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, afterEach, expect, test, vi } from '@vibench/test-kit';
import { verificationRemove } from '../src/cli/verification-remove.ts';
import { openDatabase } from '../src/db/client.ts';
import { seedCategories } from '../src/domain/kanban/categories.ts';
import { presentQuota, recordQuota } from '../src/domain/agent-quota.ts';
import { getTableName, isTable } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/sqlite-core';
import * as schema from '../src/db/schema.ts';
import { referencePolicies, removalTables, requireReferencePolicy } from '../src/domain/removal-references.ts';
import {
  devices,
  projects,
  sessions,
  issueItems,
  issueItemVersions,
  files,
  submissions,
  submissionFiles,
  sessionItems,
  issueRunActivities,
} from '../src/db/schema.ts';

function snapshotRows(db: DatabaseSync, table: string) {
  const query = table === 'issues'
    ? `SELECT i.*, r.*, r.endedAt AS runEndedAt, i.endedAt AS issueEndedAt,
              p.categoryId, p.previousCategoryId, p.updatedAt AS placementUpdatedAt, v.revision
       FROM issues i JOIN issue_runs r ON r.issueId = i.id
       JOIN kanban_placements p ON p.issueId = i.id JOIN issue_revisions v ON v.issueId = i.id ORDER BY i.rowid`
    : `SELECT * FROM ${table} ORDER BY rowid`;
  return db.prepare(query).all();
}

const dirs: string[] = [];
const clients: DatabaseSync[] = [];
afterEach(() => {
  for (const client of clients.splice(0)) client.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const time = '2026-11-04T00:00:00.000Z';
/**
 * Runs verification:remove in-process, capturing what it prints; spawning node for each of the ~95 runs took about
 * half a second each. The cases marked "the real command line" still spawn it. onLine: each line it prints, as it
 * prints it (a test writes to the database at that moment of the run).
 */
async function cli(args: string[], env: NodeJS.ProcessEnv = process.env, onLine?: (line: string) => void) {
  const out: string[] = [];
  const err: string[] = [];
  const log = vi.spyOn(console, 'log').mockImplementation((...line) => {
    out.push(format(...line) + '\n');
    onLine?.(format(...line));
  });
  const error = vi.spyOn(console, 'error').mockImplementation((...line) => void err.push(format(...line) + '\n'));
  try {
    const status = await verificationRemove(args, env);
    return { status, stdout: out.join(''), stderr: err.join('') };
  } finally {
    log.mockRestore();
    error.mockRestore();
  }
}

/** The rows every case starts from, in a database made once that each case copies: migrating took 25-90 ms a case. */
let template: string | undefined;
const templateDir = mkdtempSync(join(tmpdir(), 'vibench-remove-template-'));
afterAll(() => rmSync(templateDir, { recursive: true, force: true }));
function templateDatabase(): string {
  if (template) return template;
  const path = join(templateDir, 'template.sqlite');
  const db = openDatabase(path, { migrationsFolder: process.env.VIBENCH_TEST_MIGRATIONS });
  populate(db);
  // The tests copy the main file alone. Bun's close() is deferred to garbage collection while statements live, so
  // the -wal is folded in and removed here.
  db.$client.exec('PRAGMA journal_mode = DELETE');
  db.$client.close();
  return (template = path);
}

function populate(db: ReturnType<typeof openDatabase>) {
  const sql = db.$client;
  db.insert(devices).values({ id: 'd', name: 'Mac', version: '1', os: 'darwin', arch: 'arm64', createdAt: time }).run();
  db.insert(projects).values({ id: 'p', deviceId: 'd', name: 'Project', path: '/project', createdAt: time }).run();
  seedCategories(db, 'p', time);
  const category = String(sql.prepare("SELECT id FROM categories WHERE type = 'in_review'").get()!.id);
  insertIssue(db, {
    number: 1,
    taskBranch: 'vibench/1',
    id: 'i',
    projectId: 'p',
    categoryId: category,
    title: 'Issue',
    description: '',
    planMode: false,
    workspace: 'main',
    status: 'pending_acceptance',
    createdAt: time,
    updatedAt: time,
    attentionReason: 'verification_failed',
    attentionSince: time,
    attentionActivityId: 'submitted',
  });
  function session(id: string, source: 'start' | 'verification' | 'summary', role: 'coding' | 'side' = 'coding') {
    db.insert(sessions)
      .values({
        id,
        issueId: 'i',
        deviceId: 'd',
        role,
        cwd: '/project',
        prompt: '',
        planMode: false,
        name: id,
        source,
        status: 'ended',
        createdAt: time,
        updatedAt: time,
      })
      .run();
  }
  session('work', 'start');
  session('old', 'verification');
  session('accept', 'verification');
  session('side', 'summary', 'side');
  sql.exec("UPDATE sessions SET previousSessionId = 'work', summarySideSessionId = 'side' WHERE id = 'accept'");
  function version(id: string, item: string, n: number, sessionId: string) {
    if (!sql.prepare('SELECT id FROM issue_items WHERE id = ?').get(item))
      db.insert(issueItems)
        .values({ id: item, issueId: 'i', type: 'artifact', name: item, createdAt: time, updatedAt: time })
        .run();
    db.insert(files)
      .values({
        id: `fil_${id}`,
        issueId: 'i',
        name: item,
        mime: 'text/markdown',
        size: id.length,
        sha256: 'hash',
        bytes: Buffer.from(id),
        createdAt: time,
      })
      .run();
    db.insert(issueItemVersions)
      .values({
        id,
        issueItemId: item,
        version: n,
        sessionId,
        content: id,
        fileId: `fil_${id}`,
        annotations: [],
        createdAt: time,
        updatedAt: time,
      })
      .run();
  }
  // Artifacts from before Reporter: one item both verifications added to, one only the second did.
  version('old-shot', 'shot', 1, 'old');
  version('plan-replaced', 'shot', 2, 'accept');
  version('accept-only', 'notes', 1, 'accept');
  // The files of the two verifications: a report, an old verification plan, evidence. No version has them.
  for (const id of ['old-report', 'plan-old', 'report-v2', 'plan-current', 'evidence-v1'])
    db.insert(files)
      .values({ id: `fil_${id}`, issueId: 'i', name: `${id}.md`, mime: 'text/markdown', size: id.length, sha256: 'hash', bytes: Buffer.from(id), createdAt: time })
      .run();
  db.insert(submissions)
    .values([
      { id: 'batch1', issueId: 'i', sessionId: 'old', kind: 'verification', number: 1, verdict: 'fail', createdAt: time },
      { id: 'batch2', issueId: 'i', sessionId: 'accept', kind: 'verification', number: 2, verdict: 'fail', createdAt: time },
    ])
    .run();
  db.insert(submissionFiles)
    .values([
      { submissionId: 'batch1', fileId: 'fil_old-report', role: 'report', position: 0 },
      { submissionId: 'batch1', fileId: 'fil_plan-old', role: 'verification_plan', position: 0 },
      { submissionId: 'batch2', fileId: 'fil_report-v2', role: 'report', position: 0 },
      { submissionId: 'batch2', fileId: 'fil_plan-current', role: 'verification_plan', position: 0 },
      { submissionId: 'batch2', fileId: 'fil_evidence-v1', role: 'evidence', position: 0 },
    ])
    .run();
  for (const id of ['work', 'old', 'accept', 'side']) {
    const item = db
      .insert(sessionItems)
      .values({
        sessionId: id,
        kind: 'assistant_text',
        data: { kind: 'assistant_text', text: id },
        createdAt: time,
        updatedAt: time,
      })
      .returning()
      .get();
    db.insert(issueRunActivities)
      .values({
        position: nextPosition(db),
        id: `activity-${id}`,
        issueId: 'i',
        kind: 'agent_reply',
        sessionId: id === 'side' ? null : id,
        sessionItemId: item.id,
        data: {},
        createdAt: time,
        updatedAt: time,
      })
      .run();
  }
  db.insert(issueRunActivities)
    .values({
      position: nextPosition(db),
      id: 'submitted',
      issueId: 'i',
      kind: 'verification_submitted',
      data: { number: 2, verdict: 'fail' },
      createdAt: time,
      updatedAt: time,
    })
    .run();
}

/**
 * The SQL that puts a session on the device: its proxy rows (sync, replica, one item; an ended one also a command
 * answered, which a running one's device would be asked about), in the state given.
 */
function onDevice(id: string, status: 'starting' | 'running' | 'ended', owner = 'issue', set = ''): string {
  const at = '2026-11-04T00:00:00.000Z';
  return `INSERT INTO as_replica_sync (session_id, device_id, origin) VALUES ('${id}', 'd', 'device');
    INSERT INTO as_replica_sessions (id, owner, device_id, cwd, agent, launch, observe_git, status, created_at, updated_at)
      VALUES ('${id}', '${owner}', 'd', '/repo', 'claude', '{}', 0, '${status}', '${at}', '${at}');
    ${set ? `UPDATE as_replica_sessions SET ${set} WHERE id = '${id}';` : ''}
    INSERT INTO as_replica_items (id, session_id, kind, data, created_at, updated_at)
      VALUES (1, '${id}', 'assistant_text', '{"kind":"assistant_text","text":"x"}', '${at}', '${at}');
    ${status === 'ended' ? `INSERT INTO as_commands (session_id, device_id, kind, key, payload, state, created_at)
      VALUES ('${id}', 'd', 'send', 'k-${id}', '{"text":"原消息"}', 'done', '${at}');
    INSERT INTO as_replica_items (id, session_id, kind, data, input_uuid, created_at, updated_at)
      VALUES (2, '${id}', 'input', '{"kind":"input","text":"原消息"}', 'k-${id}', '${at}', '${at}');` : ''}`;
}

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-remove-'));
  dirs.push(dir);
  const path = join(dir, 'test.sqlite');
  copyFileSync(templateDatabase(), path);
  const db = openDatabase(path, { migrationsFolder: process.env.VIBENCH_TEST_MIGRATIONS });
  const sql = db.$client;
  clients.push(sql);
  const argv = (args: string[], envDb: boolean) => ['i', '--number', '2', ...(envDb ? [] : ['--db', path]), ...args];
  const env = (envDb: boolean) => ({ ...process.env, VIBENCH_DB_PATH: envDb ? path : '/unused' });
  const run = (args: string[] = [], envDb = false, onLine?: (line: string) => void) =>
    cli(argv(args, envDb), env(envDb), onLine);
  /** The real command line, in a process of its own. */
  const spawn = (args: string[] = [], envDb = false) =>
    spawnSync(process.execPath, [resolve('src/cli/verification-remove.ts'), ...argv(args, envDb)], {
      encoding: 'utf8',
      env: env(envDb),
    });
  function rows() {
    return Object.fromEntries(
      [
        'issues',
        'sessions',
        'issue_items',
        'issue_item_versions',
        'files',
        'submissions',
        'submission_files',
        'session_items',
        'issue_run_activities',
      ].map((table) => [table, snapshotRows(sql, table)]),
    );
  }
  function otherIssue(attentionReportId?: string) {
    const { projectId, categoryId, title, description, planMode, workspace, status, createdAt, updatedAt } = original();
    insertIssue(db, {
      id: 'other', number: 2, taskBranch: 'vibench/2', projectId, categoryId, title, description,
      planMode, workspace, status, createdAt, updatedAt, attentionReportId,
    });
  }
  function original() {
    return { ...runOf(db, 'i'), categoryId: placementOf(db, 'i').categoryId };
  }
  return { path, dir, sql, run, spawn, rows, otherIssue, cloneIssue() {
    const issue = original();
    insertIssue(db, { ...issue, id: 'i2', number: issue.number + 100 });
  } };
}

test('无执行记录不能当作丢失的 Issue 或拿虚拟行做验证清理', async () => {
  const f = fixture();
  f.otherIssue();
  f.sql.exec("DELETE FROM issue_runs WHERE issueId = 'other'");
  const result = await cli(['other', '--number', '1', '--db', f.path], {});
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('无执行记录');
});

test('验证会话和它的 Reporter 在设备上、都已结束：连同代理里的行一起删，给设备各留一条 forget', async () => {
  const f = fixture();
  f.sql.exec(onDevice('accept', 'ended'));
  f.sql.exec(onDevice('side', 'ended', 'reporter'));
  f.sql.exec(`INSERT INTO as_commands (session_id, device_id, kind, key, payload, state, created_at)
    VALUES ('side', 'd', 'send', 'k-failed', '{"text":"明确失败的消息"}', 'failed', '${time}')`);
  const proxyRows = (table: string, column = 'session_id') =>
    f.sql.prepare(`SELECT * FROM ${table} WHERE ${column} IN ('accept', 'side')`).all();
  const preview = await f.run();
  expect(preview.status, preview.stderr).toBe(0);
  expect(preview.stdout).toContain('删除\tas_replica_sessions\taccept');
  expect(proxyRows('as_replica_sessions', 'id')).toHaveLength(2);

  const applied = await f.run(['--apply']);
  expect(applied.status, applied.stderr).toBe(0);
  expect(f.rows().sessions!.map((row) => row.id)).toEqual(['work', 'old']);
  for (const table of ['as_replica_items', 'as_replica_sync', 'as_replica_outbox']) expect(proxyRows(table)).toEqual([]);
  expect(proxyRows('as_replica_sessions', 'id')).toEqual([]);
  expect(
    proxyRows('as_commands').map((row) => ({ session: row.session_id, device: row.device_id, kind: row.kind, state: row.state })),
  ).toEqual([
    { session: 'accept', device: 'd', kind: 'forget', state: 'pending' },
    { session: 'side', device: 'd', kind: 'forget', state: 'pending' },
  ]);
  for (const command of proxyRows('as_commands'))
    expect(JSON.parse(String(command.payload))).toEqual({ sessionId: command.session_id, commandId: command.key });
  expect(f.sql.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
});

test('产物提交：删除验证保留同一个 item 上别的会话交的版本、提交和文件', async () => {
  const f = fixture();
  f.sql.exec(`INSERT INTO files (id, issueId, name, mime, size, sha256, bytes, createdAt)
    VALUES ('fil_uploaded-v3', 'i', 'shot', 'text/markdown', 8, 'hash', X'7265736561726368', '${time}');
    INSERT INTO issue_item_versions (id, issueItemId, version, sessionId, content, fileId, annotations, createdAt, updatedAt)
    VALUES ('uploaded-v3', 'shot', 3, 'work', '', 'fil_uploaded-v3', '[]', '${time}', '${time}');
    INSERT INTO submissions (id, issueId, sessionId, kind, number, title, createdAt) VALUES ('sub_test', 'i', 'work', 'artifacts', 1, '调研', '${time}');
    INSERT INTO submission_files (submissionId, fileId, role, position) VALUES ('sub_test', 'fil_uploaded-v3', 'artifact', 0);`);
  const applied = await f.run(['--apply']);
  expect(applied.status, applied.stderr).toBe(0);
  expect(f.sql.prepare("SELECT id FROM issue_items WHERE id = 'shot'").get()).toBeDefined();
  expect(f.sql.prepare("SELECT id FROM issue_item_versions WHERE issueItemId = 'shot'").all()).toEqual([
    { id: 'old-shot' },
    { id: 'uploaded-v3' },
  ]);
  expect(f.sql.prepare("SELECT id FROM files WHERE id = 'fil_uploaded-v3'").get()).toBeDefined();
  expect(f.sql.prepare("SELECT id FROM submissions WHERE kind = 'artifacts'").all()).toEqual([{ id: 'sub_test' }]);
  expect(f.sql.prepare("SELECT fileId FROM submission_files WHERE submissionId = 'sub_test'").all()).toEqual([{ fileId: 'fil_uploaded-v3' }]);
  expect(f.sql.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
});

test('删掉 plan 时记下的请求标记随被删的会话删，别的会话的留着', async () => {
  const f = fixture();
  f.sql.exec(`INSERT INTO removed_plan_requests (sessionId, requestId, removedAt)
    VALUES ('accept', 'req_a', '${time}'), ('work', 'req_w', '${time}')`);
  const applied = await f.run(['--apply']);
  expect(applied.status, applied.stderr).toBe(0);
  expect(f.sql.prepare('SELECT sessionId FROM removed_plan_requests').all()).toEqual([{ sessionId: 'work' }]);
});

test('预览逐行列出删除范围，包含重交旧方案、side 条目和事件，不写库或快照', async () => {
  const f = fixture();
  const before = f.rows();
  const files = readdirSync(f.dir);
  const r = await f.run();
  expect(r.status, r.stderr).toBe(0);
  for (const table of Object.keys(before).filter((t) => t !== 'issues')) expect(r.stdout).toContain(table);
  for (const id of ['plan-replaced', 'plan-current', 'report-v2', 'evidence-v1', 'batch2', 'submitted', 'side'])
    expect(r.stdout).toContain(id);
  expect(r.stdout).toContain('--apply');
  expect(f.rows()).toEqual(before);
  expect(readdirSync(f.dir)).toEqual(files);
});

test('额度观测保留数值和排序信息，只清空被删主/side 会话的来源，预览不写库', async () => {
  const f = fixture();
  f.sql.exec(`INSERT INTO agent_quota (deviceId, agent, account, window, status, usedPercent, resetsAt, observedAt, sessionId, seq)
    VALUES ('d', 'codex', '', 'primary', 'rejected', 100, '2027-01-01', '${time}', 'accept', 8),
      ('d', 'codex', '', 'secondary', 'allowed', 20, NULL, '${time}', 'side', 9),
      ('d', 'claude', '', 'primary', 'allowed', 30, NULL, '${time}', 'work', 10)`);
  const before = f.sql.prepare('SELECT * FROM agent_quota ORDER BY rowid').all();
  const preview = await f.run();
  expect(preview.status, preview.stderr).toBe(0);
  expect(preview.stdout).toContain('置空\tagent_quota');
  expect(preview.stdout).toContain('sessionId: accept → NULL');
  expect(f.sql.prepare('SELECT * FROM agent_quota ORDER BY rowid').all()).toEqual(before);
  const applied = await f.run(['--apply']);
  expect(applied.status, applied.stderr).toBe(0);
  expect(f.sql.prepare('SELECT * FROM agent_quota ORDER BY rowid').all()).toEqual(
    before.map((row) => ({ ...row, sessionId: row.sessionId === 'work' ? 'work' : null })),
  );
  const backup = readdirSync(f.dir).find((name) => name.endsWith('before-verification-remove'))!;
  const copy = new DatabaseSync(join(f.dir, backup), { readOnly: true });
  clients.push(copy);
  expect(copy.prepare('SELECT * FROM agent_quota ORDER BY rowid').all()).toEqual(before);
  const db = openDatabase(f.path);
  clients.push(db.$client);
  expect(presentQuota(db, 'd', 'codex', '', true, new Date(time)).windows[0]).toMatchObject({
    usedPercent: 100,
    exhausted: true,
  });
  const observation = [{ window: 'primary', status: 'allowed', usedPercent: 40, resetsAt: null }];
  expect(
    recordQuota(
      db,
      'd',
      'codex',
      { sessionId: 'work', seq: 7, ts: time } as Parameters<typeof recordQuota>[3],
      observation,
    ),
  ).toBe(false);
  expect(
    recordQuota(
      db,
      'd',
      'codex',
      { sessionId: 'work', seq: 11, ts: time } as Parameters<typeof recordQuota>[3],
      observation,
    ),
  ).toBe(true);
  expect(
    f.sql.prepare("SELECT sessionId, seq FROM agent_quota WHERE agent = 'codex' AND window = 'primary'").get(),
  ).toMatchObject({ sessionId: 'work', seq: 11 });
  expect(f.sql.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
});

const pausedVerification =
  "UPDATE sessions SET status = 'interrupted', autoResume = 'idle', endReason = 'shutdown', endedAt = '2026-11-04T01:00:00.000Z' WHERE id = 'accept'";

test('删除回滚同时恢复额度来源和逻辑引用', async () => {
  const f = fixture();
  f.sql.exec(`INSERT INTO agent_quota (deviceId, agent, account, window, observedAt, sessionId, seq)
    VALUES ('d', 'codex', '', 'primary', '${time}', 'accept', 1);
    PRAGMA foreign_keys = OFF; UPDATE projects SET deviceId = 'missing'; PRAGMA foreign_keys = ON`);
  const before = f.rows();
  const quota = f.sql.prepare('SELECT * FROM agent_quota').all();
  expect((await f.run(['--apply'])).stderr).toContain('foreign_key_check');
  expect(f.rows()).toEqual(before);
  expect(f.sql.prepare('SELECT * FROM agent_quota').all()).toEqual(quota);
});

test('别的会话里同号条目的活动不连带删：条目由会话和编号一起指认', async () => {
  const f = fixture();
  f.sql.exec(`UPDATE issue_run_activities SET sessionItemId = (SELECT id FROM session_items WHERE sessionId = 'accept') WHERE id = 'activity-work'`);
  const r = await f.run(['--apply'], true);
  expect(r.status, r.stderr).toBe(0);
  const left = f.sql.prepare('SELECT id FROM issue_run_activities').all().map((row) => row.id);
  expect(left).toContain('activity-work');
  expect(left).not.toContain('activity-accept');
});

test.each(['ended', 'shutdown', 'lost', 'stopped'])('apply 删除完整引用、恢复状态并生成快照：%s', async (state) => {
  const f = fixture();
  if (state !== 'ended') {
    f.sql.exec(pausedVerification);
    f.sql.prepare("UPDATE sessions SET endReason = ? WHERE id = 'accept'").run(state);
  }
  const before = f.rows();
  const preview = await f.run();
  expect(preview.status, preview.stderr).toBe(0);
  expect(f.rows()).toEqual(before);
  // The real command line once: the database from VIBENCH_DB_PATH, exit code 0.
  const r = state === 'ended' ? f.spawn(['--apply'], true) : await f.run(['--apply'], true);
  expect(r.status, r.stderr).toBe(0);
  const after = f.rows();
  // The removed versions' and submission's files go with them; the other sessions' files stay, and
  // none is left to nobody.
  expect(after.files!.map((row) => row.id)).toEqual(['fil_old-shot', 'fil_old-report', 'fil_plan-old']);
  expect(
    f.sql
      .prepare('SELECT id FROM files WHERE id NOT IN (SELECT fileId FROM issue_item_versions WHERE fileId IS NOT NULL) AND id NOT IN (SELECT fileId FROM submission_files) AND id NOT IN (SELECT fileId FROM issue_attachments)')
      .all(),
  ).toEqual([]);
  expect(Object.fromEntries(Object.entries(after).map(([k, v]) => [k, v.length]))).toEqual({
    issues: 1,
    sessions: 2,
    issue_items: 1,
    issue_item_versions: 1,
    files: 3,
    submissions: 1,
    submission_files: 2,
    session_items: 2,
    issue_run_activities: 2,
  });
  expect(after.issues![0]).toMatchObject({
    status: 'running',
    attentionReason: null,
    attentionSince: null,
    attentionActivityId: null,
  });
  expect(f.sql.prepare('SELECT type FROM categories WHERE id = ?').get(after.issues![0]!.categoryId!)).toMatchObject({
    type: 'in_progress',
  });
  expect(after.submissions).toEqual([before.submissions![0]]);
  expect(f.sql.prepare('SELECT id FROM sessions WHERE autoResume IS NOT NULL OR usageLimit IS NOT NULL').all()).toEqual(
    [],
  );
  expect(after.sessions).toEqual(before.sessions!.filter((row) => row.id === 'work' || row.id === 'old'));
  expect(f.sql.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  const backup = readdirSync(f.dir).find((n) => /\.bak-.*-before-verification-remove$/.test(n));
  expect(backup).toBeTruthy();
  const copy = new DatabaseSync(join(f.dir, backup!), { readOnly: true });
  clients.push(copy);
  expect(copy.prepare('PRAGMA integrity_check').get()).toMatchObject({ integrity_check: 'ok' });
  for (const [table, rows] of Object.entries(before))
    expect(snapshotRows(copy, table)).toEqual(rows);
});

test.each([
  ['仍在运行', "status = 'running'"],
  ['正在恢复', "status = 'starting'"],
  ['活跃回合', 'turnActive = 1'],
  ['后台任务', 'backgroundTasks = 1'],
  ['待打断', 'interruptPending = 1'],
  ['没有退出时间', 'endedAt = NULL'],
  ['没有退出原因', 'endReason = NULL'],
  ['保护暂停', "endReason = 'halted'"],
  ['等待自动恢复', "autoResume = 'continue'"],
  ['没有暂停标记', 'autoResume = NULL'],
  ['等待额度恢复', `usageLimit = '{"phase":"waiting","continueAt":"2026-11-04T02:00:00.000Z"}'`],
  ['额度恢复已认领', `usageLimit = '{"phase":"continuing"}'`],
])('已交结论的中断会话仍拒绝不安全状态：%s', async (_name, change) => {
  const f = fixture();
  f.sql.exec(pausedVerification);
  f.sql.exec(`UPDATE sessions SET ${change} WHERE id = 'accept'`);
  const before = f.rows();
  const files = readdirSync(f.dir);
  for (const args of [[], ['--apply']]) {
    const r = await f.run(args);
    expect(r.status, r.stdout).toBe(1);
    expect(r.stderr).toMatch(/尚未结束|进程活动|待恢复/);
    expect(f.rows()).toEqual(before);
  }
  expect(readdirSync(f.dir)).toEqual(files);
});

test('中断放宽不适用于找总结 side 会话', async () => {
  const f = fixture();
  f.sql.exec(pausedVerification.replace("id = 'accept'", "id = 'side'"));
  const before = f.rows();
  for (const args of [[], ['--apply']]) {
    const r = await f.run(args);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('side 尚未结束');
    expect(f.rows()).toEqual(before);
  }
});

for (const [name, sql, message] of [
  ['不是最新一次', "UPDATE submissions SET number = 3 WHERE id = 'batch1'", '最新'],
  ['不是独立验证', "UPDATE sessions SET source = 'start' WHERE id = 'accept'", '独立验证'],
  ['不是最新做事会话', "UPDATE sessions SET createdAt = '2027' WHERE id = 'work'", '最新'],
  ['残留活跃回合', "UPDATE sessions SET turnActive = 1 WHERE id = 'accept'", '进程'],
  ['side 仍活跃', "UPDATE sessions SET status = 'running' WHERE id = 'side'", '结束'],
  ['Issue 已结束', "UPDATE issues SET endedAt = '2027' WHERE id = 'i'", '结束'],
  // On the device (第 6 期 B9): its facts are the replica's.
  ['验证会话在设备上还在做事', onDevice('accept', 'running', 'issue', 'turn_active = 1'), '尚未结束'],
  ['Reporter 在设备上还没结束', onDevice('side', 'running', 'reporter'), '尚未结束'],
  ['验证会话在设备上已结束、还在等额度', onDevice('accept', 'ended', 'issue', "usage = '{}'"), '待恢复'],
  ['Issue 为 done', "UPDATE issue_runs SET status = 'done' WHERE issueId = 'i'", '结束'],
  ['其他会话接续', "UPDATE sessions SET previousSessionId = 'accept' WHERE id = 'work'", 'previousSessionId'],
  ['共享方案被其他会话引用', "UPDATE sessions SET verificationPlanVersionId = 'plan-replaced' WHERE id = 'work'", '引用'],
  [
    '验证会话还交过产物',
    `INSERT INTO submissions (id, issueId, sessionId, kind, number, title, createdAt) VALUES ('sub_art', 'i', 'accept', 'artifacts', 1, '截图', '${time}')`,
    '引用',
  ],
] as const)
  test(`前提拒绝：${name}`, async () => {
    const f = fixture();
    f.sql.exec(sql);
    const before = f.rows();
    const files = readdirSync(f.dir);
    for (const args of [[], ['--apply']]) {
      const r = await f.run(args);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain(message);
      expect(f.rows()).toEqual(before);
    }
    expect(readdirSync(f.dir)).toEqual(files);
  });

test('旧记录没有方案仍可删除，failed 会话可删除', async () => {
  const f = fixture();
  f.sql.exec(
    "DELETE FROM submission_files WHERE submissionId = 'batch2' AND role = 'verification_plan'; UPDATE sessions SET status = 'failed' WHERE id = 'accept'",
  );
  const r = await f.run(['--apply']);
  expect(r.status, r.stderr).toBe(0);
  expect(f.sql.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
});

test('foreign_key_check 失败时事务全部回滚，保留写前快照', async () => {
  const f = fixture();
  f.sql.exec("PRAGMA foreign_keys = OFF; UPDATE projects SET deviceId = 'missing'; PRAGMA foreign_keys = ON");
  const before = f.rows();
  const r = await f.run(['--apply']);
  expect(r.status).toBe(1);
  expect(r.stderr).toContain('foreign_key_check');
  expect(f.rows()).toEqual(before);
  expect(readdirSync(f.dir).some((n) => n.endsWith('before-verification-remove'))).toBe(true);
});

test('清理会话上尚未归档的方案引用，并保留独立的 Code Review 轮次', async () => {
  const f = fixture();
  f.sql.exec(
    "UPDATE sessions SET verificationPlanVersionId = 'plan-replaced' WHERE id = 'accept'; UPDATE submissions SET kind = 'review', number = 9 WHERE id = 'batch1'",
  );
  const oldReview = f.rows().submissions![0];
  const r = await f.run(['--apply']);
  expect(r.status, r.stderr).toBe(0);
  expect(f.rows().submissions).toEqual([oldReview]);
  expect(f.sql.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
});

test('没有 side 会话且没有时间线条目时仍可删除', async () => {
  const f = fixture();
  f.sql.exec(
    "UPDATE sessions SET summarySideSessionId = NULL WHERE id = 'accept'; DELETE FROM issue_run_activities WHERE sessionItemId IN (SELECT id FROM session_items WHERE sessionId IN ('accept', 'side')); DELETE FROM session_items WHERE sessionId = 'accept'; DELETE FROM sessions WHERE id = 'side'",
  );
  const r = await f.run(['--apply']);
  expect(r.status, r.stderr).toBe(0);
  expect(f.sql.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
});

test('选中范围内的 side 接续验证会话可一起删除', async () => {
  const f = fixture();
  f.sql.exec("UPDATE sessions SET previousSessionId = 'accept' WHERE id = 'side'");
  const result = await f.run(['--apply']);
  expect(result.status, result.stderr).toBe(0);
  expect(f.sql.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
});

test('schema 和迁移数据库所有指向待删表的外键均有显式策略，新外键不得漏过', async () => {
  const expected = Object.keys(referencePolicies).sort();
  const actual: string[] = [];
  for (const value of Object.values(schema)) {
    if (!isTable(value)) continue;
    for (const fk of getTableConfig(value).foreignKeys) {
      const ref = fk.reference();
      if (!(removalTables as readonly string[]).includes(getTableName(ref.foreignTable))) continue;
      ref.columns.forEach((column, i) =>
        actual.push(
          `${getTableName(value)}.${column.name}->${getTableName(ref.foreignTable)}.${ref.foreignColumns[i]!.name}`,
        ),
      );
    }
  }
  expect(actual.sort()).toEqual(expected);
  const f = fixture();
  const migrated: string[] = [];
  for (const { name } of f.sql.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()) {
    for (const fk of f.sql.prepare('SELECT * FROM pragma_foreign_key_list(?)').all(name!)) {
      if ((removalTables as readonly string[]).includes(String(fk.table)))
        migrated.push(`${name}.${fk.from}->${fk.table}.${fk.to}`);
    }
  }
  expect(migrated.sort()).toEqual(expected);
  expect(() => requireReferencePolicy('future', 'sessionId', 'sessions', 'id')).toThrow('未盘点');
  f.sql.exec('CREATE TABLE future (sessionId TEXT REFERENCES sessions(id))');
  expect((await f.run()).stderr).toContain('未盘点的外键');
});

test('删除独立验证不把附件文件列进预览，附件和字节都留下', async () => {
  const f = fixture();
  f.sql.exec(`INSERT INTO files (id, issueId, name, mime, size, sha256, bytes, createdAt)
    VALUES ('fil_picture', 'i', 'picture.png', 'image/png', 1, 'hash', x'78', '${time}');
    INSERT INTO issue_attachments (id, issueId, name, fileId, createdAt)
    VALUES ('ii_picture', 'i', 'picture.png', 'fil_picture', '${time}')`);
  const preview = await f.run();
  expect(preview.status, preview.stderr).toBe(0);
  expect(preview.stdout).not.toContain('fil_picture');
  const result = await f.run(['--apply'], true);
  expect(result.status, result.stderr).toBe(0);
  expect(f.sql.prepare(`SELECT a.id, a.fileId, hex(f.bytes) AS bytes FROM issue_attachments a
    JOIN files f ON f.id = a.fileId WHERE a.issueId = 'i'`).all())
    .toEqual([{ id: 'ii_picture', fileId: 'fil_picture', bytes: '78' }]);
});

test('独立验证删除预览和实际删除都带上对应的关注区间', async () => {
  const f = fixture();
  f.sql.exec("INSERT INTO issue_attention_spans (activityId, issueId, since, updatedAt) VALUES ('submitted', 'i', 'a', 'a'), ('activity-work', 'i', 'a', 'a')");
  const preview = await f.run();
  expect(preview.stdout).toContain('删除\tissue_attention_spans\tsubmitted\t');
  const applied = await f.run(['--apply'], true);
  expect(applied.status, applied.stderr).toBe(0);
  expect(f.sql.prepare('SELECT activityId FROM issue_attention_spans').all()).toEqual([{ activityId: 'activity-work' }]);
});

test('同 Issue 的 JSON 产物引用活动随删，关注和接力逐列预览清空', async () => {
  const f = fixture();
  f.sql.exec(`INSERT INTO issue_run_activities (position, id, issueId, kind, data, createdAt, updatedAt)
    VALUES (100, 'json-ref', 'i', 'plan_version', '{"versionId":"plan-replaced","itemId":"notes"}', '${time}', '${time}')`);
  const preview = await f.run();
  expect(preview.status, preview.stderr).toBe(0);
  expect(preview.stdout).toContain('json-ref');
  expect(preview.stdout).toContain('置空\tissue_runs');
  expect(preview.stdout).toContain('attentionActivityId: submitted → NULL');
  expect((await f.run(['--apply'])).status).toBe(0);
  expect(f.sql.prepare("SELECT * FROM issue_run_activities WHERE id = 'json-ref'").get()).toBeUndefined();
});

test('其他 Issue 的关注指向本次验证的回报：拒绝删除', async () => {
  const f = fixture();
  f.sql.exec(`INSERT INTO session_reports (id, issueId, sessionId, reporterSessionId, turn, status, verification, conclusion, createdAt)
      VALUES ('rpt_test', 'i', 'accept', 'accept', 1, 'applied', 'done', '失败', '${time}');`);
  f.otherIssue('rpt_test');
  const before = f.rows();
  for (const args of [[], ['--apply']]) {
    expect((await f.run(args)).stderr).toContain('引用');
    expect(f.rows()).toEqual(before);
  }
});

test.each([
  'attention',
  'activity-session',
  'activity-item',
  'activity-json-version',
  'activity-json-item',
])('拒绝其他 Issue 的逻辑或活动引用，不扩大删除范围：%s', async (mode) => {
  const f = fixture();
  f.otherIssue();
  if (mode === 'attention') f.sql.exec("UPDATE issue_runs SET attentionActivityId = 'submitted' WHERE issueId = 'other'");
  else {
    f.sql.exec(`INSERT INTO issue_run_activities (position, id, issueId, kind, data, createdAt, updatedAt)
        VALUES (100, 'external', 'other', 'plan_version', '{}', '${time}', '${time}')`);
    if (mode === 'activity-session')
      f.sql.exec("UPDATE issue_run_activities SET sessionId = 'accept' WHERE id = 'external'");
    if (mode === 'activity-item')
      f.sql.exec(
        "UPDATE issue_run_activities SET sessionItemId = (SELECT id FROM session_items WHERE sessionId = 'accept') WHERE id = 'external'",
      );
    if (mode === 'activity-json-version')
      f.sql.exec(`UPDATE issue_run_activities SET data = '{"versionId":"plan-replaced"}' WHERE id = 'external'`);
    if (mode === 'activity-json-item')
      f.sql.exec(`UPDATE issue_run_activities SET data = '{"itemId":"notes"}' WHERE id = 'external'`);
  }
  const before = f.rows();
  for (const args of [[], ['--apply']]) {
    expect((await f.run(args)).stderr).toContain('引用');
    expect(f.rows()).toEqual(before);
  }
});

test.each([
  "UPDATE issue_item_versions SET executionSessionId = 'accept' WHERE id = 'old-shot'",
  "UPDATE sessions SET summarySideSessionId = 'side' WHERE id = 'work'",
  "UPDATE session_items SET issueItemVersionId = 'plan-replaced' WHERE sessionId = 'work'",
  "UPDATE submissions SET sessionId = 'accept' WHERE id = 'batch1'",
])('范围外的真正关联仍拒绝：%s', async (change) => {
  const f = fixture();
  f.sql.exec(change);
  const before = f.rows();
  expect((await f.run(['--apply'])).stderr).toContain('引用');
  expect(f.rows()).toEqual(before);
});

test('目标库不存在时拒绝，不自动创建数据库', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-missing-db-'));
  dirs.push(dir);
  const r = spawnSync(
    process.execPath,
    [resolve('src/cli/verification-remove.ts'), 'i', '--number', '2', '--apply', '--db', join(dir, 'missing.sqlite')],
    { encoding: 'utf8' },
  );
  expect(r.status).toBe(1);
  expect(readdirSync(dir)).toEqual([]);
});

for (const args of [['--number', '0'], ['--number', '1.5'], ['--number', 'no'], ['--round', '2'], ['--unknown'], ['--apply', '--apply']])
  test(`拒绝非法参数 ${args.join(' ')}`, async () => {
    const f = fixture();
    const before = f.rows();
    const r = await f.run(args);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/参数|用法/);
    expect(f.rows()).toEqual(before);
  });

// 决定 32 (review rl-p6-rev9 B1, B2): this command never stops a session. One still running (idle too), starting, or
// with an input its device has not taken refuses the whole delete, preview and apply alike, saying to stop it first:
// nothing is written, no snapshot is made, no stop is asked for. With no stop there is no window in which a write of
// someone else or an input the Server took could be lost.
test.each([
  ['验证会话在设备上运行、空闲', onDevice('accept', 'running')],
  [
    '验证会话在设备上运行、空闲，有设备还没收到的消息',
    onDevice('accept', 'running') +
      `INSERT INTO as_commands (session_id, device_id, kind, key, payload, state, created_at)
        VALUES ('accept', 'd', 'send', 'k-resume', '{"text":"接着把报告改完"}', 'pending', '${time}');`,
  ],
  ['验证会话已结束，它的 Reporter 正在启动', onDevice('accept', 'ended') + onDevice('side', 'starting', 'reporter')],
  ['升级前的验证会话记着 running、空闲', "UPDATE sessions SET status = 'running' WHERE id = 'accept'"],
] as const)('%s：整体拒绝、说明先停掉，不停它、不写库、不留快照', async (_name, sql) => {
  const f = fixture();
  f.sql.exec(sql);
  const before = f.rows();
  const commands = () => f.sql.prepare('SELECT * FROM as_commands ORDER BY id').all();
  const queued = commands();
  const files = readdirSync(f.dir);
  for (const args of [[], ['--apply']]) {
    const r = await f.run(args);
    expect(r.status, r.stdout).toBe(1);
    expect(r.stderr).toMatch(/会话 (accept|side) 尚未结束：先停掉它/);
    expect(f.rows()).toEqual(before);
    expect(commands()).toEqual(queued);
  }
  expect(readdirSync(f.dir)).toEqual(files);
});

// 决定 32: the checks and the delete are in one write transaction, on the database the snapshot holds. A write of
// someone else after the preview (here once the snapshot is made, before the write lock) refuses the delete; it stays.
test('预览之后、删除之前别人改了库：拒绝删除，那笔修改留着', async () => {
  const f = fixture();
  const r = await f.run(['--apply'], false, (line) => {
    if (line.startsWith('快照：')) f.sql.exec("UPDATE submissions SET verdict = 'pass' WHERE id = 'batch2'");
  });
  expect(r.status).toBe(1);
  expect(r.stderr).toContain('数据库在预览后发生变化');
  expect(f.rows().submissions!.map((row) => [row.id, row.verdict])).toEqual([
    ['batch1', 'fail'],
    ['batch2', 'pass'],
  ]);
  expect(f.rows().sessions).toHaveLength(4);
  expect(f.sql.prepare("SELECT * FROM as_commands WHERE kind = 'forget'").all()).toEqual([]);
});

test('删除通过 subjectSessionId 关联的全部 Reporter、回报和暂存文件，连同指回回报的那次验证', async () => {
  const f = fixture();
  f.sql.exec(`INSERT INTO sessions (id, issueId, deviceId, role, source, cwd, prompt, planMode, name, status, subjectSessionId, createdAt, updatedAt)
    VALUES ('reporter', 'i', 'd', 'side', 'report', '/project', '', 0, 'reporter', 'ended', 'accept', '${time}', '${time}');
    INSERT INTO session_reports (id, issueId, sessionId, reporterSessionId, turn, status, verification, conclusion, createdAt)
    VALUES ('rpt_test', 'i', 'accept', 'reporter', 1, 'applied', 'done', '失败', '${time}');
    UPDATE submissions SET reportId = 'rpt_test' WHERE id = 'batch2';
    INSERT INTO session_report_files (reportId, role, position, path, name, size, sha256, bytes)
    VALUES ('rpt_test', 'report', 0, '/project/report.md', 'report.md', 1, 'hash', X'01');
    UPDATE sessions SET summarySideSessionId = 'reporter' WHERE id = 'accept';
    UPDATE issue_runs SET attentionReportId = 'rpt_test' WHERE issueId = 'i'`);
  const preview = await f.run(); expect(preview.status, preview.stderr).toBe(0);
  expect(preview.stdout).toContain('session_reports'); expect(preview.stdout).toContain('session_report_files');
  expect(preview.stdout).toContain('attentionReportId: rpt_test → NULL');
  const applied = await f.run(['--apply']); expect(applied.status, applied.stderr).toBe(0);
  expect(f.sql.prepare('SELECT * FROM session_reports').all()).toEqual([]);
  expect(f.sql.prepare("SELECT attentionReportId FROM issue_runs WHERE issueId = 'i'").get()).toEqual({ attentionReportId: null });
  expect(f.sql.prepare('SELECT * FROM session_report_files').all()).toEqual([]);
  expect(f.sql.prepare("SELECT id FROM sessions WHERE id = 'reporter'").get()).toBeUndefined();
  expect(f.sql.prepare('SELECT id FROM submissions').all()).toEqual([{ id: 'batch1' }]);
  expect(f.sql.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
});

// Review rl-p6-rev9 B2: an input the user sent to the ended verification session that its device has not yet taken
// (the command pending or sent) is the user's words: the delete refuses and keeps them and the command.
test.each(['pending', 'sent'] as const)('设备还没收到的发给验证会话的消息（%s）：拒绝删除，正文和命令都留着', async (state) => {
  const f = fixture();
  f.sql.exec(onDevice('accept', 'ended'));
  f.sql.exec(`INSERT INTO as_commands (session_id, device_id, kind, key, payload, state, created_at)
    VALUES ('accept', 'd', 'send', 'k-resume', '{"text":"接着把报告改完"}', '${state}', '${time}')`);
  const commands = () => f.sql.prepare("SELECT kind, key, payload, state FROM as_commands WHERE session_id = 'accept' ORDER BY id").all();
  const before = commands();
  const applied = await f.run(['--apply']);
  expect(applied.status).toBe(1);
  expect(applied.stderr).toContain('设备还没收到');
  expect(commands()).toEqual(before);
  expect(f.rows().sessions).toHaveLength(4);
});

test.each(['accept', 'side'] as const)('设备已回执，但 %s 的用户消息仍等待送达：整体拒绝、不留 forget', async (sessionId) => {
  const f = fixture();
  f.sql.exec(onDevice('accept', 'ended') + onDevice('side', 'ended', 'reporter'));
  f.sql.prepare(`INSERT INTO as_commands (session_id, device_id, kind, key, payload, state, created_at)
    VALUES (?, 'd', 'send', 'k-resume', '{"text":"用户刚发的恢复消息"}', 'done', ?)`).run(sessionId, time);
  const commands = () => f.sql.prepare('SELECT * FROM as_commands ORDER BY id').all();
  const before = f.rows();
  const queued = commands();
  const files = readdirSync(f.dir);
  for (const args of [['--apply'], []]) {
    const result = await f.run(args);
    expect(result.status, result.stdout).toBe(1);
    expect(result.stderr).toContain(`会话 ${sessionId} 有等待送达的输入`);
    expect(f.rows()).toEqual(before);
    expect(commands()).toEqual(queued);
  }
  expect(readdirSync(f.dir)).toEqual(files);
});

// Review rl-p6-rev9 B3: a Reporter found by its subject belongs to the target issue, or the whole delete refuses; the
// other issue's Reporter and its rows stay, no forget for it.
test('引用错的旧 Reporter 属于别的 Issue：整体拒绝，两边都不删、不留 forget', async () => {
  const f = fixture();
  f.cloneIssue();
  f.sql.exec(`INSERT INTO sessions (id, issueId, deviceId, role, source, cwd, prompt, planMode, name, status, subjectSessionId, createdAt, updatedAt)
    VALUES ('reporter2', 'i2', 'd', 'side', 'report', '/project', '', 0, 'reporter2', 'ended', 'accept', '${time}', '${time}');`);
  f.sql.exec(onDevice('reporter2', 'ended', 'reporter'));
  const preview = await f.run();
  expect(preview.status).toBe(1);
  const applied = await f.run(['--apply']);
  expect(applied.status).toBe(1);
  expect(applied.stderr).toContain('reporter2');
  expect(f.sql.prepare("SELECT id FROM sessions WHERE id IN ('accept', 'reporter2') ORDER BY id").all()).toEqual([{ id: 'accept' }, { id: 'reporter2' }]);
  expect(f.sql.prepare("SELECT session_id FROM as_commands WHERE kind = 'forget'").all()).toEqual([]);
});
