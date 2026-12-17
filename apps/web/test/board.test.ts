import { describe, expect, it } from 'vitest';
import { boardColumns, CATEGORY_TYPES, canDrag, dropAction, groupByColumn, placedIn } from '../src/lib/board.ts';
import { defaultCategories, issue, PROJECT_ID } from '../src/storybook/fixtures.ts';
import { withChanges } from '../src/storybook/issue-changes.ts';

describe('看板行为', () => {
  const categories = defaultCategories(PROJECT_ID);
  it('按 position 排列，隐藏所有 done 类型，Done 卡片不进入分组', () => {
    const columns = boardColumns([...categories].reverse());
    expect(columns.map(c => c.type)).toEqual(['backlog', 'todo', 'in_progress', 'in_review', 'to_merge']);
    const draft = issue({ run: { status: 'draft', session: null } });
    const done = issue({ id: 'iss_done', run: { status: 'done' } });
    // Merging (running with the marker) stays in To Merge, as waiting to be merged does.
    const waiting = issue({ id: 'iss_wait', run: { status: 'pending_merge', toMergeAt: '2026-11-09T08:00:00.000Z' } });
    const merging = issue({ id: 'iss_merging', run: { status: 'running', toMergeAt: '2026-11-09T08:00:00.000Z' } });
    const grouped = groupByColumn([draft, done, waiting, merging], columns);
    expect(grouped.get(columns[0]!.id)).toEqual([draft]);
    expect(grouped.get(columns.find(c => c.type === 'to_merge')!.id)).toEqual([waiting, merging]);
    expect([...grouped.values()].flat()).not.toContain(done);
  });
  it('只有草稿可以拖，类型决定动作，重命名不影响', () => {
    const draft = issue({ run: { status: 'draft', session: null } });
    for (const category of categories) {
      expect(dropAction(draft, { ...category, name: '重命名' })).toBe(category.type === 'backlog' ? null : category.type === 'todo' ? 'move' : category.type === 'in_progress' ? 'start' : null);
    }
    expect(dropAction(draft, { ...categories[1]!, projectId: 'other' })).toBeNull();
    for (const status of ['waiting', 'running', 'needs_attention', 'error', 'pending_acceptance', 'done', 'cancelled']) {
      const started = issue({ run: { status } });
      expect(canDrag(started)).toBe(false);
      expect(dropAction(started, categories[1]!)).toBeNull();
    }
    expect(canDrag(draft)).toBe(true);
    expect(dropAction(withChanges(draft, { board: { categoryId: categories[1]!.id } }), categories[0]!)).toBe('move');
  });
  it('移动还在路上时，卡片显示在目标列', () => {
    const columns = boardColumns(categories);
    const draft = issue({ run: { status: 'draft', session: null } });
    const moving = placedIn(draft, columns[1]!.id);
    const grouped = groupByColumn([moving], columns);
    expect(grouped.get(columns[1]!.id)).toEqual([moving]);
    expect(grouped.get(columns[0]!.id)).toEqual([]);
  });
  it('To Merge 是 In Review 和 Done 之间的一列，卡片不能拖进去', () => {
    const toMerge = { id: 'cat_to_merge', projectId: PROJECT_ID, name: 'To Merge', type: 'to_merge', description: '等着合回目标分支。', position: 4 };
    const merging = [
      ...categories.filter(c => c.type !== 'done' && c.type !== 'to_merge'),
      toMerge,
      { ...categories.find(c => c.type === 'done')!, position: 5 },
    ];
    expect(boardColumns(merging).map(c => c.type)).toEqual(['backlog', 'todo', 'in_progress', 'in_review', 'to_merge']);
    expect(dropAction(issue({ run: { status: 'draft', session: null } }), toMerge)).toBeNull();
    expect(dropAction(issue({ run: { status: 'pending_merge' } }), toMerge)).toBeNull();
  });
});

describe('类别类型', () => {
  it('六种类型按顺序（To Merge 在 In Review 和 Done 之间）', () => {
    expect(CATEGORY_TYPES).toEqual(['backlog', 'todo', 'in_progress', 'in_review', 'to_merge', 'done']);
  });
});
