import { seedLink } from './support/deck-link.ts';
import { insertIssue } from './support/insert-issue.ts';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { format } from 'node:util';
import { afterAll, afterEach, expect, test, vi } from '@vibench/test-kit';
import { issueMove } from '../src/cli/issue-move.ts';
import { openDatabase, openDatabaseReadOnly } from '../src/db/client.ts';
import {
  devices,
  issueDependencies,
  issueQueue,
  issueRuns,
  issueWorktrees,
  projects,
  sessions,
} from '../src/db/schema.ts';
import { seedCategories } from '../src/domain/kanban/categories.ts';

// The one-off script that moves an issue created in the wrong project (src/cli/issue-move.ts).

const time = '2026-11-19T03:34:39.198Z';
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function cli(args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const log = vi.spyOn(console, 'log').mockImplementation((...line) => void out.push(format(...line)));
  const error = vi.spyOn(console, 'error').mockImplementation((...line) => void err.push(format(...line)));
  try {
    const status = await issueMove(args, {});
    return { status, stdout: out.join('\n'), stderr: err.join('\n') };
  } finally {
    log.mockRestore();
    error.mockRestore();
  }
}

/** Two projects on one Mac, the issue #5 of demoapp that ran one coding session: made once, copied by each case. */
let template: string | undefined;
const templateDir = mkdtempSync(join(tmpdir(), 'vibench-issue-move-template-'));
afterAll(() => rmSync(templateDir, { recursive: true, force: true }));
function templateDatabase(): string {
  if (template) return template;
  const path = join(templateDir, 'template.sqlite');
  const db = openDatabase(path, { migrationsFolder: process.env.VIBENCH_TEST_MIGRATIONS });
  db.insert(devices)
    .values([
      { id: 'd', name: 'Mac', version: '1', os: 'darwin', arch: 'arm64', createdAt: time },
      { id: 'other', name: 'Other', version: '1', os: 'darwin', arch: 'arm64', createdAt: time },
    ])
    .run();
  db.insert(projects)
    .values([
      { id: 'demoapp', deviceId: 'd', name: 'demoapp', path: '/code/demoapp', createdAt: time, lastIssueNumber: 5 },
      { id: 'vibench', deviceId: 'd', name: 'vibench', path: '/code/vibench', createdAt: time, lastIssueNumber: 100 },
      { id: 'away', deviceId: 'other', name: 'away', path: '/code/away', createdAt: time },
    ])
    .run();
  for (const project of ['demoapp', 'vibench', 'away']) seedCategories(db, project, time);
  const inProgress = categoryOf(db.$client, 'demoapp', 'in_progress');
  insertIssue(db, {
    number: 5,
    taskBranch: 'vibench/5',
    id: 'i',
    projectId: 'demoapp',
    categoryId: inProgress,
    title: '优化新建会话',
    description: 'x',
    planMode: false,
    workspace: 'main',
    status: 'running',
    createdAt: time,
    updatedAt: time,
    attentionReason: 'development_done',
    attentionSince: time,
  });
  db.insert(sessions)
    .values({
      id: 's',
      issueId: 'i',
      deviceId: 'd',
      role: 'coding',
      cwd: '/code/demoapp',
      prompt: 'x',
      planMode: false,
      name: 'default',
      source: 'start',
      status: 'interrupted',
      autoResume: 'idle',
      writesCode: true,
      agentSessionId: 'native',
      transcriptPath: '/claude/-code-demoapp/native.jsonl',
      createdAt: time,
      updatedAt: time,
      startedAt: time,
      endedAt: time,
      endReason: 'stopped',
    })
    .run();
  // The tests copy the main file alone. Bun's close() is deferred to garbage collection while statements live, so
  // the -wal is folded in and removed here.
  db.$client.exec('PRAGMA journal_mode = DELETE');
  db.$client.close();
  return (template = path);
}

function categoryOf(sql: DatabaseSync, projectId: string, type: string): string {
  return String(
    sql.prepare('SELECT id FROM categories WHERE projectId = ? AND type = ? ORDER BY position').get(projectId, type)!
      .id,
  );
}

function database(change?: (db: ReturnType<typeof openDatabase>) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-issue-move-'));
  dirs.push(dir);
  const path = join(dir, 'vibench.sqlite');
  copyFileSync(templateDatabase(), path);
  if (change) {
    const db = openDatabase(path, { migrationsFolder: process.env.VIBENCH_TEST_MIGRATIONS });
    change(db);
    db.$client.exec('PRAGMA journal_mode = DELETE');
    db.$client.close();
  }
  return path;
}

