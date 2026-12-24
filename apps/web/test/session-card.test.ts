import { describe, expect, it } from 'vitest';
import type { IssueItem } from '../src/lib/api/types.ts';
import { categoryOfReasons } from '../src/lib/attention.ts';
import {
  firstMessageOf,
  lastResult,
  liveTail,
  mainSessionStanding,
  sessionInfo,
  sessionLamp,
  sessionRowLamp,
  sessionSpan,
  sessionTitle,
  shortModel,
  summarySentence,
  titleClearedHint,
  waitingText,
} from '../src/lib/session-card.ts';
import { issue, session, Timeline } from '../src/storybook/fixtures.ts';

// The session list of the Workbench's issue column and the card of the session opened in it (the
// issue column spec「会话」; the M1 spec's「小卡片」 rewritten as this card): each row's lamp and info,
// and on the card the title, the result of the last turn, what claude does now and what waits for
// the user, all worked out from the session and its timeline.

const QUESTIONS = {
  questions: [
    {
      question: '登录状态保存在哪里？',
      header: '存储',
      multiSelect: false,
      options: [{ label: 'Cookie', description: '' }],
    },
    { question: '要不要限流？', header: '限流', multiSelect: false, options: [{ label: '要', description: '' }] },
    { question: '密码怎么存？', header: '密码', multiSelect: false, options: [{ label: 'bcrypt', description: '' }] },
  ],
};

describe('会话列表每一行的灯', () => {
  it('工作中是「工作中」的灯（默认蓝）并呼吸，启动中也是', () => {
    expect(sessionLamp(session({ status: 'running', busy: true }))).toEqual({
      tone: 'work',
      breathe: true,
      label: '工作中',
    });
    expect(sessionLamp(session({ status: 'starting', busy: true }))).toEqual({
      tone: 'work',
      breathe: true,
      label: '启动中',
    });
  });

  it('空闲是白灯；等你回答是「等你」的灯（默认琥珀），不是白灯', () => {
    expect(sessionLamp(session({ status: 'running', busy: false }))).toEqual({
      tone: 'idle',
      breathe: false,
      label: '空闲',
    });
    expect(sessionLamp(session({ status: 'running', busy: true, waitingForUser: 'question' }))).toEqual({
      tone: 'ask',
      breathe: false,
      label: '等你回答',
    });
  });

  it('出错是红灯：进程异常结束，或者主会话出错而进程还在', () => {
    expect(sessionLamp(session({ status: 'failed', busy: false }))).toEqual({
      tone: 'fault',
      breathe: false,
      label: '出错',
    });
    expect(sessionLamp(session({ status: 'running', busy: false }), true)).toEqual({
      tone: 'fault',
      breathe: false,
      label: '出错',
    });
    // Once claude is at it again the issue's error is on its way out: it works.
    expect(sessionLamp(session({ status: 'running', busy: true }), true)).toMatchObject({
      tone: 'work',
      breathe: true,
    });
  });

  it('进程不在了是灭灯：正常结束、中断，不认识的状态也是', () => {
    for (const status of ['ended', 'interrupted', 'someday']) {
      expect(sessionLamp(session({ status, busy: false }))).toEqual({ tone: 'off', breathe: false, label: '已停止' });
    }
  });

  it('暂停连接（Dispatcher 重启或空闲释放后等你）：灭灯不呼吸，读作「暂停连接」；只认已中断的', () => {
    const paused = { tone: 'off', breathe: false, label: '暂停连接' };
    expect(sessionLamp(session({ status: 'interrupted', busy: false, paused: true }))).toEqual(paused);
    expect(sessionLamp(session({ status: 'interrupted', busy: false, paused: true, waitingForUser: 'question' }))).toEqual(paused);
    expect(sessionLamp(session({ status: 'ended', busy: false, paused: true }))).toMatchObject({ label: '已停止' });
  });

  it('暂停连接的主会话在会话列表里：灯是在等的事的分类，字仍是「暂停连接」', () => {
    const paused = session({ status: 'interrupted', busy: false, paused: true, waitingForUser: 'plan' });
    const waiting = issue({ run: { attention: { reason: 'plan', since: '2026-11-15T05:00:00.000Z', note: null, reportId: null }, session: paused } });
    expect(sessionRowLamp(waiting, paused, categoryOfReasons(undefined))).toEqual({ tone: 'cat-decide', breathe: false, label: '暂停连接' });
  });
});

