import type { Category, Issue } from './api/types.ts';
import { matchesIssue } from './issue-numbers.ts';
import { workflowStateNamed, workflowStateOf, type WorkflowType } from './workflow-state.ts';

// The rules of a project's issue list (kb/docs/web/home-and-projects.md「项目内的 Issue 列表」):
// which workflow states are shown, what lights up, what the address says, the numbers and the
// words. The components only draw what is worked out here.

/** The states chosen: a set of the seven types, from which what lights up and what the address says are worked out. */
export type Selection = ReadonlySet<WorkflowType>;
/** The row that is lit: a group, one state, or none (a mix). */
export type Lit = GroupName | WorkflowType | null;
export type GroupName = 'all' | 'common' | 'ended';
export type Sort = 'number' | 'updated';
/** Each state's name as the project's categories have it (what the plates say). */
export type StateNames = Record<WorkflowType, string>;

/** The seven states, in the order the filter lists them. */
export const ALL: Selection = new Set<WorkflowType>([
  'backlog',
  'todo',
  'in_progress',
  'in_review',
  'to_merge',
  'done',
  'cancelled',
]);
export const COMMON: Selection = new Set<WorkflowType>(['backlog', 'todo', 'in_progress', 'in_review', 'to_merge']);
export const ENDED: Selection = new Set<WorkflowType>(['done', 'cancelled']);
const ORDER = [...ALL];

export const GROUPS: { name: GroupName; label: string; members: Selection }[] = [
  { name: 'all', label: '全部', members: ALL },
  { name: 'common', label: '常用', members: COMMON },
  { name: 'ended', label: '已结束', members: ENDED },
];
const GROUP_BY_NAME = { all: ALL, common: COMMON, ended: ENDED } satisfies Record<GroupName, Selection>;

export interface ListParams {
  selection: Selection;
  query: string;
  sort: Sort;
}

const same = (a: Selection, b: Selection) => a.size === b.size && [...a].every((type) => b.has(type));
const isType = (value: string): value is WorkflowType => (ORDER as string[]).includes(value);

/** The names of the seven states in a project (Cancelled is never renamed). */
export function stateNames(categories: readonly Pick<Category, 'id' | 'name' | 'type'>[] = []): StateNames {
  return Object.fromEntries(ORDER.map((type) => [type, workflowStateNamed(type, categories).name])) as StateNames;
}

function selectionFrom(value: string | null): Selection | undefined {
  if (value === null) return undefined;
  if (value === 'all' || value === 'ended' || value === 'common') return GROUP_BY_NAME[value];
  const types = value.split(',').filter(isType);
  return types.length > 0 ? new Set(types) : undefined;
}

/**
 * The list's choices from the page address: `state` (all, ended, a type, or types joined by commas;
 * not there, or nothing in it that is known: 常用), `q` and `sort`. The old `?category=<type>` of the
 * project list's counts still opens: done as 已结束, another type as that state alone; `state` wins.
 */
export function readListParams(search: URLSearchParams): ListParams {
  const legacy = search.get('category');
  const fromCategory = legacy === 'done' ? ENDED : legacy && isType(legacy) ? new Set([legacy]) : undefined;
  return {
    selection: selectionFrom(search.get('state')) ?? fromCategory ?? COMMON,
    query: search.get('q') ?? '',
    sort: search.get('sort') === 'updated' ? 'updated' : 'number',
  };
}

/** `current` with the list's choices written in: a default is left out, and so is the old `category`. */
export function writeListParams(current: URLSearchParams, next: ListParams): URLSearchParams {
  const params = new URLSearchParams(current);
  params.delete('category');
  const lit = litOf(next.selection);
  if (lit === 'common') params.delete('state');
  else
    params.set(
      'state',
      lit === 'all' || lit === 'ended' ? lit : ORDER.filter((type) => next.selection.has(type)).join(','),
    );
  if (next.query === '') params.delete('q');
  else params.set('q', next.query);
  if (next.sort === 'number') params.delete('sort');
  else params.set('sort', next.sort);
  return params;
}

/** The `state` a count of the project list opens: the done category holds the cancelled ones too, so it opens 已结束. */
export function stateParam(categoryType: string): string {
  return categoryType === 'done' ? 'ended' : categoryType;
}

