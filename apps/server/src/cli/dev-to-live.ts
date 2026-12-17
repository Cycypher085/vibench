import { rejectLinkedIssues } from './issue-links.ts';
import { insertRun } from '../domain/issue-sessions/runs.ts';
// Copies data from the dev database to the live one. Only for the current stage, where work happens in dev
// and live is only looked at:
//
//   bun src/cli/dev-to-live.ts import --from <dev.sqlite> --to <live.sqlite>
//       the user, the projects, their issues and dependencies
//       --fresh-data --device-id <live id>: empty target, retain live accounts and bind to the live device;
//       waiting/running/needs_attention/error issues become drafts. No sessions or plans are copied,
//       nor a request for verification (it names a dev session).
//   bun src/cli/dev-to-live.ts sync <project name> --from <dev.sqlite> --to <live.sqlite>
//       the issues of one dev project, into the live project with the same name
//   bun src/cli/dev-to-live.ts export <project name> [--from <dev.sqlite>] [--out <folder>]
//       one dev project and its issues as JSON files: project.json, issues/<issue id>.json.
//       --from is data/dev.sqlite by default, --out is data/exports/<project name>/<UTC time>
//   bun src/cli/dev-to-live.ts import-json <export folder> [--to <db>] [--project <name>]
//       adds the issues of an export to the project with the same name (or --project) as new drafts.
//       --to is data/dev.sqlite by default; live runs it through `vibench import-issues`
//
// One way only: live rows are overwritten with dev's, issues deleted in dev stay in live. Logins and sessions
// are not copied, so a started issue shows its status in live without a timeline. The items of an issue (its
// plan and the versions of it) are not copied either: each version belongs to a request of a session. Pages
// open on live do not see the changes until they are reloaded: the rows are written behind the live server's back.
//
// The export holds the same rows and leaves out the same things, the plan of an issue with its versions and
// annotations included.
//
// import-json only adds: it takes the title, the description and the additional acceptance requirements of
// each issue and makes a new draft in the backlog with the defaults of a new issue, as if the user had
// written it there. Ids, status, agent settings, workspace, device and dependencies stay behind; an issue
// that was not a draft has its status in front of its title (`[cancelled] …`). Issues the project already
// has (same title and description, after that) are skipped, so it can be run again.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { type Db, type Tx, compactTime, openDatabase, openDatabaseReadOnly } from '../db/client.ts';
import { firstCategoryOfType, requireCategory, seedCategories } from '../domain/kanban/categories.ts';
import { isDeepStrictEqual } from 'node:util';
import { createIssue } from '../domain/issues/core.ts';
import { devices, issueDependencies, issues, issueRuns, issueRevisions, kanbanPlacements, projects, users, type CategoryType } from '../db/schema.ts';
import '../domain/issue-subscriptions.ts';
import { recordOwnActivity } from '../domain/issues/activities.ts';
import { dependenciesOf, nextIssueNumber } from '../domain/queries.ts';
import { isBlank } from '../domain/text.ts';
import { newId } from '../ids.ts';
import type { IssueRow, ProjectRow } from '../domain/views.ts';

const SERVER_DIR = join(import.meta.dirname, '..', '..');
const DEFAULT_DEV_DB_PATH = join(SERVER_DIR, 'data', 'dev.sqlite');
const DEFAULT_EXPORTS_DIR = join(SERVER_DIR, 'data', 'exports');

export interface SyncReport {
  name: string;
  /** The project did not exist in live and was created from dev's. */
  created: boolean;
  /** Titles of the issues added to live. */
  added: string[];
  /** Titles of the issues whose fields or dependencies were overwritten. */
  updated: string[];
  unchanged: number;
  /** Titles of the issues live has and dev does not. They are left alone. */
  onlyInLive: string[];
}

export interface ImportReport {
  users: { copied: string[]; skipped: string[] };
  projects: SyncReport[];
}

