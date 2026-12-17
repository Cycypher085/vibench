import { describe, expect, it } from 'vitest';
import {
  canSwitchWorktree, holderLabel, holderState, holdLine, isQueued, issuePlace, noHolderLine, opensQueue, projectQueue, QUEUE_RULE, queuedVersion, queueFailure,
  queuePlace, queueStarts, queueWhat, reclaimHint, releaseBlock, releaseConfirm, releaseNext, runNowConfirm, STRIP_CAP, stripBlocks, stripLabel, switchBlock,
  type QueuePlace,
} from '../src/lib/main-branch.ts';
import type { BranchHolder, Issue, IssueQueue } from '../src/lib/api/types.ts';
import { issue, session } from '../src/storybook/fixtures.ts';
import { withChanges } from '../src/storybook/issue-changes.ts';

const holder = (number: number, status: string, queued = false): BranchHolder => ({ id: `i${number}`, number, title: `标题${number}`, status, queued });
const queue = (over: Partial<IssueQueue> = {}): IssueQueue => ({
  kind: 'execute', deviceId: 'dsp_macmini', cwd: '/Users/me/Code/shop-api', since: '2026-11-12T00:00:00.000Z', auto: false, version: 2, sessionName: null, position: 2,
  blockers: [holder(12, 'running'), holder(15, 'waiting', true)], failure: null, ...over,
});

describe('排队的任务没能开始：设备自己的错误按设备说，和自动恢复失败一样（P49）', () => {
  const at = '2026-11-12T01:00:00.000Z';
  const LINES = 'iCloud Drive, waiting for permission: /Users/me/.claude/settings.json -> /Users/me/Library/Mobile Documents/com~apple~CloudDocs/s.json';

  it('隐私授权：哪台设备在等、怎么做（再点那里的按钮），摊开的是翻成中文的位置，没有英文原文', () => {
    const words = queueFailure({ code: 'privacy_pending', message: 'macOS is waiting for permission to access iCloud Drive', detail: LINES, at }, 'execute', 'MacBook Pro');
    expect(words).toMatchObject({
      code: 'privacy_pending',
      reason: 'MacBook Pro 在等你允许 vibench 访问「iCloud 云盘」',
      detail: 'iCloud 云盘，在等授权：/Users/me/.claude/settings.json → /Users/me/Library/Mobile Documents/com~apple~CloudDocs/s.json',
    });
    expect(words.hint).toContain('点「允许」，再点「执行 Plan」');
    expect(words.raw).toBeUndefined();
    expect(queueFailure({ code: 'privacy_denied', message: 'denied', detail: 'Documents, denied: /Users/me/Documents/x', at }, 'merge', 'Atlas').hint)
      .toContain('打开「文稿」，再点「Merge」');
  });

  it('意外错误：说是哪台设备，英文原文不摊开，收进诊断信息', () => {
    const words = queueFailure({ code: 'internal_error', message: 'Query closed before response received', at }, 'start', 'Atlas');
    expect(words).toMatchObject({ code: 'internal_error', reason: 'Atlas 上出了意外错误', detail: null, raw: 'Query closed before response received' });
    expect(words.hint).toContain('vibench logs dispatcher');
  });

  it('不知道设备名时说「设备」；不认识的种类说「再试一次」', () => {
    expect(queueFailure({ code: 'privacy_pending', message: 'm', detail: LINES, at }, 'session').reason).toBe('设备在等你允许 vibench 访问「iCloud 云盘」');
    expect(queueFailure({ code: 'privacy_pending', message: 'm', detail: LINES, at }, 'later', 'Atlas').hint).toContain('再试一次');
  });

  it('别的错误码照旧：没有说法，原文和错误码摊开', () => {
    expect(queueFailure({ code: 'claude_not_authenticated', message: 'Claude Code 没有登录', detail: '在主机上运行 claude 登录后再启动', at }, 'start', 'Atlas'))
      .toEqual({ code: 'claude_not_authenticated', detail: 'Claude Code 没有登录\n在主机上运行 claude 登录后再启动' });
    expect(queueFailure({ code: 'worktree_missing', message: '', at }, 'start', 'Atlas')).toEqual({ code: 'worktree_missing', detail: null });
  });
});

describe('挡住它的 Issue', () => {
  it('持有者写状态，排在前面的写排队中', () => {
    expect(holderLabel(holder(12, 'pending_acceptance'))).toBe('#12 标题12');
    expect(holderState(holder(12, 'pending_acceptance'))).toBe('待验收');
    expect(holderState(holder(15, 'waiting', true))).toBe('排队中');
  });
});

