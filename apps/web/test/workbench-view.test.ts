import { describe, expect, it } from 'vitest';
import type { Item, WorkbenchCard } from '../src/lib/api/types.ts';
import { formatSpan } from '../src/lib/format.ts';
import { groupCards } from '../src/lib/workbench.ts';
import { DEFAULT_LAYOUT, LAYOUT_KEY, readLayout, writeLayout } from '../src/lib/workbench-layout.ts';
import { type HeldPlace, heldPlace, lastReply, nextHeldPlace, replyBefore, withLingering } from '../src/lib/workbench-view.ts';
import type { WorkbenchTab } from '../src/lib/workbench.ts';
import { issue, project, session, Timeline } from '../src/storybook/fixtures.ts';
import type { IssueChanges } from '../src/storybook/issue-changes.ts';

// What the Workbench's UI works out without React: where the panes stood, how long something has
// waited, where a selected card stays after it leaves its tab, and what claude said last.

const now = Date.parse('2026-10-14T12:00:00Z');
const time = (minutes: number) => new Date(now - minutes * 60000).toISOString();
const waiting = (minutes: number) => ({ reason: 'question' as const, since: time(minutes), note: null, reportId: null });
function card(id: string, projectId: string, changes: IssueChanges = {}): WorkbenchCard {
  return {
    issue: issue({ id, projectId, ...changes }),
    glance: { category: { name: 'In Progress', type: 'in_progress' }, dependencies: [] },
  };
}
const projects = [project({ id: 'a' }), project({ id: 'b' })];

/** A storage that keeps what it is given, or one the browser refuses to hand out. */
function memory(seed: Record<string, string> = {}) {
  const held = new Map(Object.entries(seed));
  return {
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => void held.set(key, value),
    held,
  };
}
const refused = () => {
  throw new DOMException('denied', 'SecurityError');
};