type Core = typeof issues.$inferSelect;
type Run = typeof issueRuns.$inferSelect;

export interface IssueExport extends Core {
  /** null preserves an Issue that has never had execution settings. */
  run: Run | null;
  categoryId: string;
  categoryType: CategoryType;
  /** Ids of the issues this one depends on. */
  dependsOn: string[];
}

type ImportIssue = Pick<Core, 'id' | 'title' | 'description'> & { run: Pick<Run, 'status' | 'extraRequirements'> | null };
type ImportProject = { project: Pick<ProjectRow, 'name'>; issues: ImportIssue[] };

export interface ProjectExport {
  formatVersion: 2;
  exportedAt: string;
  project: ProjectRow;
  /** In the order they were created. */
  issues: IssueExport[];
}

export interface IssueImportOptions {
  /** The first issue added gets this time, every next one a millisecond later, so the export's order stays. */
  now: Date;
  /** The project to add to; the exported project's name by default. */
  project?: string;
}

export interface IssueImportReport {
  project: string;
  added: { id: string; title: string }[];
  /** Titles of the issues the project already has, with the same title and description. Skipped. */
  existing: string[];
}

/** The user (live has only one), then every project with its issues. */
export interface ImportOptions {
  /** Bind imported projects to this authenticated live device, without copying dev devices. */
  deviceId?: string;
  /** Empty target only; active states become drafts so no imported work is scheduled. */
  freshData?: boolean;
}

export function importAll(source: Db, live: Db, options: ImportOptions = {}): ImportReport {
  return source.transaction(dev => importSnapshot(dev, live, options));
}

function importSnapshot(dev: Tx, live: Db, options: ImportOptions): ImportReport {
  return live.transaction((tx) => {
    if (options.freshData && tx.select().from(projects).all().length) throw new Error('fresh import requires an empty business database');
    if (options.freshData && !options.deviceId) throw new Error('fresh import requires a live device');
    if (options.deviceId && !tx.select().from(devices).where(eq(devices.id, options.deviceId)).get()) throw new Error('live device not registered');
    if (options.freshData) {
      const device = tx.select().from(devices).where(eq(devices.id, options.deviceId!)).get()!;
      if (!device.lastConnectedAt || (device.lastDisconnectedAt && device.lastDisconnectedAt >= device.lastConnectedAt)) throw new Error('fresh import requires an online live device');
      if (!tx.select().from(users).all().length) throw new Error('fresh import requires existing live accounts');
    }
    checkCopyLinks(dev, tx);
    const report = { users: copyUsers(dev, tx), projects: [] as SyncReport[] };
    for (const project of dev.select().from(projects).orderBy(projects.createdAt).all()) {
      report.projects.push(syncIssues(dev, tx, project, options));
    }
    return report;
  });
}

export function syncProject(source: Db, live: Db, name: string): SyncReport {
  return source.transaction(dev => {
    const project = findByName(dev, name);
    if (!project) throw new Error(`dev 里没有名为 ${name} 的项目`);
    return live.transaction((tx) => {
      checkCopyLinks(dev, tx, project.id);
      return syncIssues(dev, tx, project);
    });
  });
}

export function exportProject(source: Db, name: string, exportedAt: string): ProjectExport {
  return source.transaction(dev => exportSnapshot(dev, name, exportedAt));
}

function exportSnapshot(dev: Tx, name: string, exportedAt: string): ProjectExport {
  const project = findByName(dev, name);
  if (!project) throw new Error(`dev 里没有名为 ${name} 的项目`);
  const rows = issuesOf(dev, project.id);
  rejectLinkedIssues(dev, rows.map(row => row.issue.id));
  const exported = rows.map(({ issue, run, board }) => ({
    ...issue, run, categoryId: board.categoryId,
    categoryType: requireCategory(dev, project.id, board.categoryId).type,
    dependsOn: dependenciesOf(dev, issue.id),
  }));
  return { formatVersion: 2, exportedAt, project, issues: exported };
}