describe('卡片的 title：Title → Goal → 第一条消息的首个非空行，和 Agent 那边（shownTitle）一样', () => {
  it('有 title 就用它，有 Goal 也是', () => {
    expect(sessionTitle(session({ title: '修正登录失败的计数' }), '第一条消息')).toBe('修正登录失败的计数');
    expect(sessionTitle(session({ title: '修正登录失败的计数', goal: '改计数' }), '第一条消息')).toBe('修正登录失败的计数');
  });

  it('没有 title、有 Goal：显示 Goal，换行都变成空格、去掉首尾空白，前 100 个字符（按看到的数），超出写 …', () => {
    expect(sessionTitle(session({ title: null, goal: '把手机端筛选改成单选，给我看两种布局' }), undefined)).toBe(
      '把手机端筛选改成单选，给我看两种布局',
    );
    expect(sessionTitle(session({ title: '  ', goal: ' 第一行\r\n第二行\r第三行\u2028第四行\n ' }), undefined)).toBe(
      '第一行 第二行 第三行 第四行',
    );
    expect(sessionTitle(session({ title: null, goal: '改'.repeat(100) }), undefined)).toBe('改'.repeat(100));
    expect(sessionTitle(session({ title: null, goal: `${'😀'.repeat(100)}多` }), undefined)).toBe(`${'😀'.repeat(100)}…`);
  });

  it('Goal 只有空白（不该有，旧数据也没有）：当作没有，退到第一条消息', () => {
    expect(sessionTitle(session({ title: null, goal: ' \n' }), '修登录')).toBe('修登录');
  });

  it('都没有（以前的会话、清空了的）：第一条消息的首个非空行，去掉首尾空白，前 100 个字符', () => {
    expect(sessionTitle(session({ title: null, goal: null }), '\n  给项目加上登录接口：用户名和密码登录。\n写完跑一遍测试。')).toBe(
      '给项目加上登录接口：用户名和密码登录。',
    );
    expect(sessionTitle(session({ title: '   ', goal: null }), 'Implement the following plan:\n\n# 登录')).toBe(
      'Implement the following plan:',
    );
    expect(sessionTitle(session({ title: null, goal: null }), `${'字'.repeat(101)}\n下一行`)).toBe(`${'字'.repeat(100)}…`);
  });

  it('第一条消息按所有换行切：单独的 CR、U+2028、U+2029 之后的不算第一行', () => {
    for (const cut of ['\r', '\r\n', '\u2028', '\u2029'])
      expect(sessionTitle(session({ title: null, goal: null }), ` ${cut}首行${cut}下段`)).toBe('首行');
  });

  it('都没有时不编一个', () => {
    expect(sessionTitle(session({ title: null, goal: null }), undefined)).toBeUndefined();
    expect(sessionTitle(session({ title: null, goal: null }), ' \n ')).toBeUndefined();
  });

  it('改 title 时的提示：有 Goal 的会话清空后显示 Goal；没有的显示第一条消息的首个非空行', () => {
    expect(titleClearedHint(session({ goal: '只修计数' }))).toBe('回车保存，Esc 取消。清空后显示 Goal。');
    for (const goal of [null, ' \n '])
      expect(titleClearedHint(session({ goal }))).toBe('回车保存，Esc 取消。清空后显示第一条消息的首个非空行。');
  });

  it('第一条消息：从会话开头读到的条目里第一条消息，Server 代发的也算', () => {
    const merge = new Timeline().user('You are in the merge phase', { origin: 'merge' }).started().user('再看看');
    expect(firstMessageOf(merge.items)?.text).toBe('You are in the merge phase');
    expect(firstMessageOf(new Timeline().started().text('你好').items)).toBeUndefined();
  });
});