describe('Workbench 的布局存取', () => {
  it('没有存过时用默认值；存过的宽度和折叠状态读回来', () => {
    expect(readLayout(() => memory())).toEqual(DEFAULT_LAYOUT);
    const storage = memory();
    writeLayout(() => storage, {
      ...DEFAULT_LAYOUT,
      sidebar: 360,
      session: 520,
      sessionCollapsed: true,
    });
    expect(readLayout(() => storage)).toEqual({
      ...DEFAULT_LAYOUT,
      sidebar: 360,
      session: 520,
      sessionCollapsed: true,
    });
  });

  it('Issue 信息不再折叠：旧记录里的 metaCollapsed 不读出来，其余照旧', () => {
    expect(DEFAULT_LAYOUT).not.toHaveProperty('metaCollapsed');
    const before = memory({
      [LAYOUT_KEY]: JSON.stringify({ sidebar: 360, sessionCollapsed: true, metaCollapsed: true }),
    });
    const read = readLayout(() => before);
    expect(read).toEqual({ ...DEFAULT_LAYOUT, sidebar: 360, sessionCollapsed: true });
    expect(read).not.toHaveProperty('metaCollapsed');
  });

  it('localStorage 不可用、读写抛错或内容坏了：回到默认值，不抛出', () => {
    expect(readLayout(refused)).toEqual(DEFAULT_LAYOUT);
    expect(readLayout(() => undefined)).toEqual(DEFAULT_LAYOUT);
    expect(() => writeLayout(refused, DEFAULT_LAYOUT)).not.toThrow();
    const throwing = {
      getItem: () => {
        throw new Error('quota');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(readLayout(() => throwing)).toEqual(DEFAULT_LAYOUT);
    expect(() => writeLayout(() => throwing, DEFAULT_LAYOUT)).not.toThrow();
    expect(readLayout(() => memory({ [LAYOUT_KEY]: '{not json' }))).toEqual(DEFAULT_LAYOUT);
  });

  it('不合理的值逐项回到默认，合理的保留', () => {
    const stored = memory({
      [LAYOUT_KEY]: JSON.stringify({ sidebar: -5, session: 'wide', sidebarCollapsed: true, sessionCollapsed: 'yes' }),
    });
    expect(readLayout(() => stored)).toEqual({ ...DEFAULT_LAYOUT, sidebarCollapsed: true });
  });

  it('动态默认显示细节；隐藏细节存了就读回来，旧的记录里没有这一项、或者不是布尔值时显示细节', () => {
    expect(DEFAULT_LAYOUT.activityDetailsHidden).toBe(false);
    const storage = memory();
    writeLayout(() => storage, { ...DEFAULT_LAYOUT, activityDetailsHidden: true });
    expect(readLayout(() => storage)).toEqual({ ...DEFAULT_LAYOUT, activityDetailsHidden: true });
    // Written before the activity could hide its details: the rest is kept, the details show.
    const before = memory({ [LAYOUT_KEY]: JSON.stringify({ sidebar: 360, sessionCollapsed: true }) });
    expect(readLayout(() => before)).toEqual({ ...DEFAULT_LAYOUT, sidebar: 360, sessionCollapsed: true });
    const broken = memory({ [LAYOUT_KEY]: JSON.stringify({ activityDetailsHidden: 'yes' }) });
    expect(readLayout(() => broken).activityDetailsHidden).toBe(false);
  });
});

describe('等了多久、运行了多久', () => {
  it.each([
    [20_000, '不到 1 分钟'],
    [60_000, '1 分钟'],
    [59 * 60_000, '59 分钟'],
    [60 * 60_000, '1 小时'],
    [125 * 60_000, '2 小时 5 分'],
    [26 * 3600_000, '1 天 2 小时'],
    [72 * 3600_000, '3 天'],
    [-5000, '不到 1 分钟'],
  ])('%i 毫秒是 %s', (ms, text) => {
    expect(formatSpan(ms)).toBe(text);
  });
});

describe('选中的卡片离开当前 Tab：留在原位，切走后才移走', () => {
  it('处理完的卡片留在原来的项目和位置，标出新情况；数量照旧来自全部卡片', () => {
    // 待关注 lists the latest first: x, y in a, then z in b.
    const before = [
      card('x', 'a', { run: { attention: waiting(10) } }),
      card('y', 'a', { run: { attention: waiting(20) } }),
      card('z', 'b', { run: { attention: waiting(30) } }),
    ];
    const held = heldPlace(groupCards(before, 'attention', projects, now), 'y', 'attention');
    expect(held).toEqual({ issueId: 'y', tab: 'attention', projectId: 'a', groupIndex: 0, index: 1, draft: false });
    const after = [before[0]!, card('y', 'a', { run: { attention: null } }), before[2]!];
    const shown = withLingering(
      groupCards(after, 'attention', projects, now),
      held,
      after,
      'y',
      'attention',
      projects,
      now,
    );
    expect(shown.map((g) => [g.project.id, g.cards.map((c) => [c.card.issue.id, c.lingering])])).toEqual([
      [
        'a',
        [
          ['x', undefined],
          ['y', '已处理'],
        ],
      ],
      ['b', [['z', undefined]]],
    ]);
  });

  it('它是项目里唯一的一张：项目组也留在原来的位置', () => {
    const before = [card('x', 'a', { run: { attention: waiting(10) } }), card('y', 'b', { run: { attention: waiting(20) } })];
    const held = heldPlace(groupCards(before, 'attention', projects, now), 'x', 'attention');
    const after = [card('x', 'a', { endedAt: time(0), run: { status: 'done' } }), before[1]!];
    const shown = withLingering(
      groupCards(after, 'attention', projects, now),
      held,
      after,
      'x',
      'attention',
      projects,
      now,
    );
    expect(shown.map((g) => [g.project.id, g.cards.map((c) => [c.card.issue.id, c.lingering])])).toEqual([
      ['a', [['x', '已完成']]],
      ['b', [['y', undefined]]],
    ]);
  });

  it('又回到这个 Tab 时正常显示；选了别的卡片或换了 Tab 就不再留', () => {
    const before = [card('x', 'a', { run: { attention: waiting(30) } })];
    const held = heldPlace(groupCards(before, 'attention', projects, now), 'x', 'attention');
    const back = [card('x', 'a', { run: { attention: waiting(1) } })];
    expect(
      withLingering(groupCards(back, 'attention', projects, now), held, back, 'x', 'attention', projects, now)[0]!
        .cards[0]!.lingering,
    ).toBeUndefined();
    const gone = [card('x', 'a', { run: { attention: null } })];
    expect(
      withLingering(groupCards(gone, 'attention', projects, now), held, gone, 'other', 'attention', projects, now),
    ).toEqual([]);
    expect(
      withLingering(groupCards(gone, 'working', projects, now), held, gone, 'x', 'working', projects, now).map((g) =>
        g.cards.map((c) => c.lingering),
      ),
    ).toEqual([[undefined]]);
  });

  it('暂缓里启动了草稿是「已启动」，接着处理了搁置的是「已处理」：看它在 Tab 里时是不是草稿', () => {
    const shelved = { run: { shelf: { reason: 'plan' as const, at: time(30) } } };
    const before = [card('draft', 'a', { run: { status: 'draft', session: null } }), card('shelved', 'b', shelved)];
    const draftHeld = heldPlace(groupCards(before, 'hold', projects, now), 'draft', 'hold');
    const shelfHeld = heldPlace(groupCards(before, 'hold', projects, now), 'shelved', 'hold');
    expect(draftHeld).toMatchObject({ issueId: 'draft', draft: true });
    expect(shelfHeld).toMatchObject({ issueId: 'shelved', draft: false });
    // Both went to 工作中: the draft started, the shelved one sent a message (the shelf taken off).
    const busy = (id: string) => session({ id: `ses_${id}`, issueId: id, busy: true });
    const after = [card('draft', 'a', { run: { session: busy('draft') } }), card('shelved', 'b', { run: { session: busy('shelved') } })];
    const plate = (selected: string, held: typeof draftHeld) =>
      withLingering(groupCards(after, 'hold', projects, now), held, after, selected, 'hold', projects, now).flatMap((g) =>
        g.cards.map((c) => c.lingering),
      );
    expect(plate('draft', draftHeld)).toEqual(['已启动']);
    expect(plate('shelved', shelfHeld)).toEqual(['已处理']);
  });

  /** The sidebar's frames: each render holds the place nextHeldPlace gives from the one before, as Sidebar does. */
  function frames(steps: { cards: WorkbenchCard[]; tab: WorkbenchTab; selected: string }[]) {
    let held: HeldPlace | undefined;
    return steps.map(({ cards, tab, selected }) => {
      const groups = groupCards(cards, tab, projects, now);
      held = nextHeldPlace(held, heldPlace(groups, selected, tab), selected, tab);
      return withLingering(groups, held, cards, selected, tab, projects, now).flatMap((g) =>
        g.cards.map((c) => [c.card.issue.id, c.lingering]),
      );
    });
  }

  it('搁置后切到别的 Tab 再切回来，牌子不再出现；同一个 Tab 里离开时照旧留着', () => {
    const waits = [card('x', 'a', { run: { attention: waiting(10) } })];
    const shelved = [card('x', 'a', { run: { attention: null, shelf: { reason: 'question', at: time(1) } } })];
    expect(
      frames([
        { cards: waits, tab: 'attention', selected: 'x' },
        { cards: shelved, tab: 'attention', selected: 'x' },
        // Still on 轮到你, a push arrives: the card stays where it was.
        { cards: [...shelved], tab: 'attention', selected: 'x' },
        { cards: shelved, tab: 'ended', selected: 'x' },
        { cards: shelved, tab: 'attention', selected: 'x' },
      ]),
    ).toEqual([[['x', undefined]], [['x', '已搁置']], [['x', '已搁置']], [], []]);
  });

  it('换了选中的卡片再选回来，牌子不再出现', () => {
    const before = [card('x', 'a', { run: { attention: waiting(10) } }), card('y', 'a', { run: { attention: waiting(20) } })];
    const after = [card('x', 'a', { run: { attention: null, shelf: { reason: 'plan', at: time(1) } } }), before[1]!];
    expect(
      frames([
        { cards: before, tab: 'attention', selected: 'x' },
        { cards: after, tab: 'attention', selected: 'x' },
        { cards: after, tab: 'attention', selected: 'y' },
        { cards: after, tab: 'attention', selected: 'x' },
      ]),
    ).toEqual([
      [['x', undefined], ['y', undefined]],
      [['x', '已搁置'], ['y', undefined]],
      [['y', undefined]],
      [['y', undefined]],
    ]);
  });

  it('选中的卡片不在当前 Tab（从地址打开）：没有位置可留', () => {
    const cards = [card('x', 'a', { run: { attention: null } })];
    expect(heldPlace(groupCards(cards, 'attention', projects, now), 'x', 'attention')).toBeUndefined();
  });
});

describe('claude 最后一段话', () => {
  it('最后一个回合结束之前、这个回合里的最后一段文字', () => {
    const t = new Timeline()
      .user('开始')
      .started()
      .text('第一回合')
      .turnEnd()
      .user('再来')
      .text('想一想')
      .tool('Read', 'a.ts')
      .text('第二回合的结论')
      .turnEnd();
    expect(lastReply(t.items)?.text).toBe('第二回合的结论');
  });

  it('回合里没有文字就没有；回合还没结束时取上一个回合的', () => {
    const silent = new Timeline()
      .user('开始')
      .started()
      .text('上一回合')
      .turnEnd()
      .user('再来')
      .tool('Read', 'a.ts')
      .turnEnd();
    expect(lastReply(silent.items)).toBeUndefined();
    const going = new Timeline().user('开始').started().text('上一回合的话').turnEnd().user('再来').text('还在写');
    expect(lastReply(going.items as Item[])?.text).toBe('上一回合的话');
    expect(lastReply([])).toBeUndefined();
  });
});

describe('提问前的回复', () => {
  const ask = (timeline: Timeline, id: string) =>
    timeline.request('AskUserQuestion', {}, 'pending', { requestId: id });

  it('取请求之前最近的一段正文，跳过工具，后续提问不能沿用', () => {
    const timeline = new Timeline().text('进度').text('结论').tool('Read', 'a.ts');
    ask(ask(timeline, 'one'), 'two').text('后来的话');
    expect(replyBefore(timeline.items, 'one')?.text).toBe('结论');
    expect(replyBefore(timeline.items, 'two')).toBeUndefined();
    expect(replyBefore(timeline.items, 'missing')).toBeUndefined();
  });

  it.each([
    (t: Timeline) => t.turnEnd(),
    (t: Timeline) => t.interrupted(),
    (t: Timeline) => t.ended('exited'),
    (t: Timeline) => t.user('再问'),
    (t: Timeline) => t.request('ExitPlanMode', {}),
  ])('不越过回合、用户消息或较早的请求', boundary => {
    const timeline = ask(boundary(new Timeline().text('之前的话')), 'next');
    expect(replyBefore(timeline.items, 'next')).toBeUndefined();
  });
});
