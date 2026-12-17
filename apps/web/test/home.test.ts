import { describe, expect, it } from 'vitest';
import type { Device, ProjectSummary, WorkbenchCard } from '../src/lib/api/types.ts';
import {
  activeSession,
  activityWhen,
  agentLine,
  deviceRole,
  homeAction,
  homeReadouts,
  projectGlances,
  recentCards,
  recentWhen,
  resetWhen,
  waitedLong,
  waitingCards,
  workingCards,
} from '../src/lib/home.ts';
import { device, issue, project, session, worktree } from '../src/storybook/fixtures.ts';
import { agent } from '../src/storybook/scenes/devices.ts';
import { withChanges } from '../src/storybook/issue-changes.ts';

// The home page (kb/plans/2026-10-27-nav-redesign/home-and-projects.md): the four readouts, the issues that
// wait (轮到你), the ones at work (工作中), the ones touched lately, the projects at a glance, and what each
// waiting row offers. All of it worked out from the Workbench's cards, the devices and the project
// list, as the Workbench works them out.

/** Local times, so that "today" is the same day wherever the tests run. */
const now = new Date(2026, 9, 28, 15, 0, 0);
const local = (hours: number, minutes = 0, day = 28) => new Date(2026, 9, day, hours, minutes).toISOString();
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();

function card(
  id: string,
  fields: Parameters<typeof issue>[0] = {},
  glance: Partial<WorkbenchCard['glance']> = {},
): WorkbenchCard {
  return {
    issue: issue({ id, ...fields }),
    glance: { category: { name: 'In Progress', type: 'in_progress' }, dependencies: [], ...glance },
  };
}

const ids = (cards: WorkbenchCard[]) => cards.map((c) => c.issue.id);

const waitingOn = (reason: string, minutes: number) => ({
  run: { attention: { reason, since: minutesAgo(minutes), note: null, reportId: null } },
});

/** At work: the main session alive and in a turn, not waiting on the user. */
const working = (id: string) => session({ id: `ses_${id}`, issueId: id, busy: true });
/** In a turn but asking the user, as a shelved question is: not at work. */
const asking = (id: string) => session({ id: `ses_${id}`, issueId: id, busy: true, waitingForUser: 'question' });
const idle = (id: string) => session({ id: `ses_${id}`, issueId: id, busy: false });

describe('读数', () => {
  const cards = [
    card('wait_a', waitingOn('plan', 10)),
    card('wait_b', waitingOn('question', 30)),
    card('work', { run: { session: working('work') } }),
    card('idle', { run: { session: idle('idle') } }),
    card('shelved', { run: { session: asking('shelved'), shelf: { reason: 'question', at: minutesAgo(60) } } }),
    card('draft', { run: { status: 'draft', session: null } }),
    card('done_today', { endedAt: local(9), run: { status: 'done' } }),
    card('cancelled_today', { endedAt: local(0, 5), run: { status: 'cancelled' } }),
    card('done_yesterday', { endedAt: local(23, 59, 27), run: { status: 'done' } }),
  ];

  it('轮到你是在等的 Issue 数，搁置的不算', () => {
    expect(homeReadouts(cards, undefined, now).waiting).toBe(2);
  });

  it('工作中和下面「工作中」块的个数一样：在工作的、刚停下还没挂上关注的都算，搁置的不算', () => {
    const readouts = homeReadouts(cards, undefined, now);
    expect(readouts.working).toBe(2);
    expect(readouts.working).toBe(workingCards(cards, now).length);
    expect(readouts.anyAtWork).toBe(true);
  });

  it('排队中的也算工作中；只有排队中的时，没有 Agent 在干活，灯不呼吸', () => {
    const queued = [card('queued', { run: { status: 'waiting', session: null } }), card('queued_idle', { run: { status: 'waiting', session: idle('queued_idle') } })];
    expect(homeReadouts(queued, undefined, now)).toMatchObject({ working: 2, anyAtWork: false });
    const shelvedAtWork = card('shelved_work', { run: { session: working('shelved_work'), shelf: { reason: 'plan', at: minutesAgo(5) } } });
    expect(homeReadouts([...queued, shelvedAtWork], undefined, now)).toMatchObject({ working: 3, anyAtWork: true });
  });

  it('等你回答的 Issue 不算在工作，即使会话还在回合里', () => {
    const waiting = card('wait_busy', { run: { ...waitingOn('question', 3).run, session: asking('wait_busy') } });
    expect(homeReadouts([waiting], undefined, now)).toMatchObject({ working: 0, anyAtWork: false });
  });

  it('今天结束：本地日期的今天，0 点之后的算，昨天 23:59 的不算；取消的单独计数', () => {
    const readouts = homeReadouts(cards, undefined, now);
    expect(readouts.endedToday).toBe(2);
    expect(readouts.cancelledToday).toBe(1);
  });

  it('设备在线：在线台数和总台数，一台离线写名字，多台写台数', () => {
    const devices: Device[] = [device({ id: 'a', name: 'Atlas' }), device({ id: 'b', name: 'Orbit', online: false })];
    expect(homeReadouts(cards, devices, now)).toMatchObject({ online: 1, total: 2, offline: 'Orbit 离线' });
    const three = [...devices, device({ id: 'c', name: 'Illidan', online: false })];
    expect(homeReadouts(cards, three, now)).toMatchObject({ online: 1, total: 3, offline: '2 台离线' });
    expect(homeReadouts(cards, [devices[0]!], now).offline).toBeNull();
  });

  it('读不到的那一样，依赖它的格子没有数字', () => {
    expect(homeReadouts(undefined, undefined, now)).toEqual({
      waiting: null,
      working: null,
      anyAtWork: null,
      endedToday: null,
      cancelledToday: null,
      online: null,
      total: null,
      offline: null,
    });
    expect(homeReadouts(undefined, [device()], now)).toMatchObject({ waiting: null, online: 1, total: 1 });
  });
});