describe('卡片的结果：最后一个结束了的回合', () => {
  it('回合结束，Agent 最后一段话的第一行，去掉 Markdown 记号', () => {
    const timeline = new Timeline()
      .user('做吧')
      .started()
      .text('先看看')
      .tool('Read', 'src/auth.ts')
      .text('## 做完了\n\n**登录**接口已经加上，`pnpm test` 通过。')
      .turnEnd();
    expect(lastResult(timeline.items)).toEqual({ tone: 'done', label: '回合结束', words: '做完了' });
  });

  it('出错、被打断、额度用完各有各的灯和说法：打断不是出错，灯是熄灭的', () => {
    const error = new Timeline().user('做吧').text('试一下').turnEnd('error');
    expect(lastResult(error.items)).toMatchObject({ tone: 'fault', label: '回合出错', words: '试一下' });
    const interrupted = new Timeline().user('做吧').tool('Bash', 'pnpm test').interrupt().turnEnd('interrupted');
    expect(lastResult(interrupted.items)).toEqual({ tone: 'off', label: '已被你打断', words: undefined });
    const limited = new Timeline().user('做吧').text('还差一点').turnEnd('usage_limit');
    expect(lastResult(limited.items)).toMatchObject({ tone: 'off', label: '额度用完', words: '还差一点' });
  });

  it('正在进行的回合不算；额度用完后的空结束、进程停止这种不算回合的块也不算', () => {
    const timeline = new Timeline()
      .user('做吧')
      .text('第一回合的话')
      .turnEnd()
      .turnEnd('usage_limit')
      .ended('stopped')
      .user('接着做')
      .text('第二回合进行中');
    expect(lastResult(timeline.items)).toEqual({ tone: 'done', label: '回合结束', words: '第一回合的话' });
  });

  it('进程在回合中途停了：回合以进程停止结束', () => {
    const timeline = new Timeline().user('做吧').tool('Bash', 'pnpm test', 'unfinished').ended('stopped');
    expect(lastResult(timeline.items)).toEqual({ tone: 'off', label: '进程已停止', words: undefined });
  });

  it('还没有回合结束：没有结果', () => {
    expect(lastResult(new Timeline().user('做吧').started().text('看看').items)).toBeUndefined();
    expect(lastResult([])).toBeUndefined();
  });
});

describe('卡片的结果：有总结时是总结的第一句（M2）', () => {
  const found = {
    status: 'found',
    path: 'kb/sessions/2026-10-24-login.md',
    text: '---\ncreated: 2026-10-24\n---\n\n# 登录接口\n\n做完了。',
    firstSentence: '登录接口',
    truncated: false,
    readAt: '2026-10-24T10:05:00.000Z',
    error: null,
  };

  it('用 Server 算好的 firstSentence，原样，Web 不自己从全文里取', () => {
    expect(summarySentence(session({ summary: found }))).toBe('登录接口');
    expect(summarySentence(session({ summary: { ...found, firstSentence: '  第一句。' } }))).toBe('  第一句。');
  });

  it('没有总结、还没读到全文、全文里没有文字（firstSentence 为 null）：仍是最后一个回合的结果', () => {
    expect(summarySentence(session())).toBeUndefined();
    expect(
      summarySentence(
        session({ summary: { ...found, status: 'not_found', path: null, text: null, firstSentence: null } }),
      ),
    ).toBeUndefined();
    expect(
      summarySentence(session({ summary: { ...found, text: '---\na: 1\n---\n', firstSentence: null } })),
    ).toBeUndefined();
  });

  it('只看 firstSentence 在不在：重新读文件出错、正在重新找时，留着上次读到的那一句', () => {
    expect(summarySentence(session({ summary: { ...found, status: 'failed', error: 'ENOENT' } }))).toBe('登录接口');
    expect(summarySentence(session({ summary: { ...found, status: 'locating' } }))).toBe('登录接口');
  });
});

