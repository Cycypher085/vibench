import { describe, expect, it } from 'vitest';
import {
  ALL,
  COMMON,
  countLine,
  countStates,
  emptyLine,
  ENDED,
  filterLabel,
  group,
  groupCount,
  listIssues,
  litOf,
  only,
  readListParams,
  stateParam,
  toggle,
  writeListParams,
  type Selection,
} from '../src/lib/issue-list.ts';
import type { WorkflowType } from '../src/lib/workflow-state.ts';
import { ago, defaultCategories, issue } from '../src/storybook/fixtures.ts';

const categories = defaultCategories();
const params = (query = '') => new URLSearchParams(query);
const set = (...types: WorkflowType[]): Selection => new Set(types);
const sameSet = (a: Selection, b: Selection) => [...a].sort().join() === [...b].sort().join();

/** One issue in each workflow state, numbers 1–7 in the order of ALL. */
const everyState = [
  issue({ id: 'i1', number: 1, title: '整理需求', run: { status: 'draft', session: null } }),
  issue({ id: 'i2', number: 2, title: '实现分页', run: { status: 'draft', session: null }, board: { categoryId: 'cat_prj_shop_todo' } }),
  issue({ id: 'i3', number: 3, title: '登录接口', run: { status: 'running' } }),
  issue({ id: 'i4', number: 4, title: '验证 Login 页面', run: { status: 'pending_acceptance' } }),
  issue({ id: 'i5', number: 5, title: '合并分支', run: { status: 'pending_merge' } }),
  issue({ id: 'i6', number: 6, title: '完成的任务', run: { status: 'done' } }),
  issue({ id: 'i7', number: 7, title: '放弃的任务', run: { status: 'cancelled' } }),
];

describe('三组七项', () => {
  it('常用是前五项，已结束是 Done 和 Cancelled，全部是七项', () => {
    expect([...COMMON]).toEqual(['backlog', 'todo', 'in_progress', 'in_review', 'to_merge']);
    expect([...ENDED]).toEqual(['done', 'cancelled']);
    expect([...ALL]).toEqual([...COMMON, ...ENDED]);
  });
});

