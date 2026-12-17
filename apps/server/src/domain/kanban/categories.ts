import { typesAllowedFor } from './allowed.ts';
import { runOf } from '../issue-sessions/runs.ts';
import type { ProjectCategoryCount } from '@vibench/http';
import { issueChanged } from '../issues/changes.ts';
import { and, asc, count, eq } from 'drizzle-orm';
import type { WebEvent } from '../../bus.ts';
import type { Tx } from '../../db/client.ts';
import { categories, kanbanPlacements, type CategoryType } from '../../db/schema.ts';
import { AppError } from '../../errors.ts';
import { newId } from '../../ids.ts';
import { requireProject } from '../queries.ts';

/**
 * Seeds only. Once written, the project's rows are the source of truth. kb/docs/glossary.md lists
 * these and the pairs of typesAllowedFor: a change to either goes there in the same commit.
 */
export const DEFAULT_CATEGORIES = [
  { name: 'Backlog', type: 'backlog', description: '还没决定什么时候做。' },
  { name: 'To Do', type: 'todo', description: '决定要做，等着启动。' },
  { name: 'In Progress', type: 'in_progress', description: '已经启动，Agent 在工作或在等你。' },
  { name: 'In Review', type: 'in_review', description: '验证结论等你确认。' },
  { name: 'To Merge', type: 'to_merge', description: '等着合回目标分支。' },
  { name: 'Done', type: 'done', description: '确认通过。' },
] as const;

export function seedCategories(tx: Tx, projectId: string, timestamp: string): void {
  tx.insert(categories).values(DEFAULT_CATEGORIES.map((category, position) => ({
    ...category, id: newId('cat'), projectId, position, createdAt: timestamp, updatedAt: timestamp,
  }))).run();
}

export function listCategories(tx: Tx, projectId: string) {
  requireProject(tx, projectId);
  return tx.select({ id: categories.id, projectId: categories.projectId, name: categories.name, type: categories.type,
    description: categories.description, position: categories.position }).from(categories)
    .where(eq(categories.projectId, projectId)).orderBy(asc(categories.position), asc(categories.id)).all();
}

export function firstCategoryOfType(tx: Tx, projectId: string, type: CategoryType) {
  const category = tx.select().from(categories).where(and(eq(categories.projectId, projectId), eq(categories.type, type)))
    .orderBy(asc(categories.position), asc(categories.id)).limit(1).get();
  if (!category) throw new Error(`Project ${projectId} has no ${type} category`);
  return category;
}

export function requireCategory(tx: Tx, projectId: string, categoryId: string) {
  const category = tx.select().from(categories).where(eq(categories.id, categoryId)).get();
  if (!category || category.projectId !== projectId) throw new AppError(400, 'invalid_request', '类别不存在或不属于这个项目');
  return category;
}

export function categoryCounts(tx: Tx) {
  const counts = tx
    .select({
      projectId: categories.projectId,
      categoryId: categories.id,
      type: categories.type,
      name: categories.name,
      position: categories.position,
      count: count(kanbanPlacements.issueId),
    })
    .from(categories)
    .leftJoin(kanbanPlacements, eq(kanbanPlacements.categoryId, categories.id))
    .groupBy(categories.id)
    .orderBy(asc(categories.position), asc(categories.id))
    .all();
  const byProject = new Map<string, ProjectCategoryCount[]>();
  for (const { projectId, ...category } of counts) byProject.set(projectId, [...(byProject.get(projectId) ?? []), category]);
  return byProject;
}

export function placementOf(tx: Tx, issueId: string) {
  return tx.select().from(kanbanPlacements).where(eq(kanbanPlacements.issueId, issueId)).get()!;
}

export function placeCard(tx: Tx, issueId: string, categoryId: string, updatedAt: string, previousCategoryId: string | null = null) {
  tx.update(kanbanPlacements).set({ categoryId, previousCategoryId, updatedAt }).where(eq(kanbanPlacements.issueId, issueId)).run();
}

export function moveCard(tx: Tx, issueId: string, categoryId: string, timestamp: string): {
  action: 'none' | 'move' | 'start';
  events: WebEvent[];
} {
  const issue = runOf(tx, issueId);
  const category = requireCategory(tx, issue.projectId, categoryId);
  if (placementOf(tx, issueId).categoryId === categoryId) return { events: [], action: 'none' };
  if (issue.status !== 'draft')
    throw new AppError(409, 'issue_not_movable', '已启动的 Issue 不能换列；In Review、To Merge 和 Done 由系统决定');
  if (category.type === 'in_progress') return { events: [], action: 'start' };
  if (category.type !== 'backlog' && category.type !== 'todo')
    throw new AppError(409, 'issue_not_movable', 'In Review、To Merge 和 Done 由系统决定，草稿不能移入');
  if (!typesAllowedFor(issue.state, issue.status, issue.toMergeAt !== null).includes(category.type))
    throw new AppError(409, 'issue_not_movable', 'Issue 已关闭，重新打开后才能换列');
  placeCard(tx, issueId, categoryId, timestamp);
  return { action: 'move', events: issueChanged(tx, issueId, timestamp, 'touched') };
}
