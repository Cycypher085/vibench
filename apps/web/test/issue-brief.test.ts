import { describe, expect, it } from 'vitest';
import type { Issue, IssueQueue, Session, UsageLimitView } from '../src/lib/api/types.ts';
import { categoryOfReasons } from '../src/lib/attention.ts';
import {
  briefSession,
  briefTime,
  briefWorkspace,
  infoSession,
  infoTime,
  lastUpdate,
  madeLabel,
  mergeWaits,
} from '../src/lib/issue-brief.ts';
import { sessionRowLamp } from '../src/lib/session-card.ts';
import { issue, session, worktree } from '../src/storybook/fixtures.ts';
import type { IssueChanges } from '../src/storybook/issue-changes.ts';

// The issue brief (issue header plan「5. Issue 概况」): one line on top of the issue column's content,
// what workspace, which session, when it last moved; and the top of Issue 信息, which says the same at length.

const NOW = new Date(2026, 10, 24, 12, 0).getTime();
const before = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const categoryOf = categoryOfReasons(undefined);

function queue(overrides: Partial<IssueQueue> = {}): IssueQueue {
  return {
    kind: 'execute',
    deviceId: 'dev_1',
    cwd: '/Users/me/Code/shop-api',
    since: before(20),
    auto: false,
    version: 1,
    sessionName: null,
    position: 2,
    blockers: [],
    failure: null,
    ...overrides,
  };
}

const HOLD = { since: before(180), queuedBehind: 1, deviceId: 'dev_1', cwd: '/Users/me/Code/shop-api' };

describe('概况的工作区那一项', () => {
  it('主分支没占用也没排队：写主分支', () => {
    expect(briefWorkspace(issue())).toEqual(['main']);
  });

  it('主分支占着：占用牌；排队中：排队牌；排队失败的不算排队', () => {
    expect(briefWorkspace(issue({ run: { mainHold: HOLD } }))).toEqual(['hold']);
    expect(briefWorkspace(issue({ run: { status: 'waiting', queue: queue() } }))).toEqual(['queued']);
    const failed = queue({ position: null, failure: { code: 'x', message: 'y', at: before(1) } });
    expect(briefWorkspace(issue({ run: { status: 'error', queue: failed } }))).toEqual(['main']);
  });

  it('worktree Issue：worktree 标签，还没创建、目录丢失也是；合并在排队时标签和排队牌并排', () => {
    expect(briefWorkspace(issue({ run: { workspace: 'worktree', worktree: worktree() } }))).toEqual(['worktree']);
    expect(briefWorkspace(issue({ run: { workspace: 'worktree', worktree: null, status: 'draft', session: null } }))).toEqual([
      'worktree',
    ]);
    expect(briefWorkspace(issue({ run: { workspace: 'worktree', worktree: worktree({ state: 'missing' }) } }))).toEqual([
      'worktree',
    ]);
    const merging = issue({
      run: {
        workspace: 'worktree',
        worktree: worktree(),
        queue: queue({ kind: 'merge', position: 1 }),
      },
    });
    expect(briefWorkspace(merging)).toEqual(['worktree', 'queued']);
  });
});

describe('概况的当前会话那一项', () => {
  it('还没启动的（没有会话）写还没启动', () => {
    expect(briefSession(issue({ run: { status: 'draft', session: null } }), categoryOf)).toEqual({ kind: 'none' });
  });

  it('当前会话的编号、名字和共几条', () => {
    const first = session({ id: 'ses_a', name: 'design', planMode: true });
    const second = session({ id: 'ses_b', name: 'rework' });
    const held = issue({ run: { session: second, sessions: [first, second] } });
    expect(briefSession(held, categoryOf)).toMatchObject({ kind: 'session', number: 2, name: 'rework', count: 2 });
  });

  it('等你时灯是原因所属分类的颜色，Agent 在工作时呼吸，和会话列表主会话那一行一样', () => {
    const waiting = issue({
      run: {
        attention: { reason: 'turn_end', since: before(11), note: null, reportId: null },
        session: session({ busy: false }),
      },
    });
    const brief = briefSession(waiting, categoryOf);
    expect(brief.kind === 'session' && brief.lamp).toEqual(sessionRowLamp(waiting, waiting.run.session!, categoryOf));
    expect(brief.kind === 'session' && brief.lamp.tone).toBe('cat-stopped');
    const working = issue({ run: { session: session({ busy: true }) } });
    const at = briefSession(working, categoryOf);
    expect(at.kind === 'session' && at.lamp).toMatchObject({ tone: 'work', breathe: true });
  });
});

