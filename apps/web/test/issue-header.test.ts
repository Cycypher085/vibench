import { EMPTY_REPORT } from '../src/storybook/report-fixture.ts';
import { describe, expect, it } from 'vitest';
import type { AttentionReason, Issue } from '../src/lib/api/types.ts';
import {
  type Busy,
  type HeaderActions,
  headerActions,
  type HeaderLayout,
  headerLayout,
  headerState,
  type LineRoom,
  type MenuAction,
  NAME_LEAST,
  PHONE_BELOW,
  type ShownAction,
  textWidth,
} from '../src/lib/issue-header.ts';
import { defaultCategories, PROJECT_ID, issue, session, worktree } from '../src/storybook/fixtures.ts';
import { workflowOptions } from '../src/lib/workflow-state.ts';
import { type IssueChanges, withChanges } from '../src/storybook/issue-changes.ts';

// The header of the issue column (kb/docs/web/workbench.md「头部」): only what is to be done now
// stands out, the rest goes behind 「⋯」; one line, laid out by the column's width (`headerLayout`).
// How the issue stands (`headerState`) is said in Issue 信息's 会话 row.

const NOW = new Date(2026, 9, 27, 15, 0).getTime();
const before = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

function waiting(reason: string, overrides: IssueChanges = {}): Issue {
  return issue({ ...overrides, run: { attention: { reason, since: before(3), note: null, reportId: null }, ...overrides.run } });
}

describe('头部露出的操作和「⋯」里的', () => {
  it('草稿：编辑和启动，菜单可换列、完成和取消', () => {
    expect(headerActions(issue({ run: { status: 'draft', session: null } }), defaultCategories(PROJECT_ID))).toEqual({
      shown: ['edit', 'start'],
      menu: ['move_todo', 'accept', 'cancel'],
    });
  });

  it('每种状态的快捷入口与状态菜单的可选操作一一对应（worktree 目录不见了也一样）', () => {
    const categories = defaultCategories(PROJECT_ID);
    for (const status of ['draft', 'running', 'pending_acceptance', 'pending_merge', 'error', 'usage_limited', 'done', 'cancelled']) {
      for (const [current, tree] of [
        [null, null],
        [session(), null],
        [session(), worktree({ state: 'missing' })],
      ] as const) {
        const held = issue({ run: { status, session: current, workspace: tree ? 'worktree' : 'main', worktree: tree } });
        const actions = headerActions(held, categories);
        const shortcuts = [...actions.shown, ...actions.menu].filter((a) => a !== 'edit' && a !== 'shelve' && a !== 'clear_sessions');
        expect(shortcuts.sort()).toEqual(
          workflowOptions(held, categories)
            .flatMap((o) => (o.action ? [o.action] : []))
            .sort(),
        );
      }
    }
  });

  it('已完成、已取消：只有重新打开，没有「⋯」', () => {
    expect(headerActions(issue({ run: { status: 'done' } }))).toEqual({ shown: ['reopen'], menu: [] });
    expect(headerActions(issue({ run: { status: 'cancelled' } }))).toEqual({ shown: ['reopen'], menu: [] });
  });

  it('In Review（验证通过等你确认、待你确认）和开发完成等你看：露出结束 Issue 的那一项，「⋯」里是取消和搁置', () => {
    for (const reason of ['verification_passed', 'verification_needs_user']) {
      expect(headerActions(waiting(reason, { run: { status: 'pending_acceptance' } })), reason).toEqual({ shown: ['accept'], menu: ['cancel', 'shelve', 'clear_sessions'] });
    }
    expect(headerActions(waiting('development_done'))).toEqual({ shown: ['accept'], menu: ['cancel', 'shelve', 'clear_sessions'] });
  });

  it('回合结束：Agent 只是停下来了，不露出结束按钮，完成收在「⋯」里', () => {
    expect(headerActions(waiting('turn_end'))).toEqual({ shown: [], menu: ['accept', 'cancel', 'shelve', 'clear_sessions'] });
  });

  it('其他等你的事：什么都不露出，「⋯」里是确认通过、取消和搁置', () => {
    const others: AttentionReason[] = [
      'turn_end',
      'question',
      'plan',
      'error',
      'usage_limit',
      'interrupted',
      'resume_needed',
      'reopened',
      'verification_failed',
      'verification_missing',
    ];
    for (const reason of others) {
      expect(headerActions(waiting(reason)), reason).toEqual({ shown: [], menu: ['accept', 'cancel', 'shelve', 'clear_sessions'] });
    }
  });

  it('To Merge：已合并还有项目要你确认，露出结束 Issue 的那一项；另外三种什么都不露出', () => {
    const toMerge = { run: { workspace: 'worktree', status: 'pending_merge', toMergeAt: before(10) } } as const;
    expect(headerActions(waiting('merge_needs_user', toMerge))).toEqual({ shown: ['accept'], menu: ['cancel', 'shelve', 'clear_sessions'] });
    for (const reason of ['merge_ready', 'merge_incomplete', 'merge_verification_failed']) {
      expect(headerActions(waiting(reason, toMerge)), reason).toEqual({ shown: [], menu: ['accept', 'cancel', 'shelve', 'clear_sessions'] });
    }
  });

  it('不认识的等待原因：照其他等你的事', () => {
    expect(headerActions(waiting('reviewing'))).toEqual({ shown: [], menu: ['accept', 'cancel', 'shelve', 'clear_sessions'] });
  });

  it('运行中、没有等你的事（Agent 在工作、已搁置）：「⋯」里只有确认通过和取消，没有搁置', () => {
    expect(headerActions(issue({ run: { session: session({ busy: true }) } }))).toEqual({
      shown: [],
      menu: ['accept', 'cancel', 'clear_sessions'],
    });
    expect(
      headerActions(issue({ run: { shelf: { reason: 'turn_end', at: before(10) }, session: session({ busy: false }) } })),
    ).toEqual({ shown: [], menu: ['accept', 'cancel', 'clear_sessions'] });
  });

  it('不认识的状态：当作已启动、没结束的 Issue', () => {
    expect(headerActions(issue({ run: { status: 'paused' } }))).toEqual({ shown: [], menu: ['accept', 'cancel', 'clear_sessions'] });
  });
});