/** The row that is lit: the group the selection equals, else the one state in it, else none. At most one. */
export function litOf(selection: Selection): Lit {
  for (const { name, members } of GROUPS) if (same(selection, members)) return name;
  return selection.size === 1 ? [...selection][0]! : null;
}

export const only = (type: WorkflowType): Selection => new Set([type]);
export const group = (name: GroupName): Selection => GROUP_BY_NAME[name];

/** One state added or taken off, the rest kept; taking off the last one leaves 常用. */
export function toggle(selection: Selection, type: WorkflowType): Selection {
  const next = new Set(selection);
  if (next.has(type)) next.delete(type);
  else next.add(type);
  return next.size === 0 ? COMMON : next;
}

/** How many of the issues matching `query` are in each state. */
export function countStates(
  issues: readonly Issue[],
  categories: readonly Category[],
  query: string,
): Record<WorkflowType, number> {
  const counts = Object.fromEntries(ORDER.map((type) => [type, 0])) as Record<WorkflowType, number>;
  for (const issue of issues) if (matchesIssue(issue, query)) counts[workflowStateOf(issue, categories).type] += 1;
  return counts;
}

export function groupCount(counts: Record<WorkflowType, number>, members: Selection): number {
  return [...members].reduce((sum, type) => sum + counts[type], 0);
}

/** The issues to list: those matching `query` and in the chosen states, in the order asked. */
export function listIssues(
  issues: readonly Issue[],
  categories: readonly Category[],
  { selection, query, sort }: ListParams,
): Issue[] {
  const shown = issues.filter(
    (issue) => matchesIssue(issue, query) && selection.has(workflowStateOf(issue, categories).type),
  );
  return shown.sort((a, b) =>
    sort === 'updated' ? b.revision.localeCompare(a.revision) || b.number - a.number : b.number - a.number,
  );
}

/** The toolbar's count: 显示 16 个，共 51 个 Issue when some are left out, 共 51 个 Issue otherwise; shorter on a phone. */
export function countLine(shown: number, total: number, { short }: { short: boolean }): string {
  if (short) return shown === total ? `共 ${total}` : `显示 ${shown}，共 ${total}`;
  return shown === total ? `共 ${total} 个 Issue` : `显示 ${shown} 个，共 ${total} 个 Issue`;
}

/** What the phone's 筛选 button says: the lit row's name, or how many states a mix has. */
export function filterLabel(selection: Selection, categories: readonly Category[] = []): string {
  const lit = litOf(selection);
  if (lit === null) return `${selection.size} 种状态`;
  const named = GROUPS.find(({ name }) => name === lit);
  return named ? named.label : stateNames(categories)[lit as WorkflowType];
}

export type EmptyAction = 'all' | 'clear-search';

/**
 * What an empty list says and offers: what is in the way (the filter, the search, or nothing at all
 * because the project has no issue), and where the hidden states have matches, how to see them.
 * `hiddenMatches` is how many issues matching the search are in the states not chosen.
 */
export function emptyLine({
  query,
  selection,
  hiddenMatches,
  categories,
}: {
  query: string;
  selection: Selection;
  hiddenMatches: number;
  categories: readonly Category[];
}): { text: string; actions: EmptyAction[] } {
  if (query === '' && hiddenMatches === 0)
    return { text: '还没有 Issue。新建一个，把要 Agent 做的事写进描述，可以先存为草稿，也可以直接启动。', actions: [] };
  if (hiddenMatches === 0) return { text: `没有匹配「${query}」的 Issue。`, actions: ['clear-search'] };
  const lit = litOf(selection);
  const chosen = lit === null ? '选中的状态' : filterLabel(selection, categories);
  const rest = new Set(ORDER.filter((type) => !selection.has(type)));
  const left = GROUPS.find(({ members }) => same(rest, members));
  const hidden = left ? `${left.label}的` : '其余的';
  const none = query === '' ? ' Issue' : `匹配「${query}」的 Issue`;
  return {
    text: `${chosen}里没有${none}，${hidden}里有 ${hiddenMatches} 个。`,
    actions: query === '' ? ['all'] : ['all', 'clear-search'],
  };
}
