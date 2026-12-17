import { describe, expect, it } from 'vitest';
import type { IssueItemVersion, Item, RequestItem } from '../src/lib/api/types.ts';
import {
  awaitingAnswer,
  type BlockActivity,
  callStateLabel,
  handledCalls,
  oldestItemId,
  pendingQuestion,
  prependOlder,
  timelineFromPage,
  toolCallState,
  upsertItems,
} from '../src/lib/timeline.ts';
import { assistantText, planVersion, toolCall, userMessage } from './support/items.ts';

const ids = (items: Item[]) => items.map((item) => item.id);

describe('时间线', () => {
  it('第一页是最新的一段，hasMore 表示前面还有更早的', () => {
    const timeline = timelineFromPage({ items: [assistantText(5), assistantText(6)], hasMore: true, turnsBefore: 0 });

    expect(ids(timeline.items)).toEqual([5, 6]);
    expect(timeline.hasOlder).toBe(true);
  });

  it('新条目按 id 排到正确的位置', () => {
    const timeline = timelineFromPage({ items: [assistantText(5), assistantText(9)], hasMore: false, turnsBefore: 0 });

    const merged = upsertItems(timeline, [assistantText(12), assistantText(7)]);

    expect(ids(merged.items)).toEqual([5, 7, 9, 12]);
  });

  it('已有条目的更新替换原来那条，id 不变', () => {
    const timeline = timelineFromPage({ items: [toolCall(5, 'running', 't1')], hasMore: false, turnsBefore: 0 });

    const merged = upsertItems(timeline, [toolCall(5, 'done', 't2')]);

    expect(merged.items).toHaveLength(1);
    expect(merged.items[0]).toMatchObject({ id: 5, state: 'done' });
  });

  it('比手里那条旧的内容不覆盖新的', () => {
    const timeline = timelineFromPage({ items: [toolCall(5, 'done', 't2')], hasMore: false, turnsBefore: 0 });

    const merged = upsertItems(timeline, [toolCall(5, 'running', 't1')]);

    expect(merged.items[0]).toMatchObject({ state: 'done' });
  });

  it('没有变化时返回原来的对象，避免多余的重新渲染', () => {
    const timeline = timelineFromPage({ items: [assistantText(5)], hasMore: false, turnsBefore: 0 });

    expect(upsertItems(timeline, [])).toBe(timeline);
  });

  it('向上翻页：更早的条目放到前面，hasOlder 取这一页的 hasMore', () => {
    const timeline = timelineFromPage({ items: [assistantText(10), assistantText(11)], hasMore: true, turnsBefore: 0 });

    const older = prependOlder(timeline, { items: [assistantText(3), assistantText(8)], hasMore: false, turnsBefore: 0 });

    expect(ids(older.items)).toEqual([3, 8, 10, 11]);
    expect(older.hasOlder).toBe(false);
    expect(oldestItemId(older)).toBe(3);
  });

  it('翻页的结果与已有的条目重叠时不重复', () => {
    const timeline = timelineFromPage({ items: [assistantText(10), assistantText(11)], hasMore: true, turnsBefore: 0 });

    const older = prependOlder(timeline, { items: [assistantText(9), assistantText(10)], hasMore: true, turnsBefore: 0 });

    expect(ids(older.items)).toEqual([9, 10, 11]);
  });

  it('空的时间线没有最早一条', () => {
    expect(oldestItemId(timelineFromPage({ items: [], hasMore: false, turnsBefore: 0 }))).toBeUndefined();
  });
});