describe('地址和选择', () => {
  it('没有参数：常用，不搜索，按编号', () => {
    const read = readListParams(params());
    expect(sameSet(read.selection, COMMON)).toBe(true);
    expect(read.query).toBe('');
    expect(read.sort).toBe('number');
  });
  it('listIssues 默认不含 Done 和 Cancelled', () => {
    const { selection, query, sort } = readListParams(params());
    const shown = listIssues(everyState, categories, { selection, query, sort });
    expect(shown.map((item) => item.number)).toEqual([5, 4, 3, 2, 1]);
  });
  it('点一项只看它，点常用回到前五项', () => {
    expect(litOf(only('in_progress'))).toBe('in_progress');
    expect(litOf(group('common'))).toBe('common');
    expect(sameSet(group('common'), COMMON)).toBe(true);
    expect(litOf(group('ended'))).toBe('ended');
    expect(litOf(group('all'))).toBe('all');
  });
  it('组合时没有亮的行；去掉最后一项回到常用', () => {
    expect(litOf(toggle(only('in_progress'), 'in_review'))).toBeNull();
    expect(sameSet(toggle(only('in_progress'), 'in_progress'), COMMON)).toBe(true);
  });
  it('toggle 加上、去掉一项，不动其他已选的', () => {
    const both = toggle(only('in_progress'), 'in_review');
    expect([...both].sort()).toEqual(['in_progress', 'in_review']);
    expect([...toggle(both, 'in_progress')]).toEqual(['in_review']);
  });
  it('常用加一项不亮', () => {
    expect(litOf(new Set([...COMMON, 'done']))).toBeNull();
  });
  it('旧链接 ?category=：done 是已结束，其余五个类型只看它', () => {
    expect(litOf(readListParams(params('category=done')).selection)).toBe('ended');
    expect(litOf(readListParams(params('category=in_review')).selection)).toBe('in_review');
    expect(litOf(readListParams(params('category=to_merge')).selection)).toBe('to_merge');
  });
  it('同时有 state 时以 state 为准；不认识的值丢掉，丢完为空是常用', () => {
    expect(litOf(readListParams(params('state=all&category=done')).selection)).toBe('all');
    expect(litOf(readListParams(params('state=bogus')).selection)).toBe('common');
    expect(litOf(readListParams(params('state=bogus,done')).selection)).toBe('done');
    expect(litOf(readListParams(params('category=bogus')).selection)).toBe('common');
  });
  it('地址里的写法：all、ended、单项、组合', () => {
    expect(litOf(readListParams(params('state=all')).selection)).toBe('all');
    expect(litOf(readListParams(params('state=ended')).selection)).toBe('ended');
    expect(litOf(readListParams(params('state=in_progress')).selection)).toBe('in_progress');
    expect(litOf(readListParams(params('state=in_review,in_progress')).selection)).toBeNull();
  });
  it('搜索词原样读出，排序只认 updated', () => {
    expect(readListParams(params('q=herdr%20终端')).query).toBe('herdr 终端');
    expect(readListParams(params('sort=updated')).sort).toBe('updated');
    expect(readListParams(params('sort=bogus')).sort).toBe('number');
  });

  it('写回：默认值删掉键，并删掉旧的 category', () => {
    const next = writeListParams(params('category=done&state=all&q=x&sort=updated&other=1'), {
      selection: COMMON,
      query: '',
      sort: 'number',
    });
    expect(next.toString()).toBe('other=1');
  });
  it('写回：组合按固定顺序写，用逗号连起来', () => {
    const next = writeListParams(params(), { selection: set('in_review', 'in_progress'), query: '', sort: 'number' });
    expect(next.get('state')).toBe('in_progress,in_review');
  });
  it('写回：组写成 all、ended，单项写类型，搜索和排序照写', () => {
    const write = (selection: Selection) =>
      writeListParams(params(), { selection, query: '', sort: 'number' }).get('state');
    expect(write(group('all'))).toBe('all');
    expect(write(group('ended'))).toBe('ended');
    expect(write(only('to_merge'))).toBe('to_merge');
    const next = writeListParams(params(), { selection: COMMON, query: '#12', sort: 'updated' });
    expect(next.get('q')).toBe('#12');
    expect(next.get('sort')).toBe('updated');
  });
  it('每种选择写了再读回来相等', () => {
    const selections = [
      COMMON,
      ALL,
      ENDED,
      ...[...ALL].map(only),
      set('in_progress', 'in_review'),
      set('backlog', 'done'),
      new Set([...COMMON, 'done' as const]),
    ];
    for (const selection of selections) {
      const read = readListParams(writeListParams(params(), { selection, query: '', sort: 'number' }));
      expect(sameSet(read.selection, selection)).toBe(true);
    }
  });
  it('项目列表的数字链接：done 类别是已结束，其余是类型本身', () => {
    expect(stateParam('done')).toBe('ended');
    expect(stateParam('in_review')).toBe('in_review');
  });
});

describe('搜索和数量', () => {
  it('没有搜索词时数每种状态的 Issue', () => {
    const counts = countStates(everyState, categories, '');
    for (const type of [...ALL]) expect(counts[type]).toBe(1);
    expect(groupCount(counts, COMMON)).toBe(5);
    expect(groupCount(counts, ENDED)).toBe(2);
    expect(groupCount(counts, ALL)).toBe(7);
  });
  it('有搜索词时只算匹配的：标题不分大小写，#编号精确', () => {
    const byTitle = countStates(everyState, categories, 'login');
    expect(byTitle.in_review).toBe(1);
    expect(byTitle.in_progress).toBe(0);
    expect(groupCount(byTitle, ALL)).toBe(1);
    const byNumber = countStates(everyState, categories, '#3');
    expect(byNumber.in_progress).toBe(1);
    expect(groupCount(byNumber, ALL)).toBe(1);
    expect(groupCount(countStates(everyState, categories, '1'), ALL)).toBe(1);
  });
  it('已启动的草稿之外，To Do 草稿算 To Do，到合并中的算 To Merge', () => {
    const counts = countStates(everyState, categories, '');
    expect(counts.todo).toBe(1);
    expect(counts.backlog).toBe(1);
    expect(counts.to_merge).toBe(1);
  });
});