describe('排队', () => {
  it('第几位；不知道第几位时只写排队中', () => {
    expect(queuePlace(queue())).toBe('排队中 · 第 2 位');
    expect(queuePlace(queue({ position: null }))).toBe('排队中');
  });
  it('四种要做的事', () => {
    expect(queueWhat(queue())).toBe('执行 plan V2');
    expect(queueWhat(queue({ kind: 'start' }))).toBe('启动');
    expect(queueWhat(queue({ kind: 'session', sessionName: 'rework' }))).toBe('新建会话 rework');
    expect(queueWhat(queue({ kind: 'merge', auto: true }))).toBe('自动合并');
  });
  it('立即开始：说出会和谁同时写', () => {
    expect(runNowConfirm(queue())).toContain('#12');
    expect(runNowConfirm(queue())).not.toContain('#15');
    expect(runNowConfirm(queue({ blockers: [holder(15, 'waiting', true)] }))).toContain('不再等');
  });
});

describe('排队块里说轮到时做什么', () => {
  it('自动合并不写成「自动自动合并」', () => {
    expect(queueStarts(queue({ kind: 'merge', version: null, auto: true }))).toBe('在等主分支：前面的 Issue 结束、验证通过或释放后，自动合并。');
    expect(queueStarts(queue())).toBe('在等主分支：前面的 Issue 结束、验证通过或释放后，自动执行 plan V2。');
    expect(queueStarts(queue({ kind: 'session', version: null, sessionName: '返工' }))).toBe('在等主分支：前面的 Issue 结束、验证通过或释放后，自动新建会话 返工。');
  });
});

describe('排队执行的那一版', () => {
  it('在排队执行时是它的版本号；别的排队、失败的、没在排队的都没有', () => {
    expect(queuedVersion(issue({ run: { status: 'waiting', queue: queue() } }))).toBe(2);
    expect(queuedVersion(issue({ run: { status: 'waiting', queue: queue({ kind: 'session', version: null }) } }))).toBeUndefined();
    expect(queuedVersion(issue({ run: { status: 'running', queue: queue({ position: null, failure: { code: 'x', message: 'y', at: '' } }) } }))).toBeUndefined();
    expect(queuedVersion(issue({ run: { status: 'running' } }))).toBeUndefined();
    expect(queuedVersion(undefined)).toBeUndefined();
  });
});

describe('持有', () => {
  const now = Date.parse('2026-11-12T03:00:00.000Z');
  const hold = (queuedBehind: number) => ({ since: '2026-11-12T00:00:00.000Z', queuedBehind, deviceId: 'dsp_macmini', cwd: '/r' });
  it('只写占了多久，不写有几个 Issue 在等它', () => {
    expect(holdLine({ run: { mainHold: hold(2) } }, now)).toBe('占用主分支 · 3 小时');
    expect(holdLine({ run: { mainHold: hold(0) } }, now)).toBe('占用主分支 · 3 小时');
    expect(holdLine({ run: { mainHold: null } }, now)).toBeUndefined();
  });
  it('标签的读屏说法写全：它的情况，再说打开主分支排队', () => {
    expect(opensQueue('排队中 · 第 2 位')).toBe('排队中 · 第 2 位，打开主分支排队');
    expect(opensQueue(holdLine({ run: { mainHold: hold(0) } }, now)!)).toBe('占用主分支 · 3 小时，打开主分支排队');
  });
  it('释放的确认：有人等时先说队首会开始', () => {
    expect(releaseConfirm({ run: { mainHold: hold(1) } })).toMatch(/^释放后，排在最前面的 Issue 会马上开始。之后/);
    expect(releaseConfirm({ run: { mainHold: hold(0) } })).toMatch(/^之后这个 Issue/);
  });
  it('Agent 在工作或 Reporter 在整理时不能释放，在等提问时可以', () => {
    const s = session({ busy: true, waitingForUser: null });
    const i = issue({ run: { session: s, sessions: [s] } });
    expect(releaseBlock(i)).toContain('Agent');
    s.waitingForUser = 'question';
    expect(releaseBlock(i)).toBeUndefined();
  });
  it('已释放时给改代码的会话写消息才提示', () => {
    const s = session({ writesCode: true });
    const released = issue({ run: { workspace: 'main', status: 'pending_acceptance', mainReleasedAt: '2026-11-12T00:00:00.000Z', session: s, sessions: [s] } });
    expect(reclaimHint(released, s)).toContain('重新占用');
    expect(reclaimHint(released, { writesCode: false })).toBeUndefined();
    expect(reclaimHint(withChanges(released, { run: { mainReleasedAt: null } }), s)).toBeUndefined();
    expect(reclaimHint(withChanges(released, { run: { status: 'done' } }), s)).toBeUndefined();
  });
});