describe('持有的第一条之前结束了几个回合（turnsBefore）', () => {
  it('第一页读入这一页的 turnsBefore；空页为 0', () => {
    expect(
      timelineFromPage({ items: [assistantText(10), assistantText(11)], hasMore: true, turnsBefore: 7 }).turnsBefore,
    ).toBe(7);
    expect(timelineFromPage({ items: [], hasMore: false, turnsBefore: 0 }).turnsBefore).toBe(0);
  });

  it('新条目和已有条目的更新不改变它：第一条没有变', () => {
    const timeline = timelineFromPage({ items: [toolCall(10, 'running', 't1')], hasMore: true, turnsBefore: 7 });

    const merged = upsertItems(timeline, [toolCall(10, 'done', 't2'), turnEnd(11), assistantText(12)]);

    expect(merged.turnsBefore).toBe(7);
  });

  it('读了更早的一页，改用那一页的 turnsBefore', () => {
    const timeline = timelineFromPage({ items: [assistantText(10), assistantText(11)], hasMore: true, turnsBefore: 7 });

    const older = prependOlder(timeline, { items: [assistantText(3), turnEnd(8)], hasMore: true, turnsBefore: 2 });

    expect(ids(older.items)).toEqual([3, 8, 10, 11]);
    expect(older.turnsBefore).toBe(2);
    expect(
      prependOlder(older, { items: [userMessage(1, 'delivered'), assistantText(2)], hasMore: false, turnsBefore: 0 }).turnsBefore,
    ).toBe(0);
  });

  it('晚到的翻页结果没有比持有的更早时，保留原来的值', () => {
    const timeline = prependOlder(
      timelineFromPage({ items: [assistantText(10), assistantText(11)], hasMore: true, turnsBefore: 7 }),
      { items: [assistantText(3), turnEnd(8)], hasMore: true, turnsBefore: 2 },
    );

    // A read sent off before the page in front arrived comes back late and reaches no further back.
    expect(prependOlder(timeline, { items: [assistantText(9)], hasMore: true, turnsBefore: 3 }).turnsBefore).toBe(2);
    expect(prependOlder(timeline, { items: [], hasMore: false, turnsBefore: 0 }).turnsBefore).toBe(2);
  });

  it('晚到的一页没有比持有的更早：它说的 hasMore 是自己前面的，不算数', () => {
    const start = timelineFromPage({ items: [assistantText(10)], hasMore: true, turnsBefore: 2 });
    const whole = prependOlder(start, { items: [assistantText(1), assistantText(9)], hasMore: false, turnsBefore: 0 });

    expect(prependOlder(whole, { items: [assistantText(9)], hasMore: true, turnsBefore: 1 }).hasOlder).toBe(false);
  });
});

function request(id: number, state: RequestItem['state']): RequestItem {
  return {
    id,
    sessionId: 'ses_1',
    seq: id,
    createdAt: 't',
    updatedAt: 't',
    kind: 'request',
    requestId: `req_${id}`,
    request: { kind: 'question', native: true },
    toolName: 'AskUserQuestion',
    state,
    input: {},
    toolUseId: null,
  };
}

const turnEnd = (id: number): Item => ({
  id,
  sessionId: 'ses_1',
  seq: id,
  createdAt: 't',
  updatedAt: 't',
  kind: 'turn_end',
  outcome: 'completed',
  subtype: 'success',
});

