import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { Issue, WorkbenchCard } from '../src/lib/api/types.ts';
import { newAttentions } from '../src/lib/attention.ts';
import { canDrag, dropAction, groupByColumn, boardColumns } from '../src/lib/board.ts';
import { homeReadouts, lastStir } from '../src/lib/home.ts';
import { briefTime, infoTime, briefWorkspace } from '../src/lib/issue-brief.ts';
import { headerActions, headerState } from '../src/lib/issue-header.ts';
import { countStates, listIssues, ENDED } from '../src/lib/issue-list.ts';
import { availableActions, deleteState } from '../src/lib/session-state.ts';
import { lingering, tabOf } from '../src/lib/workbench.ts';
import { acceptLabel, mergeOutcome, confirmWords, displayStatus, workflowOptions, workflowStateOf } from '../src/lib/workflow-state.ts';
import { defaultCategories, issue, PROJECT_ID, session } from '../src/storybook/fixtures.ts';

const categories = defaultCategories(PROJECT_ID);
const matrix: { state: Issue['state']; status: string | null; shown: string; category: string; tab: string }[] =
  JSON.parse(readFileSync(new URL('../../server/test/fixtures/deck-issue-matrix.json', import.meta.url), 'utf8'));
const date = new Date(2026, 11, 13, 12);
const now = date.getTime();
const closed = date.toISOString();
const before = new Date(now - 86400000).toISOString();
const card = (issue: Issue): WorkbenchCard => ({
  issue,
  glance: { category: { type: 'done', name: 'Done' }, dependencies: [] },
});

it.each(matrix)(
  'Server 同表 $state × $status（null 补草稿）显示、列、Tab、筛选和操作',
  ({ state, status, shown, category, tab }) => {
    const editable = (!status || status === 'draft') && state === 'open';
    const active = tab === 'working';
    const row = issue({
      state,
      endedAt: state === 'open' ? null : closed,
      board: { categoryId: categories.find((c) => c.type === category)!.id },
      run: { status: status ?? 'draft', session: active ? session() : null, endedAt: null },
    });
    expect(displayStatus(row)).toBe(shown);
    expect(workflowStateOf(row, categories).type).toBe(shown === 'cancelled' ? shown : category);
    expect(tabOf(row, now)).toBe(tab);
    expect([...groupByColumn([row], boardColumns(categories)).values()].flat()).toHaveLength(tab === 'ended' ? 0 : 1);
    expect(listIssues([row], categories, { selection: ENDED, sort: 'updated', query: '#' + row.number })).toHaveLength(
      tab === 'ended' ? 1 : 0,
    );
    expect(canDrag(row)).toBe(editable);
    expect(availableActions(row).start).toBe(editable);
    expect(headerActions(row, categories).shown).toEqual(editable ? ['edit', 'start'] : active ? [] : ['reopen']);
    const actions = workflowOptions(row, categories).flatMap((o) => o.action ?? []);
    expect(actions).toEqual(
      editable ? ['move_todo', 'start', 'accept', 'cancel'] : active ? ['accept', 'cancel'] : ['reopen'],
    );
    expect(briefTime(row, now).kind).toBe(active ? 'updated' : tab === 'ended' ? 'ended' : 'created');
    if (!active) expect(headerState(row, now)?.kind).toBe(tab === 'ended' ? 'ended' : 'draft');
    if (tab === 'ended') expect(infoTime(row, now).leadAt).toBe(closed);
  },
);

it('U1、U2 撤启动回草稿、U11 改关法，以 Issue 时间算跨日、14 天边界和排序', () => {
  const a = issue({
    id: 'a',
    state: 'dropped',
    revision: before,
    endedAt: closed,
    run: { status: 'draft', session: null, endedAt: null },
  });
  const b = issue({
    id: 'b',
    state: 'done',
    revision: closed,
    endedAt: closed,
    run: { status: 'cancelled', session: null, endedAt: before },
  });
  expect(homeReadouts([card(a), card(b)], [], date)).toMatchObject({ endedToday: 2, cancelledToday: 1 });
  expect(homeReadouts([card(a)], [], new Date(2026, 11, 14))).toMatchObject({ endedToday: 0, cancelledToday: 0 });
  expect(lastStir(card(a))).toBe(now);
  expect(headerState(b, now)).toMatchObject({ kind: 'ended', outcome: 'done', day: '今天' });
  expect(lingering('a', 'hold', card(a), now, true)).toBe('已取消');
  expect(tabOf(b, now + 14 * 86400000)).toBe('ended');
  expect(tabOf(b, now + 14 * 86400000 + 1)).toBeUndefined();
  expect(countStates([a, b], categories, '')).toMatchObject({ done: 1, cancelled: 1 });
  expect(listIssues([a, b], categories, { selection: ENDED, query: '', sort: 'updated' })).toEqual([b, a]);
  expect(dropAction(a, categories[1]!)).toBeNull();
  const open = { ...a, state: 'open', endedAt: null, board: { categoryId: categories[0]!.id } };
  expect(dropAction(open, categories[1]!)).toBe('move');
  expect(dropAction(open, categories[2]!)).toBe('start');
  expect(dropAction({ ...open, description: '' }, categories[2]!)).toBeNull();
});