function read(path: string) {
  const sql = new DatabaseSync(path, { readOnly: true });
  try {
    return {
      issue: sql.prepare('SELECT i.*, r.*, p.categoryId, v.revision FROM issues i JOIN issue_runs r ON r.issueId = i.id JOIN kanban_placements p ON p.issueId = i.id JOIN issue_revisions v ON v.issueId = i.id WHERE i.id = ?').get('i')!,
      projects: Object.fromEntries(
        sql
          .prepare('SELECT id, lastIssueNumber FROM projects')
          .all()
          .map((row) => [row.id, row.lastIssueNumber]),
      ),
      session: sql.prepare('SELECT cwd, transcriptPath, deviceId FROM sessions WHERE id = ?').get('s')!,
      activities: sql
        .prepare(`SELECT kind, data FROM (
          SELECT kind, data, createdAt, position FROM issue_activities WHERE issueId = 'i'
          UNION ALL
          SELECT kind, data, createdAt, position FROM issue_run_activities WHERE issueId = 'i'
        ) ORDER BY createdAt, position`)
        .all()
        .map((row) => ({ kind: row.kind, data: JSON.parse(String(row.data)) })),
      vibenchInProgress: categoryOf(sql, 'vibench', 'in_progress'),
    };
  } finally {
    sql.close();
  }
}

test('旧库尚无启动版本时仍能离线移动，不迁移', async () => {
  const path = database(db => db.$client.exec('DROP TABLE coordinator_issues; ALTER TABLE issue_revisions DROP COLUMN startRevision'));
  const prior = read(path).issue.revision;
  const result = await cli(['i', '--to', 'vibench', '--db', path, '--apply']);
  expect(result.status, result.stderr).toBe(0);
  const moved = read(path).issue;
  expect(moved.projectId).toBe('vibench');
  expect(moved.revision).not.toBe(prior);
  const db = new DatabaseSync(path, { readOnly: true });
  expect(db.prepare("SELECT name FROM pragma_table_info('issue_revisions')").all().map(row => row.name)).not.toContain('startRevision');
  db.close();
});

test('有关联的轻 Issue 预览和应用都在写入前拒绝，保留原项目、编号及关联', async () => {
  const path = database(db => {
    db.delete(sessions).run();
    db.delete(issueRuns).run();
    seedLink(db, 'demoapp', 'i');
  });
  const args = ['i', '--to', 'vibench', '--db', path];
  for (const flags of [[], ['--apply']]) {
    const result = await cli([...args, ...flags]);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/Coordinator.*crd_linked/);
    using db = openDatabaseReadOnly(path);
    expect(db.prepare('SELECT projectId, number FROM issues').all()).toEqual([{ projectId: 'demoapp', number: 5 }]);
    expect(db.prepare('SELECT issueId, coordinatorId FROM coordinator_issues').all()).toEqual([{ issueId: 'i', coordinatorId: 'crd_linked' }]);
    expect(db.prepare('SELECT issueId FROM issue_runs').all()).toEqual([]);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  }
});

for (const hasRun of [false, true]) {
  test('挪动' + (hasRun ? '普通草稿' : '无执行的记事') + '，预览不写，应用后只换项目、编号和位置，保留执行行数', async () => {
    const path = database(db => {
      db.delete(sessions).run();
      db.update(issueRuns).set({ status: 'draft', attentionReason: null, attentionSince: null }).run();
      db.$client.prepare('UPDATE kanban_placements SET categoryId = ?').run(categoryOf(db.$client, 'demoapp', 'backlog'));
      if (!hasRun) db.delete(issueRuns).run();
    });
    const snapshot = () => {
      using db = openDatabaseReadOnly(path);
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      return {
        issues: db.prepare('SELECT projectId, number FROM issues').all(),
        advanced: db.prepare('SELECT revision = startRevision AS same FROM issue_revisions').get()!.same,
        runs: db.prepare('SELECT taskBranch FROM issue_runs').all(),
        columns: db.prepare('SELECT c.projectId, c.type FROM kanban_placements p JOIN categories c ON p.categoryId = c.id').all(),
      };
    };
    const args = ['i', '--to', 'vibench', '--db', path];
    const before = snapshot();
    expect(before.issues).toEqual([{ projectId: 'demoapp', number: 5 }]);
    expect(before.runs).toHaveLength(Number(hasRun));
    const preview = await cli(args);
    expect(preview.status, preview.stderr).toBe(0);
    expect(preview.stdout).toContain(hasRun ? '执行记录 1 → 1' : '执行记录 0 → 0');
    if (hasRun) expect(preview.stdout).toContain('vibench/5 → vibench/101');
    else expect(preview.stdout).not.toContain('taskBranch');
    expect(snapshot()).toEqual(before);
    const result = await cli([...args, '--apply']);
    expect(result.status, result.stderr).toBe(0);
    expect(snapshot()).toEqual({
      issues: [{ projectId: 'vibench', number: 101 }],
      advanced: 1,
      runs: hasRun ? [{ taskBranch: 'vibench/101' }] : [],
      columns: [{ projectId: 'vibench', type: 'backlog' }],
    });
  });
}