describe('轮到你', () => {
  it('最新的在最上面，跨项目；已搁置的、没在等的不在内', () => {
    const cards = [
      card('newer', { projectId: 'prj_a', ...waitingOn('question', 5) }),
      card('shelved', { run: { shelf: { reason: 'plan', at: minutesAgo(90) } } }),
      card('older', { projectId: 'prj_b', ...waitingOn('plan', 40) }),
      card('busy', { run: { session: working('busy') } }),
      card('middle', { projectId: 'prj_a', ...waitingOn('error', 20) }),
    ];
    expect(ids(waitingCards(cards, now))).toEqual(['newer', 'middle', 'older']);
  });

  it('等了超过 8 小时才写等了多久，8 小时整及以内不写', () => {
    const at = now.getTime();
    expect(waitedLong(minutesAgo(30), at)).toBeUndefined();
    expect(waitedLong(minutesAgo(8 * 60), at)).toBeUndefined();
    expect(waitedLong(minutesAgo(8 * 60 + 1), at)).toBe('8 小时 1 分');
    expect(waitedLong(minutesAgo(26 * 60), at)).toBe('1 天 2 小时');
  });

  it('按原因给按钮：plan 审阅、验证通过等你确认，其余都是去处理', () => {
    const plan = { itemId: 'ii_1', version: 2, title: '计划' };
    expect(homeAction(card('p', waitingOn('plan', 1), { plan }))).toBe('plan');
    expect(homeAction(card('a', waitingOn('verification_passed', 1)))).toBe('acceptance');
    // 等你合并: Merge opens the merge sheet on the spot.
    expect(homeAction(card('m', waitingOn('merge_ready', 1)))).toBe('merge');
    for (const reason of [
      'question',
      'error',
      'turn_end',
      'usage_limit',
      'verification_failed',
      'verification_missing',
      'review_missing',
      'merge_incomplete',
      'merge_verification_failed',
      'merge_needs_user',
      'something_new',
    ])
      expect(homeAction(card('o', waitingOn(reason, 1)))).toBe('other');
  });

  it('验证通过等你确认、worktree 目录不见了（KI-118）：Done 不能选，只能去处理；目录回来后照常', () => {
    const gone = card('g', { run: { ...waitingOn('verification_passed', 1).run, workspace: 'worktree', worktree: worktree({ state: 'missing' }) } });
    expect(homeAction(gone)).toBe('other');
    expect(homeAction({ ...gone, issue: withChanges(gone.issue, { run: { worktree: worktree({ state: 'active' }) } }) })).toBe('acceptance');
  });

  it('plan 在等但概况里没有这一版（读不出 plan）：没有可审阅的版本，只能去处理', () => {
    expect(homeAction(card('p', waitingOn('plan', 1)))).toBe('other');
  });
});