describe('claude 是否在等用户回答', () => {
  it('最近有一个等待中的请求，之后回合还没结束', () => {
    const timeline = timelineFromPage({ items: [assistantText(1), request(2, 'pending')], hasMore: false, turnsBefore: 0 });

    expect(awaitingAnswer(timeline)).toMatchObject({ id: 2, toolName: 'AskUserQuestion' });
  });

  it('请求已作废时不算', () => {
    const timeline = timelineFromPage({ items: [request(2, 'cancelled')], hasMore: false, turnsBefore: 0 });

    expect(awaitingAnswer(timeline)).toBeUndefined();
  });

  it('请求之后回合结束了也不算（例如被打断）', () => {
    const timeline = timelineFromPage({ items: [request(2, 'pending'), turnEnd(3)], hasMore: false, turnsBefore: 0 });

    expect(awaitingAnswer(timeline)).toBeUndefined();
  });

  it('请求之后 claude 又输出了内容，仍然算在等（请求没有作废）', () => {
    const timeline = timelineFromPage({ items: [request(2, 'pending'), assistantText(3)], hasMore: false, turnsBefore: 0 });

    expect(awaitingAnswer(timeline)).toMatchObject({ id: 2 });
  });

  describe('Dispatcher 重启后留下的请求（detached）：claude 的进程换过了，请求仍在等用户', () => {
    const mark = (id: number, kind: 'session_interrupted' | 'session_started'): Item =>
      ({ id, sessionId: 'ses_1', seq: null, createdAt: 't', updatedAt: 't', kind, resumed: true }) as Item;
    const detached = (id: number): Item => ({ ...request(id, 'pending'), detached: true }) as Item;

    it('会话已中断、还没恢复：算在等', () => {
      const items = [detached(2), mark(3, 'session_interrupted')];

      expect(awaitingAnswer(timelineFromPage({ items, hasMore: false, turnsBefore: 0 }))).toMatchObject({ id: 2 });
    });

    it('会话已经自动恢复：算在等', () => {
      const items = [detached(2), mark(3, 'session_interrupted'), mark(4, 'session_started')];

      expect(awaitingAnswer(timelineFromPage({ items, hasMore: false, turnsBefore: 0 }))).toMatchObject({ id: 2 });
    });

    it('Dispatcher 接连重启了两次：仍然算在等', () => {
      const items = [
        detached(2),
        mark(3, 'session_interrupted'),
        mark(4, 'session_started'),
        mark(5, 'session_interrupted'),
      ];

      expect(awaitingAnswer(timelineFromPage({ items, hasMore: false, turnsBefore: 0 }))).toMatchObject({ id: 2 });
    });

    it('恢复之后用户说了别的、claude 已经在做别的事：不算在等，卡片上仍然可以回答', () => {
      const items = [
        detached(2),
        mark(3, 'session_interrupted'),
        mark(4, 'session_started'),
        userMessage(5, 'delivered'),
        assistantText(6),
      ];

      const timeline = timelineFromPage({ items, hasMore: false, turnsBefore: 0 });
      expect(awaitingAnswer(timeline)).toBeUndefined();
      expect(pendingQuestion(timeline)?.id).toBe(2);
      expect(pendingQuestion(upsertItems(timeline, [turnEnd(7), request(8, 'cancelled')]))?.id).toBe(2);
    });

    it('没有 detached 的请求后面是"已中断"（这条规则之前的数据）：不算', () => {
      const items = [request(2, 'pending'), mark(3, 'session_interrupted')];

      expect(awaitingAnswer(timelineFromPage({ items, hasMore: false, turnsBefore: 0 }))).toBeUndefined();
    });
  });

  it('没有时间线或没有请求时不算', () => {
    expect(awaitingAnswer(undefined)).toBeUndefined();
    expect(awaitingAnswer(timelineFromPage({ items: [assistantText(1)], hasMore: false, turnsBefore: 0 }))).toBeUndefined();
  });
});

describe('工具调用显示成什么', () => {
  const call = (state: string, name = 'Bash') => ({ ...toolCall(5, state), name });

  it('有结果的调用照 Server 给的状态显示，不管回合怎样', () => {
    for (const state of ['done', 'error', 'unfinished']) {
      expect(toolCallState(call(state), { working: false })).toBe(state);
      expect(toolCallState(call(state), { working: true })).toBe(state);
    }
  });

  it('回合进行中：还在运行的调用是运行中', () => {
    expect(toolCallState(call('running'), { working: true })).toBe('running');
  });

  it('回合已经结束：还标着运行中的调用没有做完', () => {
    expect(toolCallState(call('running'), { working: false })).toBe('unfinished');
  });

  it('claude 在等用户回答：提问的那次调用是在等你，不是没做完', () => {
    const block = { working: false, waitingOn: 'AskUserQuestion' };
    expect(toolCallState(call('running', 'AskUserQuestion'), block)).toBe('waiting');
    expect(toolCallState(call('running', 'ExitPlanMode'), { working: false, waitingOn: 'ExitPlanMode' })).toBe(
      'waiting',
    );
  });

  it('claude 在等用户回答：回合还没结束，同一回合里别的调用还在运行', () => {
    expect(toolCallState(call('running', 'Bash'), { working: false, waitingOn: 'AskUserQuestion' })).toBe('running');
  });

  it('回答之后调用有了结果，照常显示', () => {
    expect(toolCallState(call('done', 'AskUserQuestion'), { working: true })).toBe('done');
  });

  it('不认识的状态原样给出', () => {
    expect(toolCallState(call('queued'), { working: true })).toBe('queued');
  });
});