describe('worktree 目录不见了（KI-118）：头部显示故障，收起确认通过', () => {
  const gone = waiting('turn_end', { run: { workspace: 'worktree', worktree: worktree({ state: 'missing' }) } });
  const rebuilding = waiting('turn_end', {
    run: {
      workspace: 'worktree',
      worktree: worktree({ state: 'missing', recycledAt: before(30) }),
    },
  });
  const FAULT = { kind: 'condition', fault: true, reason: 'worktree 目录不见了' };

  it('现状一句是故障，排在等你的事和 Agent 在工作之前；两种故障一样，没有等你的事也一样', () => {
    expect(headerState(gone, NOW)).toEqual(FAULT);
    expect(headerState(rebuilding, NOW)).toEqual(FAULT);
    expect(headerState(withChanges(gone, { run: { attention: null } }), NOW)).toEqual(FAULT);
    const busy = session({ busy: true });
    expect(headerState(withChanges(gone, { run: { attention: null, session: busy, sessions: [busy] } }), NOW)).toEqual(FAULT);
  });

  it('回合结束也不露出确认通过，「⋯」里也没有；取消、搁置、清空会话照常', () => {
    expect(headerActions(gone)).toEqual({ shown: [], menu: ['cancel', 'shelve', 'clear_sessions'] });
    expect(headerActions(rebuilding)).toEqual({ shown: [], menu: ['cancel', 'shelve', 'clear_sessions'] });
    expect(headerActions(withChanges(gone, { run: { attention: null } }))).toEqual({ shown: [], menu: ['cancel', 'clear_sessions'] });
  });

  it('To Merge 里不露出完成', () => {
    const toMerge = withChanges(gone, { run: { status: 'pending_merge', toMergeAt: before(10) } });
    expect(headerActions(withChanges(toMerge, { run: { attention: { ...gone.run.attention!, reason: 'merge_needs_user' } } }))).toEqual({
      shown: [],
      menu: ['cancel', 'shelve', 'clear_sessions'],
    });
  });

  it('目录回来后回到原样', () => {
    const back = withChanges(gone, { run: { worktree: worktree({ state: 'active' }) } });
    expect(headerState(back, NOW)).toEqual({ kind: 'waiting', fault: false, reason: '回合结束', waited: '3 分钟' });
    expect(headerActions(back)).toEqual({ shown: [], menu: ['accept', 'cancel', 'shelve', 'clear_sessions'] });
  });
});

