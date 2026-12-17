import { rejectLinkedIssues } from './issue-links.ts';
import { moveStoredRun, storedRun } from '../domain/issue-sessions/runs.ts';
import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync, type SQLOutputValue } from 'node:sqlite';
import { compactTime, openDatabaseReadOnly } from '../db/client.ts';
import { storedFactsOf } from '../domain/issue-sessions/facts.ts';
import { nextUpdatedAt } from '../domain/queries.ts';
import { drizzle } from 'drizzle-orm/node-sqlite';
import '../domain/issue-subscriptions.ts';
import { recordActivity } from '../domain/issue-sessions/activities.ts';
import { recordComment } from '../domain/issues/comments.ts';

// A one-off script, not a feature: moves an issue created in the wrong project into the right one
// (kb/docs/server-cli.md「把 Issue 挪到另一个项目」). It writes directly in a single transaction, without migrations. The running Server
// pushes nothing: pages show the move after a refresh. Sessions stay as they ran: their cwd and
// transcript are facts of where the agent worked, and resuming one finds its transcript there.

const usage = '用法：bun src/cli/issue-move.ts <issueId> --to <项目名或 ID> [--apply] [--db <路径>]';
type Row = Record<string, SQLOutputValue>;

interface Move {
  issue: Row;
  from: Row;
  to: Row;
  number: number;
  categoryId: string;
  /** It held the main branch of its old project: the script lets it go, as the user's release would. */
  releases: boolean;
  comment: string;
  sessions: Row[];
}

function options(args: string[], env: NodeJS.ProcessEnv) {
  const [issueId, ...flags] = args;
  if (!issueId || issueId.startsWith('-')) throw new Error(usage);
  let to = '',
    apply = false,
    path = env.VIBENCH_DB_PATH ?? 'data/dev.sqlite';
  for (let i = 0; i < flags.length; i++) {
    const flag = flags[i]!;
    if (flag === '--apply') {
      apply = true;
      continue;
    }
    const value = flags[++i];
    if (!['--to', '--db'].includes(flag) || !value || value.startsWith('-'))
      throw new Error(`参数错误：${flag}\n${usage}`);
    if (flag === '--to') to = value;
    else path = value;
  }
  if (!to) throw new Error(usage);
  return { issueId, to, apply, path: resolve(path) };
}

/** Still running, or the Server would start it again by itself (a reconnect or a quota reset). */
function busy(session: Row): boolean {
  const facts = storedFactsOf(session);
  return (
    facts.status === 'starting' ||
    facts.status === 'running' ||
    facts.turnActive ||
    !!facts.backgroundTasks ||
    facts.interruptPending ||
    (facts.autoResume !== null && facts.autoResume !== 'idle') ||
    facts.usageLimit !== null
  );
}

/** The rule of domain/issue-sessions/main-branch.ts holdsOf for an issue without a worktree. */
function holdsMain(issue: Row, sessions: Row[]): boolean {
  if (['draft', 'waiting', 'done', 'cancelled'].includes(String(issue.status)) || issue.mainReleasedAt !== null)
    return false;
  return sessions.some((s) => {
    const { startedAt, status } = storedFactsOf(s);
    return s.role === 'coding' && !!s.writesCode && (startedAt !== null || status === 'starting');
  });
}

function plan(db: DatabaseSync, issueId: string, target: string): Move {
  const issue = storedRun(db, issueId);
  if (!issue) throw new Error(`找不到 Issue ${issueId}`);
  rejectLinkedIssues(drizzle({ client: db }), [issueId]);
  const from = db.prepare('SELECT * FROM projects WHERE id = ?').get(String(issue.projectId))!;
  const matches = db.prepare('SELECT * FROM projects WHERE id = ? OR name = ?').all(target, target);
  if (matches.length !== 1)
    throw new Error(matches.length ? `有几个项目都叫 ${target}，请用项目 ID` : `找不到项目 ${target}`);
  const to = matches[0]!;
  if (to.id === from.id) throw new Error(`Issue 已经在项目 ${from.name}`);
  const device = issue.deviceId ?? from.deviceId;
  if (to.deviceId !== device) throw new Error(`目标项目和 Issue 不在同一台设备（${to.deviceId} / ${device}）`);
  if (db.prepare('SELECT 1 FROM issue_queue WHERE issueId = ?').get(issueId))
    throw new Error('Issue 在排队，先取消排队');
  if (db.prepare('SELECT 1 FROM issue_worktrees WHERE issueId = ?').get(issueId))
    throw new Error('Issue 有 worktree，它建在原项目的仓库里，不能挪');
  if (db.prepare('SELECT 1 FROM issue_dependencies WHERE issueId = ? OR dependsOnIssueId = ?').get(issueId, issueId))
    throw new Error('Issue 和原项目的 Issue 有依赖，先解除依赖');
  const sessions = db.prepare('SELECT * FROM sessions WHERE issueId = ? ORDER BY createdAt, rowid').all(issueId);
  const running = sessions.filter(busy);
  if (running.length) throw new Error(`会话还在运行或等着自动恢复：${running.map((s) => s.id).join(', ')}`);
  const type = db.prepare('SELECT c.type FROM categories c JOIN kanban_placements p ON p.categoryId = c.id WHERE p.issueId = ?').get(issueId)!.type;
  const category = db
    .prepare('SELECT id FROM categories WHERE projectId = ? AND type = ? ORDER BY position')
    .get(String(to.id), String(type));
  if (!category) throw new Error(`项目 ${to.name} 没有 ${type} 类型的类别`);
  const comment = [
    `从 ${from.name} #${issue.number} 挪过来，原项目目录 ${from.path}。`,
    `挪动之前的会话都在原项目目录里运行，记录文件也在那里。`,
  ].join('');
  return {
    issue,
    from,
    to,
    number: Number(to.lastIssueNumber) + 1,
    categoryId: String(category.id),
    releases: issue._rowid !== null && holdsMain(issue, sessions),
    comment,
    sessions,
  };
}