/**
 * project.json with the project and the ids of its issues, issues/<id>.json for every issue. Files already
 * in the folder are overwritten when they have the same name and left alone otherwise. Returns what was written.
 */
export function writeExport(dir: string, exported: ProjectExport): string[] {
  checkExportLinks(exported);
  mkdirSync(join(dir, 'issues'), { recursive: true });
  const manifest = { ...exported, issues: exported.issues.map((issue) => issue.id) };
  const written = [writeJson(join(dir, 'project.json'), manifest)];
  for (const issue of exported.issues) written.push(writeJson(join(dir, 'issues', `${issue.id}.json`), issue));
  return written;
}

/** What writeExport wrote: the issues project.json lists, in its order. Other files in issues/ are not read. */
export function readExport(dir: string): ImportProject {
  const manifest = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as {
    formatVersion?: number; project: ProjectRow; issues: string[];
  };
  if (manifest.formatVersion !== undefined && manifest.formatVersion !== 2)
    throw new Error(`不支持的导出格式版本：${manifest.formatVersion}`);
  const exported = manifest.issues.map((id) => {
    const row = JSON.parse(readFileSync(join(dir, 'issues', `${id}.json`), 'utf8'));
    if (manifest.formatVersion === 2) return row as IssueExport;
    const { status, extraRequirements, ...issue } = row;
    return { ...issue, run: { status, extraRequirements } } as ImportIssue;
  });
  const input = { ...manifest, issues: exported };
  checkExportLinks(input);
  return input;
}

/** Neither version of the JSON format can transfer a Coordinator or its links. */
function checkExportLinks(exported: ImportProject) {
  for (const row of [exported, ...exported.issues]) {
    for (const key of ['coordinatorIssues', 'coordinator_issues', 'coordinatorIds', 'coordinators', 'openCoordinators']) {
      const links: unknown = Reflect.get(row, key);
      if (links != null && !(Array.isArray(links) && links.length === 0))
        throw new Error(`${'id' in row ? row.id : '项目'} 含有 Coordinator 关联，当前导出格式无法保留`);
    }
  }
}

/** All or nothing: one issue that cannot be imported and none is. */
export function importIssues(db: Db, exported: ImportProject, options: IssueImportOptions): IssueImportReport {
  checkExportLinks(exported);
  const name = options.project ?? exported.project.name;
  return db.transaction((tx) => {
    const project = findByName(tx, name);
    if (!project) throw new Error(`没有名为 ${name} 的项目`);
    rejectLinkedIssues(tx, exported.issues.map(issue => issue.id));
    const present = new Set(issuesOf(tx, project.id).map(({ issue }) => textKey(issue)));
    const report: IssueImportReport = { project: name, added: [], existing: [] };
    for (const issue of exported.issues) {
      if (typeof issue.title !== 'string' || isBlank(issue.title)) throw new Error(`${issue.id} 没有标题`);
      if (typeof issue.description !== 'string') throw new Error(`${issue.id} 没有描述`);
      const text = { title: importedTitle(issue), description: issue.description };
      if (present.has(textKey(text))) {
        report.existing.push(text.title);
        continue;
      }
      present.add(textKey(text));
      const timestamp = new Date(options.now.getTime() + report.added.length).toISOString();
      report.added.push({ id: addDraft(tx, project.id, { ...issue, ...text }, timestamp), title: text.title });
    }
    return report;
  });
}

/** A draft keeps its title; any other issue says what it was, so a finished one is not taken for new work. */
function importedTitle(issue: ImportIssue): string {
  return issue.run === null || issue.run.status === 'draft' ? issue.title : `[${issue.run.status}] ${issue.title}`;
}

function textKey(issue: Pick<IssueRow, 'title' | 'description'>): string {
  return JSON.stringify([issue.title, issue.description]);
}