describe('头部的现状一句', () => {
  it('没有关注事项时，等待额度和出错仍显示运行状况', () => {
    expect(headerState(issue({ run: { status: 'usage_limited', attention: null } }), NOW)).toEqual({
      kind: 'condition',
      fault: false,
      reason: '等待额度',
    });
    expect(headerState(issue({ run: { status: 'error', attention: null } }), NOW)).toEqual({
      kind: 'condition',
      fault: true,
      reason: '出错',
    });
  });

  it('有等你的事：「等你」的灯、原因、等了多久', () => {
    expect(headerState(waiting('plan'), NOW)).toEqual({
      kind: 'waiting',
      fault: false,
      reason: 'plan 审阅',
      waited: '3 分钟',
    });
    expect(headerState(waiting('verification_passed'), NOW)).toMatchObject({ reason: '验证通过了，等你确认' });
  });

  it('出错：出错的灯', () => {
    expect(headerState(waiting('error', { run: { status: 'failed' } }), NOW)).toEqual({
      kind: 'waiting',
      fault: true,
      reason: '出错',
      waited: '3 分钟',
    });
  });

  it('不认识的等待原因：原样写出来', () => {
    expect(headerState(waiting('reviewing'), NOW)).toMatchObject({ kind: 'waiting', reason: 'reviewing' });
  });

  it('等你的事排在 Agent 在工作之前', () => {
    const busy = session({ busy: true, waitingForUser: 'question' });
    expect(headerState(waiting('question', { run: { session: busy, sessions: [busy] } }), NOW)).toMatchObject({
      kind: 'waiting',
    });
  });

  it('主会话在工作：工作中的灯、Agent 在工作、哪条会话、已进行多久', () => {
    const planning = session({
      id: 'ses_0',
      name: 'planning',
      createdAt: before(40),
      endedAt: before(20),
      status: 'ended',
    });
    const execution = session({ id: 'ses_1', name: 'execution', busy: true, createdAt: before(8) });
    expect(headerState(issue({ run: { session: execution, sessions: [planning, execution] } }), NOW)).toEqual({
      kind: 'working',
      label: 'Agent 在工作',
      number: 2,
      name: 'execution',
      ran: '8 分钟',
    });
  });

  it('主会话正在启动：也是工作中的灯，写 Agent 启动中', () => {
    const starting = session({ status: 'starting', busy: true, createdAt: before(0) });
    expect(headerState(issue({ run: { session: starting, sessions: [starting] } }), NOW)).toEqual({
      kind: 'working',
      label: 'Agent 启动中',
      number: 1,
      name: 'execution',
      ran: '不到 1 分钟',
    });
  });

  it('To Merge 里的合并会话在工作或启动：正在合并；中途合并（没有标记）照旧；整理回报时是整理中', () => {
    const merging = session({ id: 'ses_m', name: 'merge', source: 'merge', busy: true, createdAt: before(2) });
    const held = issue({ run: { workspace: 'worktree', toMergeAt: before(10), session: merging, sessions: [merging] } });
    expect(headerState(held, NOW)).toEqual({ kind: 'working', label: '正在合并', number: 1, name: 'merge', ran: '2 分钟' });
    const starting = session({ ...merging, status: 'starting' });
    expect(headerState(withChanges(held, { run: { session: starting, sessions: [starting] } }), NOW)).toMatchObject({ label: '正在合并' });
    expect(headerState(withChanges(held, { run: { toMergeAt: null } }), NOW)).toMatchObject({ label: 'Agent 在工作' });
    const reporting = session({ ...merging, busy: false, report: { ...EMPTY_REPORT, status: 'reporting', error: null, conclusion: null, at: before(1) } });
    expect(headerState(withChanges(held, { run: { session: reporting, sessions: [reporting] } }), NOW)).toMatchObject({ label: '整理中' });
  });

  it('rebase 会话在工作：正在 rebase；启动中照旧是 Agent 启动中', () => {
    const rebasing = session({ id: 'ses_r', name: 'rebase', source: 'rebase', busy: true, createdAt: before(2) });
    const held = issue({ run: { workspace: 'worktree', session: rebasing, sessions: [rebasing] } });
    expect(headerState(held, NOW)).toEqual({ kind: 'working', label: '正在 rebase', number: 1, name: 'rebase', ran: '2 分钟' });
    const starting = session({ ...rebasing, status: 'starting' });
    expect(headerState(withChanges(held, { run: { session: starting, sessions: [starting] } }), NOW)).toMatchObject({ label: 'Agent 启动中' });
  });

  it('主会话在等你回答却没有等你的事（搁置了）：不算 Agent 在工作', () => {
    const asking = session({ busy: true, waitingForUser: 'question' });
    expect(
      headerState(issue({ run: { session: asking, sessions: [asking], shelf: { reason: 'question', at: before(5) } } }), NOW),
    ).toBeUndefined();
  });

  it('已完成：完成的灯，什么时候确认通过的', () => {
    expect(headerState(issue({ endedAt: new Date(2026, 9, 27, 14, 20).toISOString(), run: { status: 'done' } }), NOW)).toEqual({
      kind: 'ended',
      outcome: 'done',
      day: '今天',
      clock: '14:20',
    });
  });

  it('已取消：什么时候取消的，前一天写昨天', () => {
    expect(
      headerState(issue({ endedAt: new Date(2026, 9, 26, 9, 5).toISOString(), run: { status: 'cancelled' } }), NOW),
    ).toEqual({
      kind: 'ended',
      outcome: 'cancelled',
      day: '昨天',
      clock: '09:05',
    });
  });

  it('已结束却不知道什么时候（结束时间上线之前结束的，endedAt 为 null）：不写这一句', () => {
    expect(headerState(issue({ endedAt: null, run: { status: 'done' } }), NOW)).toBeUndefined();
  });

  it('草稿：还没启动', () => {
    expect(headerState(issue({ run: { status: 'draft', session: null } }), NOW)).toEqual({ kind: 'draft' });
  });

  it('运行中、空闲、没有等你的事：不写这一句', () => {
    expect(headerState(issue({ run: { session: session({ busy: false }) } }), NOW)).toBeUndefined();
  });
});