describe('卡片的尾行：会话正在做什么', () => {
  it('最新的一步是工具调用：工具名和关键参数', () => {
    const timeline = new Timeline().user('做吧').text('先跑测试').tool('Bash', 'pnpm test', 'running');
    expect(liveTail(timeline.items)).toEqual({ kind: 'tool', name: 'Bash', summary: 'pnpm test' });
  });

  it('最新的一步是正文：它的第一行', () => {
    const timeline = new Timeline().user('做吧').tool('Read', 'a.ts').text('\n- 改好了 `a.ts`\n- 还有 b.ts');
    expect(liveTail(timeline.items)).toEqual({ kind: 'text', text: '改好了 a.ts' });
  });

  it('回合已经结束，或者新的回合还没有一步：没有尾行', () => {
    expect(liveTail(new Timeline().user('做吧').text('好了').turnEnd().items)).toBeUndefined();
    expect(liveTail(new Timeline().user('做吧').text('好了').turnEnd().user('再来').items)).toBeUndefined();
  });
});

describe('卡片的等你回答', () => {
  const plan: IssueItem[] = [
    {
      id: 'ii_1',
      issueId: 'iss_1',
      type: 'plan',
      name: null,
      createdAt: '2026-10-24T08:00:00.000Z',
      updatedAt: '2026-10-24T08:00:00.000Z',
      versions: [],
    },
  ];

  it('提问：几个问题', () => {
    const timeline = new Timeline().user('做吧').request('AskUserQuestion', QUESTIONS);
    expect(waitingText(session({ waitingForUser: 'question' }), timeline.items, undefined)).toBe('等你回答：3 个问题');
  });

  it('plan：哪一版待审阅', () => {
    const timeline = new Timeline()
      .user('做吧')
      .request('ExitPlanMode', { plan: '# 登录\n先做 V1' }, 'answered')
      .request('ExitPlanMode', { plan: '# 登录\n再做 V2' });
    const items = [
      {
        ...plan[0]!,
        versions: timeline.issueItems[0]!.versions.map((held) => ({ ...held, state: 'pending' as const })),
      },
    ];
    expect(waitingText(session({ waitingForUser: 'plan' }), timeline.items, items)).toBe('Plan V2 待审阅');
    // The version is not read yet: which one is not known.
    expect(waitingText(session({ waitingForUser: 'plan' }), timeline.items, plan)).toBe('Plan 待审阅');
  });

  it('别的请求、或者读到的条目里找不到那个请求：只说等你处理、等你回答', () => {
    expect(waitingText(session({ waitingForUser: 'other' }), [], undefined)).toBe('等你处理');
    expect(waitingText(session({ waitingForUser: 'question' }), [], undefined)).toBe('等你回答');
  });

  it('不在等你时什么都不说', () => {
    const timeline = new Timeline().user('做吧').request('AskUserQuestion', QUESTIONS);
    expect(waitingText(session({ waitingForUser: null }), timeline.items, undefined)).toBeUndefined();
  });
});

describe('卡片的时长', () => {
  const now = Date.parse('2026-10-24T10:00:00.000Z');

  it('结束了的会话：从开始到结束', () => {
    const ended = session({
      createdAt: '2026-10-24T09:00:00.000Z',
      endedAt: '2026-10-24T09:42:00.000Z',
      status: 'ended',
    });
    expect(sessionSpan(ended, now)).toBe(42 * 60_000);
  });

  it('还在进行：算到现在', () => {
    const running = session({ createdAt: '2026-10-24T09:30:00.000Z', endedAt: null });
    expect(sessionSpan(running, now)).toBe(30 * 60_000);
  });
});