/** A new issue's defaults as POST /api/projects/:id/issues gives them, with the issue's own text. */
function addDraft(tx: Tx, projectId: string, issue: ImportIssue, timestamp: string): string {
  const id = newId('iss');
  const number = nextIssueNumber(tx, projectId);
  const extraRequirements = issue.run?.extraRequirements && !isBlank(issue.run.extraRequirements) ? issue.run.extraRequirements : null;
  createIssue(tx, {
    id, projectId, number, title: issue.title, description: issue.description, createdAt: timestamp, updatedAt: timestamp,
  });
  if (issue.run !== null) insertRun(tx, {
    issueId: id,
    taskBranch: `vibench/${number}`,
    deviceId: null,
    agent: 'claude',
    model: 'claude-opus-5-5',
    effort: null,
    planMode: false,
    workspace: 'main',
    extraRequirements,
    verificationMode: 'auto',
    autoReview: false,
    claudeRuntimeOverride: null,
    status: 'draft',
  });
  recordOwnActivity(tx, { issueId: id, kind: 'created', data: { title: issue.title, description: issue.description, extraRequirements } }, timestamp);
  return id;
}

function writeJson(path: string, value: unknown): string {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
  return path;
}

function copies(tx: Tx, hasStartRevision = true) {
  const version = {
    issueId: issueRevisions.issueId,
    revision: issueRevisions.revision,
    startRevision: hasStartRevision ? issueRevisions.startRevision : sql<string | null>`NULL`,
  };
  return tx.select({ issue: issues, run: issueRuns, board: kanbanPlacements, version })
    .from(issues)
    .leftJoin(issueRuns, eq(issueRuns.issueId, issues.id))
    .innerJoin(kanbanPlacements, eq(kanbanPlacements.issueId, issues.id))
    .innerJoin(issueRevisions, eq(issueRevisions.issueId, issues.id));
}

function issuesOf(tx: Tx, projectId: string) {
  // The source may still use the old schema. Read it without running migrations.
  const hasStartRevision = !!tx.get(sql`SELECT 1 FROM pragma_table_info('issue_revisions') WHERE name = 'startRevision'`);
  return copies(tx, hasStartRevision).where(eq(issues.projectId, projectId)).orderBy(issues.createdAt, issues.id).all();
}

function saveCopy(tx: Tx, { issue, run, board, version }: ReturnType<typeof issuesOf>[number]) {
  tx.insert(issues).values(issue).onConflictDoUpdate({ target: issues.id, set: issue }).run();
  if (run) tx.insert(issueRuns).values(run).onConflictDoUpdate({ target: issueRuns.issueId, set: run }).run();
  tx.insert(kanbanPlacements).values(board).onConflictDoUpdate({ target: kanbanPlacements.issueId, set: board }).run();
  tx.insert(issueRevisions).values(version).onConflictDoUpdate({ target: issueRevisions.issueId, set: version }).run();
}

function copyUsers(dev: Tx, tx: Tx): ImportReport['users'] {
  const wanted = dev.select().from(users).all();
  const names = wanted.map((user) => user.username);
  if (tx.select().from(users).all().length > 0) return { copied: [], skipped: names };
  if (wanted.length > 0) tx.insert(users).values(wanted).run();
  return { copied: names, skipped: [] };
}

function checkCopyLinks(dev: Tx, tx: Tx, projectId?: string) {
  const ids = dev.select({ id: issues.id }).from(issues)
    .where(projectId === undefined ? undefined : eq(issues.projectId, projectId)).all().map(row => row.id);
  rejectLinkedIssues(dev, ids);
  rejectLinkedIssues(tx, ids);
}