describe('工作中', () => {
  it('已启动、没结束、不在等你、没搁置，排队中的也在；搁置之后 Agent 又在工作的也在；顺序同 Workbench：先启动的在前', () => {
    const cards = [
      card('later', { run: { session: session({ id: 'ses_l', issueId: 'later', createdAt: minutesAgo(5) }) } }),
      card('waiting', waitingOn('question', 3)),
      card('shelved', {
        run: {
          shelf: { reason: 'question', at: minutesAgo(30) },
          session: session({ id: 'ses_s', issueId: 'shelved', createdAt: minutesAgo(120) }),
        },
      }),
      card('shelved_work', {
        run: {
          shelf: { reason: 'plan', at: minutesAgo(20) },
          session: session({ id: 'ses_w', issueId: 'shelved_work', createdAt: minutesAgo(90), busy: true }),
        },
      }),
      card('queued', { run: { status: 'waiting', session: session({ id: 'ses_q', issueId: 'queued', createdAt: minutesAgo(30) }) } }),
      card('draft', { run: { status: 'draft', session: null } }),
      card('done', { endedAt: local(9), run: { status: 'done' } }),
      card('earlier', { run: { session: session({ id: 'ses_e', issueId: 'earlier', createdAt: minutesAgo(60) }) } }),
    ];
    expect(ids(workingCards(cards, now))).toEqual(['shelved_work', 'earlier', 'queued', 'later']);
  });

  describe('每行的会话：主会话的编号、名称和它跑了多久（同 Issue 头部）', () => {
    const planning = session({ id: 'ses_p', issueId: 'two', name: 'planning', createdAt: minutesAgo(2 * 24 * 60) });
    const execution = (fields: Parameters<typeof session>[0] = {}) =>
      session({ id: 'ses_x', issueId: 'two', name: 'execution', createdAt: minutesAgo(20), ...fields });

    it('时长从主会话开始算，不从第一条会话算；编号是主会话的序号', () => {
      const main = execution();
      const two = issue({ id: 'two', run: { session: main, sessions: [planning, main] } });
      expect(activeSession(two, now.getTime())).toEqual({ number: 2, name: 'execution', ran: '20 分钟' });
    });

    it('主会话已经结束，时长停在它结束的时候', () => {
      const main = execution({ status: 'ended', endedAt: minutesAgo(5) });
      const two = issue({ id: 'two', run: { session: main, sessions: [planning, main] } });
      expect(activeSession(two, now.getTime())).toEqual({ number: 2, name: 'execution', ran: '15 分钟' });
    });

    it('没有会话就什么都不写', () => {
      expect(activeSession(issue({ id: 'none', run: { session: null } }), now.getTime())).toBeUndefined();
    });
  });
});

describe('最近动过的 Issue', () => {
  it('不重复上面两块，按 Issue 的更新、会话的动静、结束时间三者里最晚的排', () => {
    const cards = [
      // The issue itself changed last at 11:00.
      card('touched', { updatedAt: local(11), run: { status: 'draft', session: null } }),
      // The issue is older, but its session worked at 14:00.
      card(
        'worked',
        { updatedAt: local(8), run: { status: 'draft' } },
        { activity: { kind: 'tool_call', text: 'Read', at: local(14) } },
      ),
      // Ended at 13:00, the issue's own time older than that.
      card('ended', { endedAt: local(13), updatedAt: local(12), run: { status: 'done' } }),
      card('shown_above', { ...waitingOn('plan', 1), updatedAt: local(14, 59) }),
    ];
    expect(ids(recentCards(cards, new Set(['shown_above']), now))).toEqual(['worked', 'ended', 'touched']);
  });

  it('搁置的 Issue 不在上面两块，在这里，和其余的一起按最后一次变化排', () => {
    const cards = [
      card('waits', { ...waitingOn('plan', 1), updatedAt: local(14, 59) }),
      card('works', { updatedAt: local(14, 30), run: { session: working('works') } }),
      card('shelved', { updatedAt: local(12), run: { shelf: { reason: 'question', at: local(12) } } }),
      card('draft', { updatedAt: local(13), run: { status: 'draft', session: null } }),
    ];
    const shown = new Set([...waitingCards(cards, now), ...workingCards(cards, now)].map((c) => c.issue.id));
    expect(ids(recentCards(cards, shown, now))).toEqual(['draft', 'shelved']);
  });

  it('最多 8 条', () => {
    const cards = Array.from({ length: 10 }, (_, index) =>
      card(`done_${index}`, { endedAt: local(index + 1), updatedAt: local(index + 1), run: { status: 'done' } }),
    );
    const recent = recentCards(cards, new Set(), now);
    expect(recent).toHaveLength(8);
    expect(ids(recent)[0]).toBe('done_9');
    expect(ids(recent)).not.toContain('done_0');
    expect(ids(recent)).not.toContain('done_1');
  });

  it('14 天前结束的不在内（Workbench 的概况里也没有）', () => {
    const old = card('old', { endedAt: new Date(now.getTime() - 15 * 86_400_000).toISOString(), run: { status: 'done' } });
    expect(recentCards([old], new Set(), now)).toEqual([]);
  });

  it('时间：今天写时刻，昨天写「昨天 时刻」，更早写日期', () => {
    expect(recentWhen(local(9, 5), now)).toBe('今天 09:05');
    expect(recentWhen(local(18, 15, 27), now)).toBe('昨天 18:15');
    expect(recentWhen(local(10, 31, 22), now)).toBe('10月22日');
  });
});

