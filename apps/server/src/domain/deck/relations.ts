import { crdCoordinators } from '@vibench/coordinator';
import type { DeckIssueRef, DeckStartMetadata } from '@vibench/http';
import { and, eq, inArray } from 'drizzle-orm';
import type { WebEvent } from '../../bus.ts';
import type { Tx } from '../../db/client.ts';
import { coordinatorIssues, issues } from '../../db/schema.ts';
import { invalidRequest, notFound } from '../../errors.ts';
import { recordOwnActivity } from '../issues/activities.ts';
import '../issue-subscriptions.ts';

export function coordinatorScope(tx: Tx, id: string) {
  const row = tx.select({ hostTag: crdCoordinators.hostTag, title: crdCoordinators.title })
    .from(crdCoordinators).where(eq(crdCoordinators.id, id)).get();
  if (!row) throw notFound('Coordinator');
  return row;
}

type SelectedIssue = DeckIssueRef & { projectId: string };

/** Resolve once, inside the same transaction as create and say. Never infer links from message text. */
export function deckStartIssues(tx: Tx, projectId: string, issueIds: readonly string[]): SelectedIssue[] {
  if (!issueIds.length) return [];
  if (new Set(issueIds).size !== issueIds.length) throw invalidRequest('不能重复选择同一个 Issue');
  const rows = tx.select({ id: issues.id, projectId: issues.projectId, title: issues.title, number: issues.number })
    .from(issues).where(and(eq(issues.projectId, projectId), inArray(issues.id, [...issueIds]))).all();
  if (rows.length !== issueIds.length) throw invalidRequest('只能选择本项目已有的 Issue');
  const byId = new Map(rows.map(row => [row.id, row]));
  return issueIds.map(id => byId.get(id)!);
}

export function linkDeckIssues(
  tx: Tx, coordinatorId: string, refs: readonly SelectedIssue[], metadata: Omit<DeckStartMetadata, 'issues'>, at: string,
) {
  const { hostTag, title } = coordinatorScope(tx, coordinatorId);
  if (refs.some(ref => ref.projectId !== hostTag)) throw invalidRequest('只能选择本项目已有的 Issue');
  const issueIds = refs.map(ref => ref.id);
  if (issueIds.length) {
    if (tx.select({ id: coordinatorIssues.issueId }).from(coordinatorIssues)
      .where(eq(coordinatorIssues.coordinatorId, coordinatorId)).get())
      throw invalidRequest('开工后不能再添加 Issue');
    const { firstSeq, prefixEnd, userTextStart } = metadata;
    tx.insert(coordinatorIssues).values(issueIds.map((issueId, position) => ({
      coordinatorId, issueId, createdAt: at, position, firstSeq, prefixEnd, userTextStart,
    }))).run();
  }
  return recordActivities(tx, coordinatorId, hostTag, title, issueIds, 'start', at);
}

/** Called once per successful transition, with the package's entry timestamp. */
export function recordDeckLifecycle(tx: Tx, coordinatorId: string, action: 'end' | 'reopen', at: string) {
  const { hostTag, title } = coordinatorScope(tx, coordinatorId);
  const links = tx.select({ id: coordinatorIssues.issueId }).from(coordinatorIssues)
    .where(eq(coordinatorIssues.coordinatorId, coordinatorId)).orderBy(coordinatorIssues.position).all();
  return recordActivities(tx, coordinatorId, hostTag, title, links.map(row => row.id), action, at);
}

function recordActivities(
  tx: Tx, coordinatorId: string, projectId: string, title: string | null, issueIds: string[],
  action: 'start' | 'end' | 'reopen', at: string,
) {
  const events: WebEvent[] = [];
  for (const issueId of issueIds) {
    const data = { coordinatorId, title };
    const activity = action === 'end'
      ? recordOwnActivity(tx, { issueId, kind: 'coordinator_ended', data }, at)
      : recordOwnActivity(tx, { issueId, kind: 'coordinator_started', data: { ...data, reopened: action === 'reopen' } }, at);
    events.push(...activity.webEvents);
  }
  events.push({ type: 'deck.changed', projectId, issueIds, coordinatorId });
  return events;
}
