import { isBlank } from './forms.ts';
import { editableDraft } from './workflow-state.ts';
import type { Category, Issue } from './api/types.ts';

export function boardColumns(categories: Category[]): Category[] {
  return categories.filter(category => category.type !== 'done').sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
}

export function groupByColumn(issues: Issue[], columns: Category[]): Map<string, Issue[]> {
  const grouped = new Map(columns.map(column => [column.id, [] as Issue[]]));
  for (const issue of issues) grouped.get(issue.board.categoryId)?.push(issue);
  return grouped;
}

/** The issue in another column while its move is on the way: the column it is shown in, until the cache has the answer. */
export function placedIn(issue: Issue, categoryId: string): Issue {
  return { ...issue, board: { categoryId } };
}

export function canDrag(issue: Issue): boolean {
  return editableDraft(issue);
}

export function dropAction(issue: Issue, category: Category): 'move' | 'start' | null {
  if (!canDrag(issue) || issue.board.categoryId === category.id || issue.projectId !== category.projectId) return null;
  if (category.type === 'backlog' || category.type === 'todo') return 'move';
  return category.type === 'in_progress' && !isBlank(issue.description) ? 'start' : null;
}

/** The fixed types every project's categories have, in their order: behaviour goes by these, never by a name. */
export const CATEGORY_TYPES = ['backlog', 'todo', 'in_progress', 'in_review', 'to_merge', 'done'] as const;
export type KnownCategoryType = (typeof CATEGORY_TYPES)[number];