describe('项目一览', () => {
  const summary = (id: string, counts: number[], lastActivityAt: string | null): ProjectSummary => ({
    ...project({ id, name: id }),
    categoryCounts: ['backlog', 'todo', 'in_progress', 'in_review', 'done'].map((type, position) => ({
      categoryId: `cat_${id}_${type}`,
      type,
      name: type,
      position,
      count: counts[position] ?? 0,
    })),
    lastActivityAt,
    lastIssueCreatedAt: null,
  });

  it('Issue 总数、等你和在工作的数量，按最近动静从新到旧，没有 Issue 的排最后', () => {
    const summaries = [
      summary('empty', [0, 0, 0, 0, 0], null),
      summary('older', [1, 0, 0, 0, 2], local(9)),
      summary('newer', [3, 1, 2, 1, 4], local(14)),
    ];
    const cards = [
      card('w1', { projectId: 'newer', ...waitingOn('plan', 5) }),
      card('w2', { projectId: 'newer', ...waitingOn('question', 6) }),
      card('busy', { projectId: 'newer', run: { session: working('busy') } }),
      card('asking', {
        projectId: 'older',
        run: {
          session: asking('asking'),
          shelf: { reason: 'question', at: minutesAgo(9) },
        },
      }),
      // Shelved, the agent at work again by itself: it counts as at work.
      card('shelved_work', {
        projectId: 'older',
        run: {
          session: working('shelved_work'),
          shelf: { reason: 'plan', at: minutesAgo(9) },
        },
      }),
      // Queued for the main branch, no agent at work: not counted.
      card('queued', { projectId: 'older', run: { status: 'waiting', session: idle('queued') } }),
    ];
    const glances = projectGlances(summaries, cards, now);
    expect(glances.map((g) => [g.project.id, g.issues, g.waiting, g.working])).toEqual([
      ['newer', 11, 2, 1],
      ['older', 3, 0, 1],
      ['empty', 0, 0, 0],
    ]);
    expect(glances[0]!.lastActivityAt).toBe(local(14));
    expect(glances[2]!.lastActivityAt).toBeNull();
  });

  it('动静的时间：一小时内写几分钟前，今天写时刻，昨天写昨天，更早写日期', () => {
    expect(activityWhen(minutesAgo(0.5), now)).toBe('刚刚');
    expect(activityWhen(minutesAgo(12), now)).toBe('12 分钟前');
    expect(activityWhen(local(10, 7), now)).toBe('10:07');
    expect(activityWhen(local(18, 15, 27), now)).toBe('昨天');
    expect(activityWhen(local(10, 31, 22), now)).toBe('10月22日');
  });
});

describe('设备与额度', () => {
  it('Agent 那一行：Agent 名和套餐，套餐里重复的 Agent 名去掉', () => {
    expect(agentLine(agent('claude', { account: { label: 'r***', plan: 'Claude Max' } }))).toBe('Claude · Max');
    expect(agentLine(agent('codex', { account: { label: 'r***', plan: 'prolite' } }))).toBe('Codex · Pro Lite');
    expect(agentLine(agent('claude', { account: { label: 'r***' } }))).toBe('Claude');
    expect(agentLine(agent('claude', { account: null }))).toBe('Claude');
  });

  it('主设备还是子设备：项目的仓库在它上面是主设备；有别的主设备时才是子设备；还没有项目时都不写', () => {
    const master = device({ id: 'dsp_a', masterOf: ['prj_1'] });
    const sub = device({ id: 'dsp_b', masterOf: [] });
    expect(deviceRole(master, [master, sub])).toBe('主设备');
    expect(deviceRole(sub, [master, sub])).toBe('子设备');
    // A fresh install: one Mac, no project yet. It is nobody's sub-device.
    const only = device({ id: 'dsp_a', masterOf: [] });
    expect(deviceRole(only, [only])).toBeUndefined();
    expect(deviceRole(sub, [only, sub])).toBeUndefined();
  });

  it('重置时刻：今天写时刻，别的日子带日期', () => {
    expect(resetWhen(local(22, 10), now)).toBe('22:10');
    expect(resetWhen(local(9, 0, 30), now)).toBe('10月30日 09:00');
  });
});