describe('概况的时间那一项', () => {
  it('平常：Issue 和各条会话里最晚的一次更新，写多久之前', () => {
    const older = session({ id: 'ses_a', updatedAt: before(40) });
    const newer = session({ id: 'ses_b', updatedAt: before(5) });
    const held = issue({ updatedAt: before(30), run: { session: older, sessions: [newer, older] } });
    expect(lastUpdate(held)).toBe(before(5));
    expect(briefTime(held, NOW)).toEqual({ kind: 'updated', at: before(5), text: '5 分钟前更新' });
    expect(briefTime(issue({ updatedAt: before(0), run: { session: null, status: 'waiting' } }), NOW).text).toBe('刚刚更新');
    // An hour or more ago, the clock: a space between the figures and the word.
    expect(briefTime(issue({ updatedAt: before(90), run: { session: session({ updatedAt: before(120) }) } }), NOW).text).toBe(
      '10:30 更新',
    );
  });

  it('已结束：结束的那天，完成或取消；没记结束时间的不补造日期', () => {
    const doneAt = new Date(2026, 10, 22, 10, 2).toISOString();
    expect(briefTime(issue({ endedAt: doneAt, run: { status: 'done' } }), NOW)).toEqual({
      kind: 'ended',
      at: doneAt,
      text: '11月22日完成',
    });
    expect(briefTime(issue({ endedAt: before(30), run: { status: 'cancelled' } }), NOW).text).toBe('今天取消');
    expect(briefTime(issue({ endedAt: null, run: { status: 'done' } }), NOW)).toEqual({
      kind: 'ended',
      at: null,
      text: '已完成',
    });
  });

  it('草稿：创建时间', () => {
    const draft = issue({ createdAt: new Date(2026, 10, 24, 9, 12).toISOString(), run: { status: 'draft', session: null } });
    expect(briefTime(draft, NOW)).toEqual({ kind: 'created', at: draft.createdAt, text: '今天 09:12 创建' });
  });
});