/** How much the layout has kept: a phone's line, then the desktop's without ⓘ's day, without the note, whole. */
const kept = (layout: HeaderLayout) => (layout.phone ? 0 : !layout.made ? 1 : !layout.note ? 2 : 3);

describe('头部一行的布局：按 Issue 栏的宽度', () => {
  const categories = defaultCategories(PROJECT_ID);
  const draft = headerActions(issue({ run: { status: 'draft', session: null } }), categories);
  const ended = headerActions(issue({ run: { status: 'done' } }));
  const verdict = headerActions(waiting('verification_passed', { run: { status: 'pending_acceptance' } }));
  const turnEnd = headerActions(waiting('turn_end'));

  // The longest name and note among the blocks each would have (a draft: Issue 信息 and 动态 · 3 条).
  const names = new Map<HeaderActions, LineRoom>([
    [draft, { name: textWidth('Issue 信息', 14), note: textWidth('3 条', 12) }],
    [ended, { name: textWidth('Issue 信息', 14), note: textWidth('12 条', 12) }],
    [verdict, { name: textWidth('验证通过了，等你确认', 14), note: textWidth('等了 59 分钟', 12) }],
    [turnEnd, { name: textWidth('Issue 信息', 14), note: textWidth('等了 59 分钟', 12) }],
  ]);

  it('桌面：露出的按钮和「⋯」照 headerActions；宽时附注、ⓘ 的日期都在', () => {
    for (const [actions, room] of names) {
      const layout = headerLayout(1280, actions, room);
      expect(layout).toMatchObject({ phone: false, note: true, made: true });
      expect({ shown: layout.shown, menu: layout.menu }).toEqual(actions);
    }
  });

  it('不知道名字多长时，按 10 个字的名字留地方', () => {
    expect(headerLayout(620, verdict)).toEqual(headerLayout(620, verdict, { name: textWidth('验证通过了，等你确认', 14) }));
  });

  it('名字越长、附注越长，越早让位', () => {
    for (const width of [600, 640, 680, 720, 760]) {
      expect(kept(headerLayout(width, verdict, { name: 200 }))).toBeLessThanOrEqual(kept(headerLayout(width, verdict, { name: 60 })));
      expect(kept(headerLayout(width, verdict, { note: 120 }))).toBeLessThanOrEqual(kept(headerLayout(width, verdict, { note: 30 })));
    }
  });

  it('还没量到宽度：按桌面、什么都不让', () => {
    expect(headerLayout(undefined, verdict)).toEqual({ ...verdict, phone: false, note: true, made: true });
  });

  it('不到 560 一律是手机；560 起没有快捷按钮的头部总是桌面', () => {
    for (const actions of [draft, ended, verdict, turnEnd]) expect(headerLayout(PHONE_BELOW - 1, actions).phone).toBe(true);
    expect(PHONE_BELOW).toBe(560);
    expect(headerLayout(PHONE_BELOW, turnEnd).phone).toBe(false);
  });

  it('手机草稿：露「启动」，「编辑」排「⋯」第一项，ⓘ 只留图标', () => {
    expect(headerLayout(390, draft)).toEqual({
      shown: ['start'],
      menu: ['edit', 'move_todo', 'accept', 'cancel'],
      phone: true,
      note: false,
      made: false,
    });
  });

  it('手机已结束：露「重新打开」，ⓘ 只留图标', () => {
    expect(headerLayout(390, ended)).toEqual({ shown: ['reopen'], menu: [], phone: true, note: false, made: false });
  });

  it('手机等你确认：确认通过（完成）排「⋯」第一项，不露按钮，ⓘ 写日期', () => {
    expect(headerLayout(390, verdict)).toEqual({
      shown: [],
      menu: ['accept', 'cancel', 'shelve', 'clear_sessions'],
      phone: true,
      note: false,
      made: true,
    });
    const toMerge = headerActions(waiting('merge_needs_user', { run: { workspace: 'worktree', status: 'pending_merge', toMergeAt: before(10) } }));
    expect(headerLayout(420, toMerge).menu[0]).toBe('accept');
  });

  it('手机回合结束：本来就不露出，「⋯」照旧', () => {
    expect(headerLayout(390, turnEnd)).toEqual({ ...turnEnd, phone: true, note: false, made: true });
  });

  it('很窄的手机（320）：ⓘ 也只留图标，给区块导航的名字留地方', () => {
    expect(headerLayout(320, turnEnd).made).toBe(false);
  });
});