describe('会话行的 info：模型 • 时长（几点起）', () => {
  /** A local time today, the day the tests take as now. */
  const at = (day: number, hour: number, minute: number) => new Date(2026, 9, day, hour, minute).toISOString();
  const now = Date.parse(at(24, 11, 12));

  it('模型写简称：去掉开头的 claude-，别的原样', () => {
    expect(shortModel('claude-opus-5-5')).toBe('opus-5-5');
    expect(shortModel('claude-sonnet-5-5[1m]')).toBe('sonnet-5-5[1m]');
    expect(shortModel('gpt-5.5-codex')).toBe('gpt-5.5-codex');
    // Only the start: a name that has claude- further in keeps it.
    expect(shortModel('my-claude-model')).toBe('my-claude-model');
  });

  it('模型取配置的那个；没有配置（以前的会话）时取观测到的', () => {
    expect(sessionInfo(session({ model: 'claude-opus-5-5', observedModel: 'claude-sonnet-5-5' }), now).model).toBe('opus-5-5');
    expect(sessionInfo(session({ model: null, observedModel: 'claude-sonnet-5-5' }), now).model).toBe('sonnet-5-5');
    expect(sessionInfo(session({ agent: 'codex', model: 'gpt-5.5-codex' }), now).model).toBe('gpt-5.5-codex');
  });

  it('两个都没有：写 Agent 的名字，不编一个模型', () => {
    expect(sessionInfo(session({ model: null, observedModel: null }), now).model).toBe('Claude Code');
    expect(sessionInfo(session({ agent: 'codex', model: undefined, observedModel: undefined }), now).model).toBe('Codex');
    expect(sessionInfo(session({ agent: undefined, model: null, observedModel: null }), now).model).toBe('Claude Code');
  });

  it('还在进行：已进行多久，算到现在；几点起', () => {
    const running = session({ createdAt: at(24, 11, 0), endedAt: null });
    expect(sessionInfo(running, now)).toEqual({ model: 'opus-5-5', span: '12 分钟', startedAt: '11:00' });
    expect(sessionInfo(running, now + 60 * 60_000).span).toBe('1 小时 12 分');
  });

  it('结束了：用了多久，不再跟着时间走', () => {
    const ended = session({ createdAt: at(24, 9, 0), endedAt: at(24, 9, 42), status: 'ended' });
    expect(sessionInfo(ended, now)).toEqual({ model: 'opus-5-5', span: '42 分钟', startedAt: '09:00' });
    expect(sessionInfo(ended, now + 60 * 60_000).span).toBe('42 分钟');
  });

  it('不是今天开始的：带上日期，刚过午夜也一样；不是今年的只写日期', () => {
    expect(sessionInfo(session({ createdAt: at(23, 23, 50) }), now).startedAt).toBe('10月23日 23:50');
    const justAfterMidnight = Date.parse(at(24, 0, 10));
    expect(sessionInfo(session({ createdAt: at(23, 23, 50) }), justAfterMidnight)).toEqual({
      model: 'opus-5-5',
      span: '20 分钟',
      startedAt: '10月23日 23:50',
    });
    expect(sessionInfo(session({ createdAt: new Date(2025, 11, 31, 22, 0).toISOString() }), now).startedAt).toBe('2025年12月31日');
  });

  it('context 占用：Server 给的整数百分比，原样；0% 也是知道的数', () => {
    expect(sessionInfo(session({ contextUsage: { percent: 34, usedTokens: 34000, cacheTtlMinutes: 60 } }), now).contextPercent).toBe(34);
    expect(sessionInfo(session({ contextUsage: { percent: 0, usedTokens: 0, cacheTtlMinutes: 60 } }), now).contextPercent).toBe(0);
    // Codex's too; an ended session keeps its last one.
    const ended = session({ agent: 'codex', model: 'gpt-6.1-sol', status: 'ended', endedAt: at(24, 11, 0), contextUsage: { percent: 3, usedTokens: 3000, cacheTtlMinutes: 60 } });
    expect(sessionInfo(ended, now).contextPercent).toBe(3);
  });

  it('context 占用不知道（null）：没有这一项，不当成 0', () => {
    expect(sessionInfo(session({ contextUsage: null }), now).contextPercent).toBeUndefined();
    // The rest of the info as ever.
    expect(sessionInfo(session({ createdAt: at(24, 11, 0), contextUsage: null }), now)).toEqual({
      model: 'opus-5-5',
      span: '12 分钟',
      startedAt: '11:00',
    });
  });
});