// 用户处理过的提问和 plan，发起它的那次调用常常没有结果：执行 plan 时规划会话被停掉（KI-13.4），
// detached 的请求的进程早就不在了（KI-14.5）。时间线上那次调用由请求（toolUseId 指向它）和 plan 版本的
// 当前状态推出来显示，不显示成「未完成」；请求或版本改回去，显示跟着回去。
describe('用户处理过的请求：发起它的那次调用', () => {
  const ASK = 'toolu_ask';
  const PLAN = 'toolu_plan';
  const callOf = (state: string, name: string, toolUseId: string) => ({ ...toolCall(5, state), name, toolUseId });
  const question = (state: RequestItem['state'], fields: Partial<RequestItem> = {}): RequestItem => ({
    ...request(6, state),
    toolUseId: ASK,
    ...fields,
  });
  const plan = (state: RequestItem['state'], fields: Partial<RequestItem> = {}): RequestItem => ({
    ...request(6, state),
    toolName: 'ExitPlanMode',
    request: { kind: 'plan', native: true, plan: { plan: '# 登录\n', planFilePath: '/p.md' } },
    issueItemVersionId: 'iiv_1',
    toolUseId: PLAN,
    ...fields,
  });
  const held =
    (...versions: IssueItemVersion[]) =>
    (id: string) =>
      versions.find((version) => version.id === id);
  const executed = planVersion(1, { state: 'executed', decision: 'execute', executionSessionId: 'ses_2' });
  const revised = planVersion(1, { state: 'revised', decision: 'revise' });
  const waiting = planVersion(1);
  /** How the call shows in a block holding these items, the issue's plan versions as given. */
  const shown = (
    call: ReturnType<typeof callOf>,
    items: Item[],
    versionOf: (id: string) => IssueItemVersion | undefined = () => undefined,
    block: BlockActivity = { working: false },
  ) => toolCallState(call, { ...block, handled: handledCalls(items, versionOf) });

  it('执行 plan 之后：规划会话那次 ExitPlanMode 没有结果，显示这一版已执行', () => {
    const call = callOf('unfinished', 'ExitPlanMode', PLAN);

    expect(shown(call, [call, plan('answered')], held(executed))).toBe('executed');
    expect(callStateLabel('executed')).toBe('已执行');
  });

  it('执行 plan、规划会话还没停下来：那次调用还标着运行中，也已经显示已执行', () => {
    const call = callOf('running', 'ExitPlanMode', PLAN);
    const items = [call, plan('answered')];

    expect(shown(call, items, held(executed), { working: false })).toBe('executed');
    expect(shown(call, items, held(executed), { working: true })).toBe('executed');
  });

  it('detached 的提问回答之后：那次 AskUserQuestion 显示已回答', () => {
    const call = callOf('unfinished', 'AskUserQuestion', ASK);

    expect(shown(call, [call, question('answered', { detached: true })])).toBe('answered');
    expect(callStateLabel('answered')).toBe('已回答');
  });

  it('detached 的 plan 发回之后显示已发送，执行之后显示已执行', () => {
    const call = callOf('unfinished', 'ExitPlanMode', PLAN);
    const items = [call, plan('answered', { detached: true })];

    expect(shown(call, items, held(revised))).toBe('revised');
    expect(callStateLabel('revised')).toBe('已发送');
    expect(shown(call, items, held(executed))).toBe('executed');
  });

  it('plan 的版本还没读到，或者回答没保存下来（closed）：请求已回答就显示已回答', () => {
    const call = callOf('unfinished', 'ExitPlanMode', PLAN);
    const items = [call, plan('answered')];

    expect(shown(call, items)).toBe('answered');
    expect(shown(call, items, held(planVersion(1, { state: 'closed' })))).toBe('answered');
  });

  it('回滚：停不掉规划会话，请求改回等待中、这一版回到等你审阅，调用跟着回到等你回答', () => {
    const call = callOf('running', 'ExitPlanMode', PLAN);

    expect(shown(call, [call, plan('pending')], held(waiting), { working: false, waitingOn: 'ExitPlanMode' })).toBe(
      'waiting',
    );
  });

  it('回滚：删掉执行会话，detached 的请求回到等待中，调用回到未完成', () => {
    const call = callOf('unfinished', 'ExitPlanMode', PLAN);

    expect(shown(call, [call, plan('pending', { detached: true })], held(waiting))).toBe('unfinished');
  });

  it('detached 的请求还在等你：调用仍是未完成，请求那张卡片说它在等', () => {
    const call = callOf('unfinished', 'AskUserQuestion', ASK);

    expect(shown(call, [call, question('pending', { detached: true })])).toBe('unfinished');
  });

  it('真正没完成的仍是未完成：请求已作废、会话独立继续了、没有请求的调用', () => {
    const asked = callOf('unfinished', 'AskUserQuestion', ASK);
    const planned = callOf('unfinished', 'ExitPlanMode', PLAN);
    const bash = callOf('unfinished', 'Bash', 'toolu_bash');

    expect(shown(asked, [asked, question('cancelled')])).toBe('unfinished');
    expect(shown(asked, [asked, question('cancelled', { detached: true, closedReason: 'continued' })])).toBe(
      'unfinished',
    );
    expect(shown(planned, [planned, plan('cancelled')], held(planVersion(1, { state: 'cancelled' })))).toBe(
      'unfinished',
    );
    expect(shown(bash, [bash, question('answered')])).toBe('unfinished');
  });

  it('权限请求不算：回答的只是让不让它做，那次调用本身没做完仍是未完成', () => {
    const call = callOf('unfinished', 'Write', 'toolu_write');
    const permission = question('answered', {
      toolName: 'Write',
      toolUseId: 'toolu_write',
      request: { kind: 'permission', native: true },
      decision: { allow: true },
    });

    expect(shown(call, [call, permission])).toBe('unfinished');
  });

  it('调用有结果就照结果显示：原生回答之后的完成、出错不因请求改变', () => {
    for (const state of ['done', 'error']) {
      const call = callOf(state, 'AskUserQuestion', ASK);
      expect(shown(call, [call, question('answered')])).toBe(state);
    }
  });

  it('请求没有指向调用（toolUseId 为 null）：不关联', () => {
    const call = callOf('unfinished', 'AskUserQuestion', ASK);

    expect(shown(call, [call, question('answered', { toolUseId: null })])).toBe('unfinished');
  });
});

it('非阻塞提问仍可回答，但不把工作状态改成等待', () => {
  const pending = request(2, 'pending');
  pending.request = {
    kind: 'question',
    native: true,
    questions: [
      {
        id: 'q',
        question: 'Optional?',
        header: '',
        options: [],
        multiSelect: false,
        allowCustom: true,
        isBlocking: false,
      },
    ],
  };
  expect(awaitingAnswer(timelineFromPage({ items: [pending], hasMore: false, turnsBefore: 0 }))).toBeUndefined();
  expect(latestBlocking(pending)).toBe(1);
});

function latestBlocking(second: RequestItem) {
  return pendingQuestion(
    timelineFromPage({
      items: [request(1, 'pending'), second],
      hasMore: false,
      turnsBefore: 0,
    }),
  )?.id;
}

it('找等待中的提问时跳过权限请求', () => {
  const permission = request(2, 'pending');
  permission.request = { kind: 'permission', native: true };
  expect(latestBlocking(permission)).toBe(1);
});

it('两个提问都在等待时取最新的', () => {
  expect(latestBlocking(request(2, 'pending'))).toBe(2);
});