/** Wrapped, a button's words are 13px (IssueColumn's HeaderActions): two lines of them in `room` px. */
function twoLines(room: number, words: string): boolean {
  return Math.floor(room / 13.2) * 2 >= [...words].length;
}

describe('请求在途：按钮上、「⋯」旁边的字比平时宽（R2、R7）', () => {
  const categories = defaultCategories(PROJECT_ID);
  const draft = headerActions(issue({ run: { status: 'draft', session: null } }), categories);
  const ended = headerActions(issue({ run: { status: 'done' } }));
  const verdict = headerActions(waiting('verification_passed', { run: { status: 'pending_acceptance' } }));
  const room = { name: textWidth('Issue 信息', 14), note: textWidth('3 条', 12) };
  const longLabel: Busy = { button: { action: 'start', label: '正在等待服务器的响应…' } };
  const reopening: Busy = { button: { action: 'reopen', label: '重新打开中…' } };
  const confirming: Busy = { button: { action: 'accept', label: '确认中…' }, going: { action: 'accept', word: '确认中…' } };

  it('让位的顺序和平时一样：附注、ⓘ 的日期、换成手机；在途只会让得更多', () => {
    const cases: [HeaderActions, Busy][] = [
      [draft, longLabel],
      [draft, { button: { action: 'start', label: '启动中…' } }],
      [ended, reopening],
      [verdict, confirming],
    ];
    for (const [actions, busy] of cases) {
      for (let width = 320; width <= 1280; width += 10) {
        const where = `${JSON.stringify(busy)} at ${width}`;
        const layout = headerLayout(width, actions, { ...room, busy });
        expect(kept(layout), where).toBeLessThanOrEqual(kept(headerLayout(width, actions, room)));
        if (layout.note) expect(layout.made && !layout.phone, where).toBe(true);
        if (layout.wrap !== undefined) expect(layout.phone && !layout.made, where).toBe(true);
      }
    }
  });

  it('R7：690 的桌面栏长文案时名字留全，ⓘ 的日期先让；680 换成手机，名字也不先截', () => {
    const named = { name: textWidth('Issue 信息', 14), note: 0 };
    expect(headerLayout(690, draft, named)).toMatchObject({ phone: false, made: true });
    expect(headerLayout(690, draft, { ...named, busy: longLabel })).toMatchObject({ phone: false, made: false });
    expect(headerLayout(680, draft, named).phone).toBe(false);
    expect(headerLayout(680, draft, { ...named, busy: longLabel })).toMatchObject({ phone: true, shown: ['start'], made: false });
    expect(headerLayout(680, draft, { ...named, busy: longLabel }).wrap).toBeUndefined();
  });

  it('宽的桌面上长文案：还是桌面，名字留全，附注和 ⓘ 的日期先让', () => {
    const layout = headerLayout(1280, draft, { ...room, busy: longLabel });
    expect(layout).toMatchObject({ phone: false, note: false, made: false });
    expect(layout.wrap).toBeUndefined();
  });

  it('手机上名字只截到 4 个字（NAME_LEAST）；再窄，按钮让出名字缺的那些，字折成两行', () => {
    expect(NAME_LEAST).toBe(textWidth('回合结束', 14));
    // 450: the name keeps its 4 characters beside the whole words; 440 on, the button gives what it lacks.
    expect(headerLayout(450, draft, { ...room, busy: longLabel }).wrap).toBeUndefined();
    const at = (width: number) => headerLayout(width, draft, { ...room, busy: longLabel }).wrap!;
    expect(at(440)).toBeDefined();
    expect(at(440) - at(420)).toBe(20);
    expect(twoLines(at(420) - 24, '正在等待服务器的响应…')).toBe(true);
  });

  it('320 的手机上长文案：两行最窄也只够名字剩几个像素（交给协调者）；字仍然是两行', () => {
    const layout = headerLayout(320, draft, { ...room, busy: longLabel });
    expect(layout).toMatchObject({ shown: ['start'], phone: true, made: false });
    expect(layout.wrap).toBeLessThan(24 + textWidth('正在等待服务器的响应…', 14));
    expect(twoLines(layout.wrap! - 24, '正在等待服务器的响应…')).toBe(true);
  });

  it('「启动中…」在 390 的手机上放得下：不折行', () => {
    expect(headerLayout(390, draft, { ...room, busy: { button: { action: 'start', label: '启动中…' } } }).wrap).toBeUndefined();
  });

  it('320 的手机上「重新打开中…」也折成两行', () => {
    const layout = headerLayout(320, ended, { ...room, busy: reopening });
    expect(layout.wrap).toBeDefined();
    expect(twoLines(layout.wrap! - 44, '重新打开中…')).toBe(true);
  });

  it('「⋯」旁边的字只在那一项在「⋯」里时算：桌面露出确认通过时不算，手机收进「⋯」时算，ⓘ 的日期放不下就去掉', () => {
    // At 760 the note is only just kept at rest: the word, counted, would take it.
    expect(headerLayout(760, verdict).note).toBe(true);
    expect(headerLayout(760, verdict, { busy: confirming })).toEqual(headerLayout(760, verdict));
    // At 350 ⓘ has its day at rest; beside the word the name keeps its 4 characters and the day goes.
    expect(headerLayout(350, verdict).made).toBe(true);
    expect(headerLayout(350, verdict, { busy: confirming }).made).toBe(false);
    expect(headerLayout(350, verdict, { busy: confirming }).wrap).toBeUndefined();
  });

  it('没在途的：和平时一样', () => {
    expect(headerLayout(390, draft, { ...room, busy: {} })).toEqual(headerLayout(390, draft, room));
  });
});