// The bar at the bottom of the issue page on a phone (issue page rebuild spec「手机和平板」): how the
// main session stands, beside 打开会话.
describe('手机 Issue 页底部那一条：主会话的情况', () => {
  const since = '2026-10-28T10:00:00.000Z';
  const byDefault = categoryOfReasons(undefined);

  it('有事在等你时是原因所属分类的灯和「等你回复」，不管进程在不在工作', () => {
    const waiting = issue({
      run: {
        attention: { reason: 'plan', since, note: null, reportId: null },
        session: session({ status: 'running', busy: true, waitingForUser: 'plan' }),
      },
    });
    expect(mainSessionStanding(waiting, byDefault)).toEqual({ tone: 'cat-decide', breathe: false, label: '等你回复' });
    const ended = issue({ run: { attention: { reason: 'turn_end', since, note: null, reportId: null }, session: session({ status: 'running', busy: false }) } });
    expect(mainSessionStanding(ended, byDefault)).toEqual({ tone: 'cat-stopped', breathe: false, label: '等你回复' });
  });

  it('Agent 在工作时是「工作中」的灯和「Agent 在工作」', () => {
    expect(mainSessionStanding(issue({ run: { session: session({ status: 'running', busy: true }) } }), byDefault)).toEqual({
      tone: 'work',
      breathe: true,
      label: 'Agent 在工作',
    });
  });

  it('Codex 自己在重试时灯不变，字换成短的那句，列表和主会话栏一样；等你回答、回合结束时不写', () => {
    const retrying = { cause: 'unreachable', since: '2026-10-05T04:00:00.000Z' };
    const at = session({ agent: 'codex', status: 'running', busy: true, retrying });
    const lamp = { tone: 'work', breathe: true, label: '正在重连' };
    expect(sessionLamp(at)).toEqual(lamp);
    expect(mainSessionStanding(issue({ run: { session: at } }), byDefault)).toEqual(lamp);
    expect(sessionLamp({ ...at, retrying: { ...retrying, cause: 'overloaded' } })).toEqual({ ...lamp, label: '正在重试' });
    expect(sessionLamp({ ...at, waitingForUser: 'question' }).label).toBe('等你回答');
    expect(sessionLamp({ ...at, busy: false }).label).toBe('空闲');
  });

  it('其他情况是会话列表里那一行的灯和状态', () => {
    expect(mainSessionStanding(issue({ run: { session: session({ status: 'running', busy: false }) } }), byDefault)).toEqual({
      tone: 'idle',
      breathe: false,
      label: '空闲',
    });
    expect(mainSessionStanding(issue({ run: { session: session({ status: 'starting', busy: true }) } }), byDefault)).toEqual({
      tone: 'work',
      breathe: true,
      label: '启动中',
    });
    expect(mainSessionStanding(issue({ run: { status: 'done', session: session({ status: 'ended', busy: false, endedAt: since }) } }), byDefault)).toEqual({
      tone: 'off',
      breathe: false,
      label: '已停止',
    });
  });

  it('出错在等你处理时是「出了问题」的灯，和会话列表一样，不说「等你回复」', () => {
    const fault = issue({
      run: {
        status: 'error',
        attention: { reason: 'error', since, note: null, reportId: null },
        session: session({ status: 'running', busy: false }),
      },
    });
    expect(mainSessionStanding(fault, byDefault)).toEqual({ tone: 'cat-fault', breathe: false, label: '出错' });
  });

  it('暂停连接的主会话：有事在等你时仍是「等你回复」，没有时是「暂停连接」', () => {
    const paused = session({ status: 'interrupted', busy: false, paused: true, waitingForUser: 'plan' });
    const waiting = issue({ run: { attention: { reason: 'plan', since, note: null, reportId: null }, session: paused } });
    expect(mainSessionStanding(waiting, byDefault)).toEqual({ tone: 'cat-decide', breathe: false, label: '等你回复' });
    expect(mainSessionStanding(issue({ run: { session: { ...paused, waitingForUser: null } } }), byDefault)).toEqual({
      tone: 'off',
      breathe: false,
      label: '暂停连接',
    });
  });

  it('还没有会话时没有这一条', () => {
    expect(mainSessionStanding(issue({ run: { status: 'draft', session: null } }), byDefault)).toBeUndefined();
  });
});