describe('改成 worktree', () => {
  it('只给已开始且没结束的主分支 Issue 切换', () => {
    expect(canSwitchWorktree(issue({ run: { workspace: 'main', session: session() } }))).toBe(true);
    expect(canSwitchWorktree(issue({ run: { status: 'done' } }))).toBe(false);
  });
  it('工作中禁用，等 plan 放行；离线有说明', () => {
    const s = session({ busy: true, waitingForUser: null });
    const i = issue({ run: { session: s, sessions: [s] } });
    expect(switchBlock(i, s.deviceId!, true)).toContain('Agent');
    s.waitingForUser = 'plan';
    expect(switchBlock(i, s.deviceId!, true)).toBeUndefined();
    expect(switchBlock(i, s.deviceId!, false)).toContain('离线');
  });
});

describe('整个项目的主分支排队', () => {
  const REPO = '/Users/me/Code/shop-api';
  const OTHER = '/Users/me/src/shop-api';
  const project = { deviceId: 'dsp_macmini', path: REPO };
  const at = (minutes: number) => new Date(Date.parse('2026-11-12T00:00:00.000Z') + minutes * 60_000).toISOString();
  const holding = (number: number, since: number, place = { deviceId: 'dsp_macmini', cwd: REPO }): Issue =>
    issue({ id: `i${number}`, number, run: { status: 'running', mainHold: { since: at(since), queuedBehind: 0, ...place } } });
  const waiting = (number: number, position: number | null, place = { deviceId: 'dsp_macmini', cwd: REPO }): Issue =>
    issue({ id: `i${number}`, number, run: { status: position === null ? 'error' : 'waiting', queue: queue({ ...place, position, blockers: [], failure: position === null ? { code: 'x', message: 'y', at: at(0) } : null }) } });
  const numbers = (places: QueuePlace[]) => places.map((place) => ({ at: `${place.deviceId}:${place.cwd}`, holders: place.holders.map((each) => each.number), queued: place.queued.map((each) => each.number) }));

  it('按目录分组：占用者按占用的先后，排队的按顺位；排队失败的、没排队也没占用的都不算', () => {
    const issues = [waiting(90, 3), holding(84, 10), waiting(86, 1), issue({ id: 'i1', number: 1 }), waiting(87, 2), waiting(70, null), holding(91, 40)];
    expect(numbers(projectQueue(issues, project))).toEqual([{ at: `dsp_macmini:${REPO}`, holders: [84, 91], queued: [86, 87, 90] }]);
  });

  it('只有排队、没有占用的目录也在；什么都没有时是空的', () => {
    expect(numbers(projectQueue([waiting(86, 1)], project))).toEqual([{ at: `dsp_macmini:${REPO}`, holders: [], queued: [86] }]);
    expect(projectQueue([issue(), waiting(70, null)], project)).toEqual([]);
  });

  it('多处目录：打开卡片的 Issue 那处在最前，然后是主设备上的项目目录，其余按设备', () => {
    const sub = { deviceId: 'dsp_air', cwd: OTHER };
    const elsewhere = { deviceId: 'dsp_macmini', cwd: '/tmp/shop' };
    const issues = [holding(79, 0, sub), waiting(80, 1, sub), holding(84, 10), waiting(86, 1), waiting(95, 1, elsewhere)];
    expect(numbers(projectQueue(issues, project)).map((place) => place.at)).toEqual([`dsp_macmini:${REPO}`, `dsp_air:${OTHER}`, 'dsp_macmini:/tmp/shop']);
    expect(numbers(projectQueue(issues, project, sub)).map((place) => place.at)).toEqual([`dsp_air:${OTHER}`, `dsp_macmini:${REPO}`, 'dsp_macmini:/tmp/shop']);
  });

  it('一个 Issue 所在的目录：占着的那处，否则排队的那处；排队失败的没有', () => {
    const sub = { deviceId: 'dsp_air', cwd: OTHER };
    expect(issuePlace(holding(84, 0, sub))).toEqual(sub);
    expect(issuePlace(waiting(86, 1))).toEqual({ deviceId: 'dsp_macmini', cwd: REPO });
    expect(issuePlace(withChanges(holding(84, 0, sub), { run: { queue: queue({ position: 1 }) } }))).toEqual(sub);
    expect(issuePlace(waiting(70, null))).toBeUndefined();
    expect(issuePlace(issue())).toBeUndefined();
    expect([waiting(86, 1), waiting(70, null), holding(84, 0)].map(isQueued)).toEqual([true, false, false]);
  });

  it('同时占用又排队的 Issue 两处都在', () => {
    const both = withChanges(holding(79, 0, { deviceId: 'dsp_air', cwd: OTHER }), { run: { queue: queue({ position: 1, blockers: [] }) } });
    expect(numbers(projectQueue([both, holding(84, 10)], project))).toEqual([
      { at: `dsp_macmini:${REPO}`, holders: [84], queued: [79] },
      { at: `dsp_air:${OTHER}`, holders: [79], queued: [] },
    ]);
  });

  describe('排队条的方块', () => {
    const place = (holders: Issue[], queued: Issue[]): QueuePlace => ({ deviceId: 'dsp_macmini', cwd: REPO, holders, queued });
    const kinds = (blocks: ReturnType<typeof stripBlocks>) => blocks.map((block) => (block.kind === 'more' ? `+${block.count}` : block.kind === 'none' ? '–' : `${block.kind}#${block.issue.number}`));

    it('占用者实心在前，排队的按顺位', () => {
      expect(kinds(stripBlocks(place([holding(84, 0)], [waiting(86, 1), waiting(87, 2)])))).toEqual(['hold#84', 'queued#86', 'queued#87']);
    });
    it('两个占用者两块实心；只有占用者时只有一块', () => {
      expect(kinds(stripBlocks(place([holding(84, 0), holding(91, 5)], [waiting(86, 1)])))).toEqual(['hold#84', 'hold#91', 'queued#86']);
      expect(kinds(stripBlocks(place([holding(84, 0)], [])))).toEqual(['hold#84']);
    });
    it('没有占用者、却有 Issue 在排：第一块是虚线空块', () => {
      expect(kinds(stripBlocks(place([], [waiting(86, 1)])))).toEqual(['–', 'queued#86']);
    });
    it(`排队的最多画 ${STRIP_CAP} 块，再多的写 +N`, () => {
      const queued = [1, 2, 3, 4, 5, 6, 7].map((position) => waiting(100 + position, position));
      expect(kinds(stripBlocks(place([holding(84, 0)], queued)))).toEqual(['hold#84', 'queued#101', 'queued#102', 'queued#103', 'queued#104', 'queued#105', '+2']);
      expect(kinds(stripBlocks(place([], queued.slice(0, 5))))).toEqual(['–', 'queued#101', 'queued#102', 'queued#103', 'queued#104', 'queued#105']);
    });
  });

  it('排队条的读屏说法：谁占用、谁在排队；多处目录前面写设备名', () => {
    const name = (deviceId: string) => (deviceId === 'dsp_air' ? 'MacBook Air' : 'Mac mini');
    const one = projectQueue([holding(84, 0), waiting(86, 1), waiting(87, 2), waiting(90, 3)], project);
    expect(stripLabel(one, name)).toBe('主分支排队：#84 占用，#86、#87、#90 在排队，打开排队卡片');
    expect(stripLabel(projectQueue([holding(84, 0)], project), name)).toBe('主分支排队：#84 占用，没有 Issue 在排队，打开排队卡片');
    const two = projectQueue([waiting(86, 1), holding(79, 0, { deviceId: 'dsp_air', cwd: OTHER })], project);
    expect(stripLabel(two, name)).toBe('主分支排队：Mac mini 没有 Issue 占用，#86 在排队；MacBook Air #79 占用，没有 Issue 在排队，打开排队卡片');
  });

  it('释放区：释放后谁开始，没人等时说没有', () => {
    expect(releaseNext({ deviceId: 'dsp_macmini', cwd: REPO, holders: [], queued: [waiting(86, 1), waiting(87, 2)] })).toBe('释放后 #86 马上开始');
    expect(releaseNext({ deviceId: 'dsp_macmini', cwd: REPO, holders: [], queued: [] })).toBe('没有 Issue 在等它');
    expect(releaseNext(undefined)).toBe('没有 Issue 在等它');
  });

  it('没有占用者：设备离线时说上线后谁开始', () => {
    const queued = { deviceId: 'dsp_macmini', cwd: REPO, holders: [], queued: [waiting(86, 1)] };
    expect(noHolderLine(queued, { name: 'Atlas', online: false })).toBe('没有 Issue 占用。Atlas 离线，上线后 #86 开始');
    expect(noHolderLine(queued, { name: 'Atlas', online: true })).toBe('没有 Issue 占用');
    expect(noHolderLine(queued, undefined)).toBe('没有 Issue 占用');
    expect(noHolderLine({ ...queued, queued: [] }, { name: 'Atlas', online: false })).toBe('没有 Issue 占用');
  });

  it('卡片底部的规则', () => {
    expect(QUEUE_RULE).toBe('前面的 Issue 结束、验证通过或释放后，按顺序自动开始');
  });
});