describe('名字、附注大概多宽', () => {
  it('汉字和全角标点按字号，别的按字号的六成，向上取整', () => {
    expect(textWidth('回合结束', 14)).toBe(56);
    expect(textWidth('验证通过了，等你确认', 14)).toBe(140);
    expect(textWidth('worktree', 14)).toBe(Math.ceil(8 * 14 * 0.6));
    expect(textWidth('等了 11 分钟', 12)).toBe(Math.ceil(4 * 12 + 4 * 12 * 0.6));
    expect(textWidth('', 14)).toBe(0);
  });

  it('省略号按汉字算：应用的字体里它和汉字一样宽（Chromium 量的 14.1px）', () => {
    expect(textWidth('启动中…', 14)).toBe(56);
  });
});

// A fixed-seed draw of what the header can hold, at every width from 320 to 1280.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const SHOWN: ShownAction[][] = [[], ['accept'], ['reopen'], ['edit', 'start']];
const MENU: MenuAction[] = ['move_todo', 'move_backlog', 'accept', 'cancel', 'shelve', 'clear_sessions'];

function drawActions(next: () => number): HeaderActions {
  const shown = SHOWN[Math.floor(next() * SHOWN.length)]!;
  const menu = MENU.filter((action) => next() < 0.5 && !(action === 'accept' && shown.includes('accept')));
  return { shown, menu };
}