describe('Issue 信息顶上那一块', () => {
  it('时间：多久之前更新，或哪天几点结束，后面是创建时间', () => {
    const created = new Date(2026, 10, 20, 16, 54).toISOString();
    expect(infoTime(issue({ createdAt: created, updatedAt: before(5), run: { session: null } }), NOW)).toEqual({
      lead: '5 分钟前更新',
      leadAt: before(5),
      made: '11月20日 16:54 创建',
    });
    const doneAt = new Date(2026, 10, 24, 10, 2).toISOString();
    expect(infoTime(issue({ endedAt: doneAt, createdAt: created, run: { status: 'done' } }), NOW)).toEqual({
      lead: '今天 10:02 完成',
      leadAt: doneAt,
      made: '11月20日 16:54 创建',
    });
    expect(infoTime(issue({ endedAt: null, createdAt: created, run: { status: 'cancelled' } }), NOW)).toMatchObject({ lead: '已取消', leadAt: null });
    // A draft too: editing it updates it, and when it was made follows.
    const draft = issue({ createdAt: created, updatedAt: before(2), run: { status: 'draft', session: null } });
    expect(infoTime(draft, NOW)).toEqual({ lead: '2 分钟前更新', leadAt: before(2), made: '11月20日 16:54 创建' });
  });

  it('会话：灯、编号和名字，加运行状况那句话；结束了写已结束', () => {
    const waiting = issue({
      run: {
        attention: { reason: 'turn_end', since: before(11), note: null, reportId: null },
        session: session({ name: 'design' }),
      },
    });
    expect(infoSession(waiting, NOW, categoryOf)).toMatchObject({
      kind: 'session',
      number: 1,
      name: 'design',
      line: '回合结束 · 等了 11 分钟',
    });
    const working = issue({ run: { session: session({ busy: true, createdAt: before(5) }) } });
    expect(infoSession(working, NOW, categoryOf)).toMatchObject({ line: 'Agent 在工作 · 已进行 5 分钟' });
    expect(infoSession(issue({ endedAt: before(3), run: { status: 'done' } }), NOW, categoryOf)).toMatchObject({
      line: '已结束',
    });
    expect(infoSession(issue({ run: { status: 'draft', session: null } }), NOW, categoryOf)).toEqual({ kind: 'none' });
  });

  it('会话：等额度时写重置时间和下一步，和待你处理里同一句；两个时间都不知道时照旧', () => {
    const at = (hours: number, minutes: number) => new Date(2026, 10, 24, hours, minutes).toISOString();
    const limit: UsageLimitView = { phase: 'waiting', hitAt: before(30), resetsAt: at(17, 0), window: 'five_hour', continueAt: at(17, 1), manualReason: null };
    const attention = { reason: 'usage_limit', since: before(30), note: null, reportId: null };
    const waiting = (usageLimit: UsageLimitView | null, held: IssueChanges = {}) =>
      issue({ ...held, run: { status: 'usage_limited', attention, session: session({ usageLimit }), ...held.run } });
    const line = (held: Issue) => (infoSession(held, NOW, categoryOf) as { line: string }).line;
    expect(line(waiting(limit))).toBe('等待额度 · 17:00 重置，约 17:01 自动继续');
    // The automatic wait, no attention item: the same.
    expect(line(waiting(limit, { run: { attention: null } }))).toBe('等待额度 · 17:00 重置，约 17:01 自动继续');
    expect(line(waiting({ ...limit, continueAt: null, manualReason: 'rearm_cap' }))).toBe(
      '等待额度 · 17:00 重置，需要手动继续：连续撞到额度',
    );
    expect(line(waiting({ ...limit, resetsAt: null }))).toBe('等待额度 · 约 17:01 自动继续');
    expect(line(waiting({ ...limit, phase: 'continuing' }))).toBe('等待额度 · 正在继续…');
    // Two minutes past its time and not continued: what the card says, without the reset gone by.
    const late = new Date(2026, 10, 24, 17, 4).getTime();
    expect((infoSession(waiting(limit), late, categoryOf) as { line: string }).line).toBe(
      '等待额度 · 已过重置时间，等设备连上后继续',
    );
    // Neither time known, or no wait on the session: as before.
    expect(line(waiting({ ...limit, resetsAt: null, continueAt: null, manualReason: 'reset_unknown' }))).toBe('等待额度 · 等了 30 分钟');
    expect(line(waiting(null))).toBe('等待额度 · 等了 30 分钟');
    expect(line(waiting(null, { run: { attention: null } }))).toBe('等待额度');
  });

  it('合并在排队：等谁释放主分支', () => {
    const holder = { id: 'iss_9', number: 112, title: '修复登录跳转', status: 'running', queued: false };
    expect(mergeWaits(queue({ kind: 'merge', blockers: [holder] }))).toBe('等 #112 释放主分支后合并');
    expect(mergeWaits(queue({ kind: 'merge', blockers: [holder, { ...holder, number: 115 }] }))).toBe(
      '等 #112、#115 释放主分支后合并',
    );
    expect(mergeWaits(queue({ kind: 'merge', blockers: [{ ...holder, queued: true }] }))).toBe('等排在前面的 Issue 之后合并');
  });

  it('ⓘ：哪天创建，今天的写今天', () => {
    expect(madeLabel(issue({ createdAt: new Date(2026, 10, 20, 16, 54).toISOString() }), NOW)).toBe('11月20日创建');
    expect(madeLabel(issue({ createdAt: before(30) }), NOW)).toBe('今天创建');
  });
});

