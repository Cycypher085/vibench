import { describe, expect, it } from 'vitest';
import type { WorkbenchCard } from '../src/lib/api/types.ts';
import { groupCards, lingering, sessionNameOf, sessionNamesOf, tabCards, tabCounts, tabOf } from '../src/lib/workbench.ts';
import { attentionLabel, attentionNote, attentionTasks } from '../src/lib/attention.ts';
import { issue, project, session } from '../src/storybook/fixtures.ts';
import type { IssueChanges } from '../src/storybook/issue-changes.ts';

const now = Date.parse('2026-10-14T12:00:00Z');
const time = (days: number) => new Date(now - days * 86400000).toISOString();
function card(id: string, changes: IssueChanges = {}, type = 'in_progress'): WorkbenchCard {
  return { issue: issue({ id, ...changes }), glance: { category: { name: '任意名字', type }, dependencies: [] } };
}
const ids = (groups: ReturnType<typeof groupCards>) => groups.map(g => [g.project.id, g.cards.map(c => c.issue.id)]);

describe('Workbench 分诊', () => {
  it('按下一步谁动分：草稿、关注、搁置、等待与结束互斥', () => {
    expect(tabOf(issue({ run: { status: 'draft', attention: { reason: 'error', since: time(1), note: null, reportId: null } } }), now)).toBe('hold');
    expect(tabOf(issue({ run: { attention: { reason: 'question', since: time(1), note: null, reportId: null } } }), now)).toBe('attention');
    for (const status of ['running', 'error', 'waiting', 'future_status']) expect(tabOf(issue({ run: { status } }), now)).toBe('working');
    // Shelved and idle: nobody moves next, it is on hold; so is a shelved question still asking.
    expect(tabOf(issue({ run: { shelf: { reason: 'question', at: time(1) } } }), now)).toBe('hold');
    expect(tabOf(issue({ run: { shelf: { reason: 'question', at: time(1) }, session: null } }), now)).toBe('hold');
    expect(tabOf(issue({ run: { shelf: { reason: 'question', at: time(1) }, session: session({ busy: true, waitingForUser: 'question' }) } }), now)).toBe('hold');
    // Shelved, the agent at work again by itself: it is working; with attention it is the user's turn.
    expect(tabOf(issue({ run: { shelf: { reason: 'plan', at: time(1) }, session: session({ busy: true }) } }), now)).toBe('working');
    expect(tabOf(issue({ run: { shelf: { reason: 'plan', at: time(1) }, attention: { reason: 'turn_end', since: time(0), note: null, reportId: null } } }), now)).toBe('attention');
  });
  it('结束的 14 天边界包含，历史无 endedAt 不造时间', () => {
    for (const status of ['done', 'cancelled']) {
      expect(tabOf(issue({ endedAt: time(14), run: { status } }), now)).toBe('ended');
      expect(tabOf(issue({ endedAt: time(14.001), run: { status } }), now)).toBeUndefined();
      expect(tabOf(issue({ endedAt: null, run: { status } }), now)).toBeUndefined();
    }
  });
  it('待关注最新的在上：项目按组内最新的一条排，组内最新在前，空项目隐藏且不改输入', () => {
    const cards = [card('a', { projectId: 'a', run: { attention: { reason: 'error', since: time(2), note: null, reportId: null } } }), card('b', { projectId: 'b', run: { attention: { reason: 'plan', since: time(4), note: null, reportId: null } } }), card('c', { projectId: 'b', run: { attention: { reason: 'question', since: time(3), note: null, reportId: null } } })];
    expect(ids(groupCards(cards, 'attention', [project({ id: 'a' }), project({ id: 'empty' }), project({ id: 'b' })], now))).toEqual([['a', ['a']], ['b', ['c', 'b']]]);
    expect(tabCards(cards, 'attention', now).map(c => c.issue.id)).toEqual(['a', 'c', 'b']);
    expect(cards.map(c => c.issue.id)).toEqual(['a', 'b', 'c']);
  });
  it('工作中按首次启动排序，项目沿列表顺序；重试/执行不重置起点', () => {
    const cards = [card('recent', { projectId: 'b', run: { session: session({ createdAt: time(1) }) } }), card('old', { projectId: 'b', run: { session: session({ createdAt: time(1) }), sessions: [session({ id: 'planning', createdAt: time(5) })] } }), card('a', { projectId: 'a' })];
    expect(ids(groupCards(cards, 'working', [project({ id: 'a' }), project({ id: 'b' })], now))).toEqual([['a', ['a']], ['b', ['old', 'recent']]]);
  });
  it('暂缓里的草稿按 type 排 To Do/Backlog，各自新建在前，不看显示名', () => {
    const cards = [card('backlog', { createdAt: time(0), run: { status: 'draft' } }, 'backlog'), card('todo-old', { createdAt: time(3), run: { status: 'draft' } }, 'todo'), card('todo-new', { createdAt: time(1), run: { status: 'draft' } }, 'todo')];
    expect(groupCards(cards, 'hold', [project()], now)[0]!.cards.map(c => c.issue.id)).toEqual(['todo-new', 'todo-old', 'backlog']);
  });
  it('暂缓里搁置的排在草稿前面，最近搁置的在上', () => {
    const cards = [
      card('backlog', { createdAt: time(1), run: { status: 'draft' } }, 'backlog'),
      card('shelf-old', { createdAt: time(0), run: { shelf: { reason: 'plan', at: time(3) } } }),
      card('todo', { createdAt: time(2), run: { status: 'draft' } }, 'todo'),
      card('shelf-new', { createdAt: time(5), run: { shelf: { reason: 'question', at: time(1) } } }),
    ];
    expect(groupCards(cards, 'hold', [project()], now)[0]!.cards.map(c => c.issue.id)).toEqual(['shelf-new', 'shelf-old', 'todo', 'backlog']);
  });
  it('已结束最近在前，同时间保持原序，数量不含过期结束', () => {
    const cards = [card('old', { endedAt: time(2), run: { status: 'done' } }), card('new', { endedAt: time(1), run: { status: 'cancelled' } }), card('equal', { endedAt: time(1), run: { status: 'done' } }), card('expired', { endedAt: time(15), run: { status: 'done' } }), card('draft', { run: { status: 'draft' } }), card('running')];
    expect(groupCards(cards, 'ended', [project()], now)[0]!.cards.map(c => c.issue.id)).toEqual(['new', 'equal', 'old']);
    expect(tabCounts(cards, now)).toEqual({ attention: 0, working: 1, hold: 1, ended: 3 });
  });
  const shelved = { shelf: { reason: 'question', at: time(0) } };
  const waitsAgain = { attention: { reason: 'turn_end', since: time(0), note: null, reportId: null } };
  it.each([
    ['attention', { run: { status: 'running' } }, false, '已处理'],
    ['attention', { run: shelved }, false, '已搁置'],
    ['attention', { endedAt: time(0), run: { status: 'done' } }, false, '已完成'],
    ['working', { endedAt: time(0), run: { status: 'cancelled' } }, false, '已取消'],
    ['working', { run: { attention: { reason: 'question', since: time(0), note: null, reportId: null } } }, false, '轮到你'],
    ['working', { run: shelved }, false, '已搁置'],
    ['hold', { run: { status: 'running' } }, true, '已启动'],
    ['hold', { run: { status: 'running' } }, false, '已处理'],
    ['hold', { run: { ...shelved, ...waitsAgain } }, false, '轮到你'],
    ['ended', { run: { status: 'error', attention: { reason: 'reopened', since: time(0), note: null, reportId: null } } }, false, '已重新打开'],
  ] as const)('选中卡片离开 %s（%o，在 Tab 里时是草稿：%s）标记 %s', (tab, changes, wasDraft, label) => {
    const changed = card('selected', changes);
    expect(lingering('selected', tab, changed, now, wasDraft)).toBe(label);
    expect(lingering('other', tab, changed, now, wasDraft)).toBeUndefined();
  });
  it('选中卡片重新回当前 tab 后解除暂留', () => {
    expect(lingering('selected', 'attention', card('selected', { run: { attention: { reason: 'plan', since: time(0), note: null, reportId: null } } }), now)).toBeUndefined();
  });
  it('会话名看主会话的 name，结束显示所有会话的 name；还没有会话就没有名字，不按 planMode 编', () => {
    const planning = session({ id: 'planning', planMode: true });
    const execution = session({ id: 'execution', planMode: false });
    expect(sessionNameOf(issue({ run: { planMode: true, session: execution, sessions: [planning, execution] } }))).toBe('execution');
    expect(sessionNamesOf(issue({ run: { status: 'done', session: execution, sessions: [planning, execution] } }))).toEqual(['planning', 'execution']);
    expect(sessionNameOf(issue({ run: { planMode: true, session: null } }))).toBeUndefined();
    expect(sessionNamesOf(issue({ run: { session: null } }))).toEqual([]);
  });
  it('会话名原样，不翻译；重名的各算一条，按会话顺序列出', () => {
    const planning = session({ id: 'planning', planMode: true });
    const execution = session({ id: 'execution', planMode: false });
    const merge = session({ id: 'merge', planMode: false, name: 'merge', source: 'merge' });
    expect(sessionNameOf(issue({ run: { planMode: true, session: merge, sessions: [planning, execution, merge] } }))).toBe('merge');
    const rework = session({ id: 'rework', name: '返工 rework', source: 'manual' });
    const again = session({ id: 'again', name: 'execution', source: 'execute' });
    expect(sessionNamesOf(issue({ run: { session: again, sessions: [planning, execution, rework, again] } }))).toEqual(['planning', 'execution', '返工 rework', 'execution']);
  });
  it('关注原因、操作和中断说明集中映射；未知值可展示', () => {
    expect(attentionLabel('plan')).toBe('plan 审阅');
    expect(attentionLabel('future')).toBe('future');
    expect(attentionTasks.question.actions).toEqual(['answer']);
    expect(attentionTasks.turn_end.actions).toEqual(['reply']);
    expect(attentionTasks.development_done.actions).toEqual(['accept', 'reply']);
    expect(attentionNote('recently_resumed')).toBe('5 分钟内已经自动恢复过一次');
    expect(attentionNote('auto_resume_off')).toBe('自动恢复没有开启');
    expect(attentionNote('session_lost')).toBe('Dispatcher 找不到这个会话的进程');
    expect(attentionNote('future')).toBe('future');
  });
});