test('预览只列出要改的，不写库', async () => {
  const path = database();
  const result = await cli(['i', '--to', 'vibench', '--db', path]);
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  expect(result.stdout).toContain('demoapp #5 → vibench #101');
  expect(result.stdout).toContain('仅预览');
  const after = read(path);
  expect(after.issue.projectId).toBe('demoapp');
  expect(after.activities).toEqual([]);
  expect(readdirSync(join(path, '..')).filter((name) => name.includes('.bak-'))).toEqual([]);
});

test('--apply 把 Issue 挪进目标项目：取新序号、同类型的类别、放开原项目的主分支、留一条评论，会话原样', async () => {
  const path = database();
  const result = await cli(['i', '--to', 'vibench', '--db', path, '--apply']);
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  const after = read(path);
  expect(after.issue).toMatchObject({
    projectId: 'vibench',
    number: 101,
    taskBranch: 'vibench/101',
    categoryId: after.vibenchInProgress,
    status: 'running',
    attentionReason: 'development_done',
  });
  expect(after.issue.mainReleasedAt).not.toBeNull();
  expect(after.projects).toMatchObject({ vibench: 101, demoapp: 5 });
  // Where the agent ran and its transcript stay as they were: resuming it finds the transcript there.
  expect(after.session).toEqual({
    cwd: '/code/demoapp',
    transcriptPath: '/claude/-code-demoapp/native.jsonl',
    deviceId: 'd',
  });
  expect(after.activities).toEqual([
    { kind: 'main_released', data: { by: 'user' } },
    { kind: 'comment', data: { author: { type: 'user' }, text: expect.stringContaining('demoapp #5') } },
  ]);
  expect(after.activities[1]!.data.text).toContain('/code/demoapp');
  const backups = readdirSync(join(path, '..')).filter(
    (name) => name.includes('.bak-') && name.endsWith('-before-issue-move'),
  );
  expect(backups).toHaveLength(1);
});

test('没占着主分支的 Issue 不记放开', async () => {
  const path = database((db) => {
    db.update(issueRuns).set({ mainReleasedAt: time }).run();
  });
  expect((await cli(['i', '--to', 'vibench', '--db', path, '--apply'])).status).toBe(0);
  expect(read(path).activities.map((activity) => activity.kind)).toEqual(['comment']);
});

test.each([
  ['目标就是原项目', () => {}, ['--to', 'demoapp'], '已经在项目 demoapp'],
  ['目标项目不存在', () => {}, ['--to', 'nope'], '找不到项目'],
  ['目标项目在另一台设备', () => {}, ['--to', 'away'], '不在同一台设备'],
  [
    '会话还在运行',
    (db: ReturnType<typeof openDatabase>) => {
      db.update(sessions).set({ status: 'running', autoResume: null, endedAt: null }).run();
    },
    ['--to', 'vibench'],
    '还在运行',
  ],
  [
    '会话等着自动恢复',
    (db: ReturnType<typeof openDatabase>) => {
      db.update(sessions)
        .set({ autoResume: 'continue' })
        .run();
    },
    ['--to', 'vibench'],
    '还在运行',
  ],
  [
    'Issue 在排队',
    (db: ReturnType<typeof openDatabase>) => {
      db.insert(issueQueue)
        .values({
          issueId: 'i',
          projectId: 'demoapp',
          deviceId: 'd',
          cwd: '/code/demoapp',
          kind: 'session',
          payload: {} as never,
          userId: 'u',
          createdAt: time,
        })
        .run();
    },
    ['--to', 'vibench'],
    '排队',
  ],
  [
    'Issue 有 worktree',
    (db: ReturnType<typeof openDatabase>) => {
      db.insert(issueWorktrees)
        .values({
          issueId: 'i',
          deviceId: 'd',
          path: '/w',
          branch: 'vibench/5',
          target: 'master',
          baseCommit: 'abc',
          createdAt: time,
          updatedAt: time,
        })
        .run();
    },
    ['--to', 'vibench'],
    'worktree',
  ],
  [
    'Issue 有依赖',
    (db: ReturnType<typeof openDatabase>) => {
      insertIssue(db, {
        number: 4,
        taskBranch: 'vibench/4',
        id: 'j',
        projectId: 'demoapp',
        categoryId: categoryOf(db.$client, 'demoapp', 'backlog'),
        title: 'j',
        description: '',
        planMode: false,
        workspace: 'main',
        status: 'draft',
        createdAt: time,
        updatedAt: time,
      });
      db.insert(issueDependencies).values({ issueId: 'j', dependsOnIssueId: 'i' }).run();
    },
    ['--to', 'vibench'],
    '依赖',
  ],
])('拒绝：%s', async (_name, change, flags, message) => {
  const path = database(change);
  const result = await cli(['i', ...flags, '--db', path, '--apply']);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(message);
  expect(read(path).issue.projectId).toBe('demoapp');
  expect(existsSync(path)).toBe(true);
});