describe('任何头部、任何宽度（固定种子生成）', () => {
  const next = rng(20261124);
  const drawn = Array.from({ length: 120 }, () => ({
    actions: drawActions(next),
    session: next() < 0.3,
    // The longest name and note among the column's blocks: up to 12 characters, and none at all.
    name: Math.floor(next() * 170),
    note: next() < 0.2 ? 0 : Math.floor(next() * 110),
  }));
  const widths = Array.from({ length: 97 }, (_, index) => 320 + index * 10);

  it('让位的顺序：先去附注，再去 ⓘ 的日期，最后换成手机；变宽时只会一步步拿回来', () => {
    for (const { actions, session, name, note } of drawn) {
      let before = -1;
      for (const width of widths) {
        const layout = headerLayout(width, actions, { session, name, note });
        const where = `${JSON.stringify(actions)} ${session ? '会话 ' : ''}${name}/${note} at ${width}`;
        if (layout.note) expect(layout.made && !layout.phone, where).toBe(true);
        expect(kept(layout), where).toBeGreaterThanOrEqual(before);
        before = kept(layout);
      }
    }
  });

  it('「会话」按钮只会让头部更早让位', () => {
    for (const { actions, name, note } of drawn) {
      for (const width of widths) {
        expect(kept(headerLayout(width, actions, { session: true, name, note }))).toBeLessThanOrEqual(
          kept(headerLayout(width, actions, { name, note })),
        );
      }
    }
  });

  // What can be on its way, in the words said meanwhile (IssueColumn's busyOf).
  const LABELS: Partial<Record<ShownAction | MenuAction, string[]>> = {
    start: ['启动中…', '正在等待服务器的响应…'],
    reopen: ['重新打开中…'],
    accept: ['确认中…', '完成中…'],
  };
  const WORDS: Partial<Record<ShownAction | MenuAction, string>> = { accept: '确认中…', cancel: '取消中…', shelve: '搁置中…' };
  const drawBusy = (actions: HeaderActions): Busy => {
    const pressed = [...actions.shown, ...actions.menu][Math.floor(next() * (actions.shown.length + actions.menu.length))];
    const labels = pressed && LABELS[pressed];
    const label = labels && labels[Math.floor(next() * labels.length)];
    const word = pressed && WORDS[pressed];
    return {
      ...(label && { button: { action: pressed as ShownAction, label } }),
      ...(word && { going: { action: pressed as MenuAction, word } }),
    };
  };
  const busied = drawn.map((each) => ({ ...each, busy: drawBusy(each.actions) }));

  it('请求在途：只会比平时让得更多，顺序不变（附注、ⓘ 的日期、换成手机）；折行只在手机上，两行放得下，栏越宽让得越少', () => {
    for (const { actions, session, name, note, busy } of busied) {
      // The widest a wrap was so far, in the same layout (the plate comes in at 560).
      let before = 0;
      let phone = true;
      let held = -1;
      for (const width of widths) {
        const rest = headerLayout(width, actions, { session, name, note });
        const layout = headerLayout(width, actions, { session, name, note, busy });
        const where = `${JSON.stringify(busy)} ${session ? '会话 ' : ''}${name}/${note} at ${width}`;
        expect(kept(layout), where).toBeLessThanOrEqual(kept(rest));
        expect(kept(layout), `${where}: wider, it gives way less`).toBeGreaterThanOrEqual(held);
        held = kept(layout);
        if (layout.note) expect(layout.made && !layout.phone, where).toBe(true);
        // A phone's line shows what a phone's shows at rest, at any width; a desktop's, what stands out.
        const phone320 = headerLayout(320, actions, { session, name, note });
        const shows = layout.phone ? { shown: phone320.shown, menu: phone320.menu } : actions;
        expect({ shown: layout.shown, menu: layout.menu }, where).toEqual(shows);
        if (layout.phone !== phone) [phone, before] = [layout.phone, 0];
        if (layout.wrap === undefined) {
          before = Infinity;
          continue;
        }
        expect(busy.button && layout.shown.includes(busy.button.action), where).toBe(true);
        expect(layout.phone && !layout.made, where).toBe(true);
        // 会话 stands out only while the session pane is a drawer: the column is 768px or wider then.
        if (!session || width >= 768) {
          const rim = busy.button!.action === 'start' ? 24 : 44;
          expect(twoLines(layout.wrap - rim, busy.button!.label), where).toBe(true);
        }
        expect(before, `${where}: wrapped though it fitted narrower`).not.toBe(Infinity);
        expect(layout.wrap, where).toBeGreaterThanOrEqual(before);
        before = layout.wrap;
      }
    }
  });

  it('手机：最多露一个主按钮（启动或重新打开），露出时 ⓘ 只留图标；收进去的都在「⋯」里，编辑、确认通过排前面', () => {
    for (const { actions, session, name, note } of drawn) {
      for (const width of widths) {
        const layout = headerLayout(width, actions, { session, name, note });
        if (!layout.phone) {
          expect({ shown: layout.shown, menu: layout.menu }).toEqual(actions);
          continue;
        }
        expect(layout.shown.length).toBeLessThanOrEqual(1);
        expect(layout.shown.every((action) => action === 'start' || action === 'reopen')).toBe(true);
        if (layout.shown.length > 0) expect(layout.made).toBe(false);
        expect(layout.note).toBe(false);
        const tucked = actions.shown.filter((action) => !layout.shown.includes(action));
        expect(layout.menu).toEqual([...tucked, ...actions.menu]);
      }
    }
  });
});