// A fixed-seed draw of issues in every state, with sessions updated at any time.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const STATUSES = [
  'draft',
  'running',
  'waiting',
  'needs_attention',
  'pending_acceptance',
  'pending_merge',
  'error',
  'usage_limited',
  'done',
  'cancelled',
  'paused_unknown',
];
const REASONS = [
  'turn_end',
  'question',
  'plan',
  'error',
  'usage_limit',
  'verification_passed',
  'development_done',
  'unknown_reason',
];

function drawIssue(next: () => number): Issue {
  const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]!;
  const minutes = () => Math.floor(next() * 60 * 24 * 40);
  const status = pick(STATUSES);
  const count = status === 'draft' && next() < 0.8 ? 0 : Math.floor(next() * 4);
  const sessions: Session[] = Array.from({ length: count }, (_, index) =>
    session({
      id: `ses_${index}`,
      name: pick(['design', 'execution', 'rework', 'verification']),
      busy: next() < 0.3,
      status: pick(['running', 'stopped', 'failed', 'interrupted']),
      waitingForUser: next() < 0.2 ? 'question' : null,
      updatedAt: before(minutes()),
      createdAt: before(minutes() + 60),
    }),
  );
  return issue({
    endedAt: next() < 0.8 ? before(minutes()) : null,
    createdAt: before(minutes() + 60 * 24 * 41),
    updatedAt: before(minutes()),
    run: {
      status,
      session: sessions.at(-1) ?? null,
      sessions: next() < 0.5 ? sessions : [...sessions].reverse(),
      attention: next() < 0.4 ? { reason: pick(REASONS), since: before(minutes()), note: null, reportId: null } : null,
      workspace: next() < 0.4 ? 'worktree' : 'main',
      worktree: next() < 0.5 ? worktree({ state: pick(['active', 'missing', 'recycled']) }) : null,
      mainHold: next() < 0.2 ? HOLD : null,
      queue: next() < 0.2 ? queue({ position: next() < 0.8 ? 1 + Math.floor(next() * 3) : null }) : null,
    },
  });
}

const KIND_OF_STATUS = (status: string) =>
  status === 'draft' ? 'created' : status === 'done' || status === 'cancelled' ? 'ended' : 'updated';

describe('任何 Issue（固定种子生成）', () => {
  const next = rng(20261124);
  const drawn = Array.from({ length: 400 }, () => drawIssue(next));

  it('时间那一项的种类只由状态决定，文字不为空', () => {
    for (const held of drawn) {
      const time = briefTime(held, NOW);
      expect(time.kind, held.run.status).toBe(KIND_OF_STATUS(held.run.status));
      expect(time.text.length).toBeGreaterThan(0);
    }
  });

  it('「更新」取的是 Issue 和各条会话里最晚的那一次', () => {
    for (const held of drawn) {
      const times = [
        held.updatedAt,
        ...held.run.sessions.map((s) => s.updatedAt),
        ...(held.run.session ? [held.run.session.updatedAt] : []),
      ];
      const latest = lastUpdate(held);
      expect(times).toContain(latest);
      for (const time of times) expect(Date.parse(latest)).toBeGreaterThanOrEqual(Date.parse(time));
    }
  });

  it('当前会话的灯就是会话列表主会话那一行的灯，没有会话写还没启动', () => {
    for (const held of drawn) {
      const brief = briefSession(held, categoryOf);
      if (!held.run.session) expect(brief).toEqual({ kind: 'none' });
      else expect(brief.kind === 'session' && brief.lamp).toEqual(sessionRowLamp(held, held.run.session, categoryOf));
    }
  });

  it('工作区：worktree Issue 一定有 worktree 标签，写「主分支」时没有别的牌子', () => {
    for (const held of drawn) {
      const marks = briefWorkspace(held);
      expect(marks.includes('worktree')).toBe(held.run.workspace === 'worktree');
      if (marks.includes('main')) expect(marks).toEqual(['main']);
      expect(marks.length).toBeGreaterThan(0);
    }
  });
});