function syncIssues(dev: Tx, tx: Tx, devProject: ProjectRow, options: ImportOptions = {}): SyncReport {
  const devIssues = issuesOf(dev, devProject.id);
  const existing = findByName(tx, devProject.name);
  const liveProject = existing ?? createProject(dev, tx, devProject, options.deviceId);
  const report: SyncReport = {
    name: devProject.name,
    created: !existing,
    added: [],
    updated: [],
    unchanged: 0,
    onlyInLive: [],
  };

  // Every issue first, so that the dependencies below point at rows that exist.
  const added = new Set<string>();
  const changed = new Set<string>();
  const mappedCategory = (id: string) =>
    firstCategoryOfType(tx, liveProject.id, requireCategory(dev, devProject.id, id).type).id;
  for (const { issue, run, board, version } of devIssues) {
    const reset = options.freshData && run && !['draft', 'done', 'cancelled'].includes(run.status);
    const current = copies(tx).where(eq(issues.id, issue.id)).get();
    if (run === null && current?.run)
      throw new Error(`目标 Issue ${issue.id} 已有执行记录，源 Issue 无执行记录，不能覆盖`);
    const number = current?.issue.number ?? nextIssueNumber(tx, liveProject.id);
    const taskBranch = current?.run?.taskBranch ?? `vibench/${number}`;
    const wanted = {
      issue: { ...issue, number, projectId: liveProject.id },
      run: run && { ...run, taskBranch, ...(reset && {
        status: 'draft' as const, errorText: null, toMergeAt: null, mainReleasedAt: null, mainReclaimedAt: null,
      }) },
      board: {
        ...board,
        categoryId: reset ? firstCategoryOfType(tx, liveProject.id, 'backlog').id : mappedCategory(board.categoryId),
        previousCategoryId: !reset && board.previousCategoryId ? mappedCategory(board.previousCategoryId) : null,
      },
      version,
    };
    if (current && isDeepStrictEqual(current, wanted)) continue;
    saveCopy(tx, wanted);
    (current ? changed : added).add(issue.id);
  }
  for (const { issue: devIssue } of devIssues) {
    if (replaceDependencies(tx, devIssue.id, dependenciesOf(dev, devIssue.id))) changed.add(devIssue.id);
  }

  for (const { issue: devIssue } of devIssues) {
    if (added.has(devIssue.id)) report.added.push(devIssue.title);
    else if (changed.has(devIssue.id)) report.updated.push(devIssue.title);
    else report.unchanged += 1;
  }

  const devIds = new Set(devIssues.map(({ issue }) => issue.id));
  report.onlyInLive = issuesOf(tx, liveProject.id)
    .filter(({ issue }) => !devIds.has(issue.id))
    .map(({ issue }) => issue.title);
  return report;
}

/** From dev's row, together with its device when live's dispatcher has not registered that one yet. */
function createProject(dev: Tx, tx: Tx, devProject: ProjectRow, deviceId?: string): ProjectRow {
  if (!deviceId) {
    const device = dev.select().from(devices).where(eq(devices.id, devProject.deviceId)).get();
    if (device) tx.insert(devices).values(device).onConflictDoNothing().run();
  }
  const wanted = { ...devProject, lastIssueNumber: 0, deviceId: deviceId ?? devProject.deviceId };
  tx.insert(projects).values(wanted).run();
  seedCategories(tx, devProject.id, devProject.createdAt);
  return wanted;
}

function findByName(tx: Tx, name: string): ProjectRow | undefined {
  const found = tx.select().from(projects).where(eq(projects.name, name)).all();
  if (found.length > 1) throw new Error(`有 ${found.length} 个名为 ${name} 的项目，不知道该用哪一个`);
  return found[0];
}

/** Returns whether anything changed. */
function replaceDependencies(tx: Tx, issueId: string, wanted: string[]): boolean {
  if (dependenciesOf(tx, issueId).join() === wanted.join()) return false;
  tx.delete(issueDependencies).where(eq(issueDependencies.issueId, issueId)).run();
  if (wanted.length > 0) {
    tx.insert(issueDependencies)
      .values(wanted.map((dependsOnIssueId) => ({ issueId, dependsOnIssueId })))
      .run();
  }
  return true;
}