function show(move: Move): void {
  const { issue, from, to, number } = move;
  console.log(`Issue ${issue.id}「${issue.title}」：${from.name} #${issue.number} → ${to.name} #${number}`);
  const execution = issue._rowid === null
    ? '执行记录 0 → 0，不创建任务分支'
    : `执行记录 1 → 1，taskBranch：${issue.taskBranch} → vibench/${number}`;
  console.log(`  ${execution}；类别换成 ${to.name} 里同类型的 ${move.categoryId}`);
  console.log(`  ${to.name} 的 lastIssueNumber：${to.lastIssueNumber} → ${number}；${from.name} 的不变（序号不复用）`);
  if (move.releases) console.log(`  放开它在 ${from.path} 占着的主分支（记 main_released，by: user）`);
  console.log(`  留一条评论：${move.comment}`);
  for (const session of move.sessions)
    console.log(`  会话 ${session.id}（${session.role} ${storedFactsOf(session).status}）不动：cwd ${session.cwd}`);
}

function apply(db: DatabaseSync, move: Move): void {
  const now = new Date().toISOString();
  const { issue } = move;
  const issueId = String(issue.id);
  const revision = nextUpdatedAt(String(issue.revision), now);
  db.prepare('UPDATE issues SET projectId = ?, number = ?, updatedAt = ? WHERE id = ?')
    .run(String(move.to.id), move.number, revision, issueId);
  if (issue._rowid !== null)
    moveStoredRun(db, issueId, move.number, move.releases ? now : (issue.mainReleasedAt as string | null));
  db.prepare('UPDATE kanban_placements SET categoryId = ?, previousCategoryId = NULL, updatedAt = ? WHERE issueId = ?')
    .run(move.categoryId, revision, issueId);
  // This command also runs against older installations without migrating them.
  if (db.prepare("SELECT 1 FROM pragma_table_info('issue_revisions') WHERE name = 'startRevision'").get())
    db.prepare('UPDATE issue_revisions SET revision = ?, startRevision = ? WHERE issueId = ?').run(revision, revision, issueId);
  else db.prepare('UPDATE issue_revisions SET revision = ? WHERE issueId = ?').run(revision, issueId);
  db.prepare('UPDATE projects SET lastIssueNumber = ? WHERE id = ?').run(move.number, String(move.to.id));
  const tx = drizzle({ client: db });
  if (move.releases) recordActivity(tx, { issueId, kind: 'main_released', data: { by: 'user' } }, now);
  recordComment(tx, issueId, { text: move.comment, author: { type: 'user' } }, now);
  if (db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('foreign_key_check 失败，已回滚');
}

/** Top-level operation owns the connection, snapshot, transaction and rollback. Never migrates the database. */
function main(args: string[], env: NodeJS.ProcessEnv): void {
  const opts = options(args, env);
  if (!statSync(opts.path).isFile()) throw new Error('数据库路径不是文件');
  const db = (opts.apply ? new DatabaseSync(opts.path) : openDatabaseReadOnly(opts.path));
  let transaction = false;
  try {
    db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000');
    show(plan(db, opts.issueId, opts.to));
    if (!opts.apply) {
      console.log('仅预览；确认后加 --apply 才会挪动。');
      return;
    }
    const backup = `${opts.path}.bak-${compactTime(new Date())}-before-issue-move`;
    db.prepare('VACUUM INTO ?').run(backup);
    const copy = openDatabaseReadOnly(backup);
    const ok = copy.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok';
    copy.close();
    if (!ok) throw new Error(`快照 integrity_check 失败：${backup}`);
    console.log(`快照：${backup}`);
    db.exec('BEGIN IMMEDIATE');
    transaction = true;
    // Planned again under the write lock: the Server may have written since the preview.
    apply(db, plan(db, opts.issueId, opts.to));
    db.exec('COMMIT');
    transaction = false;
    console.log('已挪动。Server 不推送这次改动，刷新页面后可见。');
  } finally {
    if (transaction) db.exec('ROLLBACK');
    db.close();
  }
}

/** Prints with console.log and console.error, resolves to the exit code. Tests run it in-process. */
export async function issueMove(args: string[], env: NodeJS.ProcessEnv = process.env): Promise<number> {
  try {
    main(args, env);
    return 0;
  } catch (error) {
    console.error('issue-move: ' + (error instanceof Error ? error.message : String(error)));
    return 1;
  }
}

if (import.meta.main) process.exitCode = await issueMove(process.argv.slice(2));