it('U2 撤队还原、U3–U9 保留关注与占用，U1、U10 不制造提醒', () => {
  for (const status of [
    'running',
    'pending_acceptance',
    'pending_merge',
    'error',
    'usage_limited',
    'draft',
    'done',
    'cancelled',
  ]) {
    const active = !['draft', 'done', 'cancelled'].includes(status);
    const row = issue({
      state: status === 'done' ? 'open' : 'dropped',
      run: { status, attention: { reason: 'turn_end', since: closed, note: null, reportId: null } },
    });
    const first = newAttentions(undefined, [card(row)], before);
    expect(first.cards).toHaveLength(active ? 1 : 0);
    expect(newAttentions(first.seen, [card({ ...row, state: 'done' })], before).cards).toEqual([]);
    if (active) expect(tabOf(row, now)).toBe('attention');
  }
  const paused = issue({
    state: 'done',
    run: { status: 'running', session: session({ status: 'stopped', canResume: true }) },
  });
  expect(availableActions(paused).send).toBe(true);
  expect(
    briefWorkspace({
      run: { ...paused.run, mainHold: { since: closed, queuedBehind: 1, deviceId: 'dev', cwd: '/project' } },
    }),
  ).toContain('hold');
  expect(availableActions(issue({ state: 'dropped', run: { status: 'usage_limited' } })).retry).toBe(true);
});

it('U2 仅排队时没有新提醒，撤队后分别恢复原来的列、Tab 和有效关注', () => {
  for (const [status, reason, type, tab, fresh] of [
    ['waiting', 'turn_end', 'in_progress', 'attention', 0],
    ['draft', null, 'done', 'ended', 0],
    ['running', 'plan', 'in_progress', 'attention', 1],
    ['running', 'question', 'in_progress', 'attention', 1],
    ['pending_merge', 'merge_ready', 'to_merge', 'attention', 0],
    ['error', 'queue_failed', 'in_progress', 'attention', 1],
  ] as const) {
    const attention = reason && { reason, since: closed, note: null, reportId: null };
    const row = issue({ state: 'done', endedAt: closed, run: { status, attention } });
    expect(workflowStateOf(row, categories).type).toBe(type);
    expect(tabOf(row, now)).toBe(tab);
    expect(newAttentions(undefined, [card(row)], before).cards).toHaveLength(fresh);
  }
});

it('U7、U8、U12 只结束执行，U10、U13 只重开执行', () => {
  for (const status of ['pending_acceptance', 'pending_merge', 'running']) {
    const row = issue({ state: 'dropped', run: { status } });
    expect(acceptLabel(row)).toBe(status === 'pending_acceptance' ? '确认执行通过' : '完成执行');
    if (status === 'pending_merge') expect(mergeOutcome(row)).toContain('保留 Issue 的状态');
    for (const action of ['accept', 'cancel'] as const) {
      expect(confirmWords(action, row).description).toContain('Issue 仍为放弃');
      expect(workflowOptions(row, categories).find((o) => o.action === action)?.description).toContain('执行');
    }
  }
  const row = issue({ state: 'open', run: { status: 'cancelled' } });
  expect(availableActions(row).send).toBe(false);
  expect(deleteState(row, session())).toMatchObject({ disabled: true, reason: expect.stringContaining('重开执行') });
  expect(confirmWords('cancel', issue({ state: 'done' }), { unmerged: '还有改动' }).description).not.toContain('。。');
  expect(confirmWords('reopen', row).button).toBe('重开执行');
  expect(lingering(row.id, 'ended', card(row), now)).toBe('已重新打开');
});
