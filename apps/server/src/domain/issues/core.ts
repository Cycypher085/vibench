import type { ActivityDataByKind, IssueStateActor } from '@vibench/http';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { recordOwnActivity } from './activities.ts';
import type { Tx } from '../../db/client.ts';
import { issueDependencies, issues, projects, type IssueState } from '../../db/schema.ts';
import { issueChanged } from './changes.ts';
import { AppError, notFound } from '../../errors.ts';

type IssueRow = typeof issues.$inferSelect;

export function createIssue(tx: Tx, row: typeof issues.$inferInsert) {
  tx.insert(issues).values(row).run();
  return issueChanged(tx, row.id, row.createdAt, 'created');
}

export function updateIssueText(tx: Tx, id: string, title?: string, description?: string) {
  if (title !== undefined || description !== undefined)
    tx.update(issues).set({ title, description }).where(eq(issues.id, id)).run();
}

export function updatePlanned(tx: Tx, id: string, planned: boolean, timestamp: string) {
  tx.update(issues).set({ planned }).where(eq(issues.id, id)).run();
  return issueChanged(tx, id, timestamp, 'planned');
}

export type AdmissionCheck = (tx: Tx, issueId: string) => boolean;

function changeState(tx: Tx, id: string, state: IssueState, timestamp: string, deferView: boolean, isAdmitting?: AdmissionCheck) {
  const from = requireIssue(tx, id).state;
  if (from === state) return;
  if (from === 'open' && isAdmitting?.(tx, id))
    throw new AppError(409, 'issue_admission_in_progress', '排队的请求正在启动，请稍后重新读取 Issue 再试');
  tx.update(issues)
    .set({ state, endedAt: state === 'open' ? null : timestamp })
    .where(eq(issues.id, id))
    .run();
  return { kind: 'state' as const, from, to: state, deferView };
}

export function closeIssue(
  tx: Tx,
  id: string,
  state: Exclude<IssueState, 'open'>,
  timestamp: string,
  options: { by: IssueStateActor; isAdmitting: AdmissionCheck; deferView?: false; data?: never } | {
    by?: never;
    data?: ActivityDataByKind['accepted'];
    deferView?: boolean;
    isAdmitting?: AdmissionCheck;
  } = {},
) {
  const change = changeState(tx, id, state, timestamp, options.deferView ?? false, options.isAdmitting);
  if (!change) return { id: undefined, webEvents: [] };
  // Subscribers can append activities at the same timestamp. Insert and push in the same order.
  const activity = options.by
    ? recordOwnActivity(tx, { issueId: id, kind: 'state_changed', data: { from: change.from, to: state, by: options.by } }, timestamp)
    : state === 'done'
      ? recordOwnActivity(tx, { issueId: id, kind: 'accepted', data: options.data ?? {} }, timestamp)
      : recordOwnActivity(tx, { issueId: id, kind: 'cancelled', data: {} }, timestamp);
  return { id: activity.id, webEvents: [...activity.webEvents, ...issueChanged(tx, id, timestamp, change)] };
}

export function reopenIssue(tx: Tx, id: string, timestamp: string, options: { deferView?: boolean; by?: IssueStateActor } = {}) {
  const change = changeState(tx, id, 'open', timestamp, options.deferView ?? false);
  if (!change) return { id: undefined, webEvents: [] };
  const activity = options.by
    ? recordOwnActivity(tx, { issueId: id, kind: 'state_changed', data: { from: change.from, to: 'open', by: options.by } }, timestamp)
    : recordOwnActivity(tx, { issueId: id, kind: 'reopened', data: {} }, timestamp);
  return { id: activity.id, webEvents: [...activity.webEvents, ...issueChanged(tx, id, timestamp, change)] };
}

export function requireIssue(tx: Tx, issueId: string): IssueRow {
  const issue = tx.select().from(issues).where(eq(issues.id, issueId)).get();
  if (!issue) throw notFound('Issue');
  return issue;
}

export function dependenciesOf(tx: Tx, issueId: string): string[] {
  return tx
    .select({ id: issueDependencies.dependsOnIssueId })
    .from(issueDependencies)
    .where(eq(issueDependencies.issueId, issueId))
    .orderBy(issueDependencies.dependsOnIssueId)
    .all()
    .map((row) => row.id);
}

/** Allocate in the transaction that inserts the issue: deleted numbers are never reused. */
export function nextIssueNumber(tx: Tx, projectId: string): number {
  return tx.update(projects)
    .set({ lastIssueNumber: sql`${projects.lastIssueNumber} + 1` })
    .where(eq(projects.id, projectId))
    .returning({ number: projects.lastIssueNumber }).get()!.number;
}

export function issueByNumber(tx: Tx, projectId: string, number: number): IssueRow | undefined {
  return tx.select().from(issues).where(and(eq(issues.projectId, projectId), eq(issues.number, number))).get();
}

export function dependencySnapshots(tx: Tx, ids: string[]) {
  return ids.length
    ? tx
        .select({ id: issues.id, number: issues.number, title: issues.title })
        .from(issues)
        .where(inArray(issues.id, ids))
        .orderBy(issues.id)
        .all()
    : [];
}

export function replaceDependencies(tx: Tx, issueId: string, projectId: string, dependsOn: string[]): void {
  const wanted = [...new Set(dependsOn)];
  checkDependencies(tx, issueId, projectId, wanted);
  tx.delete(issueDependencies).where(eq(issueDependencies.issueId, issueId)).run();
  if (wanted.length === 0) return;
  tx.insert(issueDependencies)
    .values(wanted.map((dependsOnIssueId) => ({ issueId, dependsOnIssueId })))
    .run();
}

function checkDependencies(tx: Tx, issueId: string, projectId: string, dependsOn: string[]): void {
  if (dependsOn.length === 0) return;
  const found = tx.select({ projectId: issues.projectId }).from(issues).where(inArray(issues.id, dependsOn)).all();
  const valid = found.filter((issue) => issue.projectId === projectId);
  if (valid.length !== dependsOn.length) {
    throw new AppError(400, 'invalid_dependency', '只能依赖同一个项目下已有的 Issue');
  }
  if (dependsOn.some((id) => reaches(tx, id, issueId))) {
    throw new AppError(400, 'dependency_cycle', '依赖不允许形成环');
  }
}

/** True when `from` is `target` or depends on it, directly or through other issues. */
function reaches(tx: Tx, from: string, target: string): boolean {
  const seen = new Set<string>();
  const queue = [from];
  for (let current = queue.pop(); current !== undefined; current = queue.pop()) {
    if (current === target) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    queue.push(...dependenciesOf(tx, current));
  }
  return false;
}