describe('排序', () => {
  const stirred = [
    issue({ id: 'a', number: 1, updatedAt: ago(10), run: { status: 'running' } }),
    issue({ id: 'b', number: 2, updatedAt: ago(500), run: { status: 'running' } }),
    issue({ id: 'c', number: 3, updatedAt: ago(500), run: { status: 'running' } }),
    issue({ id: 'd', number: 4, updatedAt: ago(100), run: { status: 'running' } }),
  ];
  const ids = (sort: 'number' | 'updated') =>
    listIssues(stirred, categories, { selection: ALL, query: '', sort }).map((item) => item.id);
  it('默认按编号倒序', () => {
    expect(ids('number')).toEqual(['d', 'c', 'b', 'a']);
  });
  it('最近动过：updatedAt 倒序，相同按编号倒序', () => {
    expect(ids('updated')).toEqual(['a', 'd', 'c', 'b']);
  });
  it('先按搜索、再按选择过滤', () => {
    const shown = listIssues(everyState, categories, { selection: ALL, query: 'login', sort: 'number' });
    expect(shown.map((item) => item.number)).toEqual([4]);
    const hidden = listIssues(everyState, categories, { selection: COMMON, query: '任务', sort: 'number' });
    expect(hidden).toEqual([]);
  });
});

describe('说法', () => {
  it('工具行的数量：长的和手机上短的，各有筛掉和没筛掉两种', () => {
    expect(countLine(16, 51, { short: false })).toBe('显示 16 个，共 51 个 Issue');
    expect(countLine(51, 51, { short: false })).toBe('共 51 个 Issue');
    expect(countLine(16, 51, { short: true })).toBe('显示 16，共 51');
    expect(countLine(51, 51, { short: true })).toBe('共 51');
  });
  it('筛选按钮的字：三组、单项、组合', () => {
    expect(filterLabel(COMMON)).toBe('常用');
    expect(filterLabel(ALL)).toBe('全部');
    expect(filterLabel(ENDED)).toBe('已结束');
    expect(filterLabel(only('in_progress'))).toBe('In Progress');
    expect(filterLabel(only('cancelled'))).toBe('Cancelled');
    expect(filterLabel(set('in_progress', 'in_review'))).toBe('2 种状态');
  });
  it('筛选里的状态名跟项目的类别名走（和状态牌一致），Cancelled 不能改名', () => {
    const renamed = categories.map((c) => (c.type === 'in_review' ? { ...c, name: '待验收' } : c));
    expect(filterLabel(only('in_review'), renamed)).toBe('待验收');
    expect(filterLabel(only('cancelled'), renamed)).toBe('Cancelled');
    expect(filterLabel(only('in_progress'), renamed)).toBe('In Progress');
  });
  it('空状态：被筛选挡住，隐藏的状态里有', () => {
    expect(emptyLine({ query: '', selection: COMMON, hiddenMatches: 35, categories: [] })).toEqual({
      text: '常用里没有 Issue，已结束的里有 35 个。',
      actions: ['all'],
    });
  });
  it('空状态：有搜索词，隐藏的状态里有匹配', () => {
    expect(emptyLine({ query: 'herdr 终端', selection: COMMON, hiddenMatches: 2, categories: [] })).toEqual({
      text: '常用里没有匹配「herdr 终端」的 Issue，已结束的里有 2 个。',
      actions: ['all', 'clear-search'],
    });
  });
  it('空状态：有搜索词，哪里都没有匹配', () => {
    expect(emptyLine({ query: 'herdr 终端', selection: COMMON, hiddenMatches: 0, categories: [] })).toEqual({
      text: '没有匹配「herdr 终端」的 Issue。',
      actions: ['clear-search'],
    });
    expect(emptyLine({ query: 'x', selection: ALL, hiddenMatches: 0, categories: [] }).actions).toEqual([
      'clear-search',
    ]);
  });
  it('空状态：项目还没有 Issue，是原来那句话', () => {
    expect(emptyLine({ query: '', selection: COMMON, hiddenMatches: 0, categories: [] })).toEqual({
      text: '还没有 Issue。新建一个，把要 Agent 做的事写进描述，可以先存为草稿，也可以直接启动。',
      actions: [],
    });
  });
  it('空状态：常用以外的选择，按亮着的那一行或「选中的状态」称呼', () => {
    expect(emptyLine({ query: '', selection: only('in_progress'), hiddenMatches: 4, categories: [] }).text).toBe(
      'In Progress里没有 Issue，其余的里有 4 个。',
    );
    expect(emptyLine({ query: '', selection: ENDED, hiddenMatches: 3, categories: [] }).text).toBe(
      '已结束里没有 Issue，常用的里有 3 个。',
    );
    expect(
      emptyLine({ query: '', selection: set('in_progress', 'in_review'), hiddenMatches: 3, categories: [] }).text,
    ).toBe('选中的状态里没有 Issue，其余的里有 3 个。');
  });
});