/** dev's server may be running: read it without migrating or writing anything. */
export function openReadOnly(path: string): Db {
  const client = openDatabaseReadOnly(path);
  // Wait for a lock another process holds for a moment, as when it closes the database, instead of failing.
  client.exec('PRAGMA busy_timeout = 5000');
  return drizzle({ client });
}

function printSync(report: SyncReport): void {
  console.log(`项目 ${report.name}${report.created ? '（在 live 里新建）' : ''}`);
  for (const title of report.added) console.log(`  新增  ${title}`);
  for (const title of report.updated) console.log(`  更新  ${title}`);
  console.log(`  没有变化的 ${report.unchanged} 个`);
  for (const title of report.onlyInLive) console.log(`  只在 live 里（dev 里已经没有，保留）  ${title}`);
}

function runExport(name: string, from: string | undefined, out: string | undefined): void {
  const dev = openReadOnly(from ?? DEFAULT_DEV_DB_PATH);
  const now = new Date();
  const exported = exportProject(dev, name, now.toISOString());
  dev.$client.close();
  const dir = resolve(out ?? join(DEFAULT_EXPORTS_DIR, name.replaceAll('/', '_'), compactTime(now)));
  writeExport(dir, exported);
  console.log(`项目 ${name}：导出了 ${exported.issues.length} 个 Issue`);
  for (const issue of exported.issues) console.log(`  ${issue.id}  ${issue.title}`);
  console.log(dir);
}

function runImportJson(folder: string, to: string | undefined, project: string | undefined): void {
  const exported = readExport(resolve(folder));
  const db = openDatabase(to ?? DEFAULT_DEV_DB_PATH);
  const report = importIssues(db, exported, { now: new Date(), project });
  db.$client.close();
  console.log(`项目 ${report.project}：新增 ${report.added.length} 个 Issue（草稿，在 Backlog）`);
  for (const issue of report.added) console.log(`  新增  ${issue.id}  ${issue.title}`);
  for (const title of report.existing) console.log(`  已经有了（标题和描述都相同），跳过  ${title}`);
}

function main(args: string[]): void {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      from: { type: 'string' }, to: { type: 'string' }, out: { type: 'string' }, 'device-id': { type: 'string' }, 'fresh-data': { type: 'boolean' },
      project: { type: 'string' },
    },
  });
  const [command, name] = positionals;
  if (command === 'export' && name) {
    runExport(name, values.from, values.out);
    return;
  }
  if (command === 'import-json' && name) {
    runImportJson(name, values.to, values.project);
    return;
  }
  if (!values.from || !values.to || !(command === 'import' || (command === 'sync' && name))) {
    throw new Error(
      'usage: dev-to-live.ts import | sync <project name>  --from <dev.sqlite> --to <live.sqlite>\n' +
        '       dev-to-live.ts export <project name> [--from <dev.sqlite>] [--out <folder>]\n' +
        '       dev-to-live.ts import-json <export folder> [--to <db>] [--project <name>]',
    );
  }

  const dev = openReadOnly(values.from);
  const live = openDatabase(values.to);
  if (command === 'import') {
    const report = importAll(dev, live, { deviceId: values['device-id'], freshData: values['fresh-data'] });
    if (report.users.copied.length > 0) console.log(`账号：复制了 ${report.users.copied.join('、')}`);
    else console.log(`账号：live 已经有账号，没有复制 ${report.users.skipped.join('、')}`);
    report.projects.forEach(printSync);
  } else {
    printSync(syncProject(dev, live, name as string));
  }
  dev.$client.close();
  live.$client.close();
}

/** The command line: resolves to the exit code. bin/vibench runs it as `__server-cli dev-to-live` (apps/cli/src/entries.ts). */
export function devToLive(args: string[]): number {
  try {
    main(args);
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (import.meta.main) process.exitCode = devToLive(process.argv.slice(2));
