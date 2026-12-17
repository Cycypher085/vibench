import { describe, expect, it } from 'vitest';
import type { Item, RequestItem, ToolCallItem, TurnEndItem, UserMessageItem } from '../src/lib/api/types.ts';
import { endsBlock, handledCalls } from '../src/lib/timeline.ts';
import {
  abnormalEnd,
  finalReply,
  firstLine,
  isTurn,
  openingLine,
  registerBlocks,
  replyPreview,
  restartRun,
  stepLabel,
  stepState,
  toBlocks,
  toolLine,
  turnEndState,
  turnNumbers,
  turnOf,
  turnSteps,
} from '../src/lib/turns.ts';
import { Timeline } from '../src/storybook/fixtures.ts';
import { planVersion } from './support/items.ts';

// A turn of the session, as the session pane's card stands for it folded: the blocks the register
// splits into, the steps of a turn and the tools it used, the answer it came to, the message that
// opened it and those sent on the way, what still waits, and how it ended.

const ids = (items: Item[]) => items.map((item) => item.id);
const kinds = (items: Item[]) => items.map((item) => item.kind);

/** claude at work on the first turn: notes and calls, one that failed, and its answer. */
function firstTurn(): Timeline {
  return new Timeline()
    .user('给登录接口加上限流。')
    .started()
    .text('先看看现在的登录接口。')
    .tool('Read', 'src/auth.ts')
    .tool('Read', 'src/routes/login.ts')
    .tool('Edit', 'src/auth.ts')
    .tool('Bash', 'pnpm test', 'error')
    .text('测试没过，修一下。')
    .tool('Edit', 'src/auth.ts')
    .tool('Bash', 'pnpm test')
    .text('## 完成\n\n- 登录接口每分钟最多 5 次\n- 测试全部通过');
}

it('压缩独占的回合没有卡片，回合内的压缩折起仍可见，也不计入步骤', () => {
  const only = new Timeline().compaction('done').turnEnd().items;
  expect(isTurn(only)).toBe(false);
  const turn = turnOf(new Timeline().user('继续').compaction('done').text('好了').turnEnd().items);
  expect(kinds(turn.compactions)).toEqual(['compaction']);
  expect(turn.steps.count).toBe(0);
});

describe('分块', () => {
  it('回合结束、进程停止、会话中断之后都开始新的一块', () => {
    const t = new Timeline()
      .user('一')
      .text('a')
      .turnEnd()
      .user('二')
      .text('b')
      .ended('stopped')
      .started({ resumed: true })
      .text('c')
      .interrupted()
      .user('三')
      .text('d');

    expect(toBlocks(t.items).map(kinds)).toEqual([
      ['user_message', 'assistant_text', 'turn_end'],
      ['user_message', 'assistant_text', 'session_ended'],
      ['session_started', 'assistant_text', 'session_interrupted'],
      ['user_message', 'assistant_text'],
    ]);
  });

  it('没有条目时没有块；最后一块没结束也算一块', () => {
    expect(toBlocks([])).toEqual([]);
    const t = new Timeline().user('一').text('a');
    expect(toBlocks(t.items).map(ids)).toEqual([[1, 2]]);
  });

  it('只有这三种条目结束一个回合：打断、提问、不认识的条目都不结束（与 Server 的 TURN_ENDING_KINDS 一致）', () => {
    const t = new Timeline()
      .turnEnd('interrupted')
      .ended('failed')
      .interrupted()
      .interrupt()
      .request('AskUserQuestion', { questions: [] })
      .unknown('compact_boundary', {})
      .text('a');

    expect(t.items.filter(endsBlock).map((item) => item.kind)).toEqual([
      'turn_end',
      'session_ended',
      'session_interrupted',
    ]);
  });
});

/**
 * Blocks with neither a message nor a step. The same history as the server's test
 * (apps/server/test/session-flow.test.ts, 不算回合的块); an id here is the server test's position plus one.
 */
function unturned(): Timeline {
  return new Timeline()
    .user('做吧') // 1
    .started() // 2
    .text('好') // 3
    .turnEnd() // 4: the 1st turn
    .turnEnd('completed', { durationMs: 8, numTurns: 0 }) // 5: an end alone, as the usage limit leaves them: no turn
    .turnEnd('completed', { durationMs: 6, numTurns: 0 }) // 6: nor this
    .user('继续') // 7
    .tool('Bash', 'pnpm test') // 8
    .turnEnd() // 9: the 2nd
    .ended('stopped') // 10: the process stopped once the issue was cancelled: no turn
    .started({ resumed: true }) // 11
    .interrupted() // 12: ready, then gone with its dispatcher: no turn
    .started({ resumed: true }) // 13
    .interrupt() // 14
    .ended('stopped') // 15: an interrupt begins no turn: no turn
    .started({ resumed: true }) // 16
    .unknown('unrenderable_event', {}) // 17
    .interrupted() // 18: the 3rd: what the web cannot show is a step
    .user('谢谢') // 19
    .text('不客气'); // 20
}

describe('不算回合的块', () => {
  it('只有结束记录，或者再加上会话就绪、打断的块不算回合', () => {
    expect(toBlocks(unturned().items).map(isTurn)).toEqual([true, false, false, true, false, false, false, true, true]);
    expect(isTurn(new Timeline().interrupt('打断失败').turnEnd('interrupted').items)).toBe(false);
    expect(isTurn(new Timeline().started().items)).toBe(false);
    expect(isTurn([])).toBe(false);
  });

  it('有你的或 Server 代发的消息（送没送到都算）、一步、提问或不认识的条目，就是回合', () => {
    const turns = [
      new Timeline().user('在吗').ended('stopped'),
      new Timeline().user('在吗', { delivery: 'failed', error: 'dispatcher_disconnected' }).ended('stopped'),
      new Timeline().started({ resumed: true }).user('Continue.', { origin: 'auto_resume' }).interrupted(),
      new Timeline().text('后台任务跑完了。').turnEnd(),
      new Timeline().tool('Bash', 'pnpm test', 'error').interrupted(),
      new Timeline().unknown('compact_boundary', {}).turnEnd(),
    ];
    expect(turns.map((t) => isTurn(t.items))).toEqual([true, true, true, true, true, true]);

    // claude's request, even without the call it asks with: when unsure, an entry is content.
    const asked = new Timeline().request('AskUserQuestion', { questions: [] }, 'answered').interrupted();
    expect(isTurn(asked.items.filter((item) => item.kind !== 'tool_call'))).toBe(true);
  });

  it('回合号只数算回合的块：不算的块没有号，后面的号接着数', () => {
    expect(turnNumbers(toBlocks(unturned().items), 0)).toEqual([1, undefined, undefined, 2, undefined, undefined, undefined, 3, 4]);
    expect(turnNumbers([], 5)).toEqual([]);
  });

  /** What the server gives for a page from each item on (session-flow.test.ts, 不算回合的块), by the item's id. */
  const SERVER_TURNS_BEFORE: Record<number, number> = {
    1: 0, 2: 0, 3: 0, 4: 1, 5: 1, 6: 1, 7: 1, 8: 1, 9: 2, 10: 2,
    11: 2, 12: 2, 13: 2, 14: 2, 15: 2, 16: 2, 17: 2, 18: 3, 19: 3, 20: 3,
  };

  it('读到的最早一块也是有内容才算回合：只剩一个回合的结束时画成一行，那个回合 Server 已算在前面', () => {
    const items = unturned().items;
    const from = (id: number) => turnNumbers(toBlocks(items.filter((item) => item.id >= id)), SERVER_TURNS_BEFORE[id]!);

    // From the 1st turn's note on: the turn read from its middle.
    expect(from(3)).toEqual([1, undefined, undefined, 2, undefined, undefined, undefined, 3, 4]);
    // From the 1st turn's end, and from the 2nd's: nothing of the turn but its end.
    expect(from(4)).toEqual([undefined, undefined, undefined, 2, undefined, undefined, undefined, 3, 4]);
    expect(from(9)).toEqual([undefined, undefined, undefined, undefined, 3, 4]);
    // From the block that was only ready and then gone.
    expect(from(11)).toEqual([undefined, undefined, 3, 4]);
  });

  it('与 Server 对同一段历史给出同样的回合数：从哪一条读起，每个回合的号都和从会话开头读起一样', () => {
    const items = unturned().items;
    /** The number of the turn each entry is in, as the pane numbers the blocks read from `id` on. */
    const numbered = (id: number) => {
      const blocks = toBlocks(items.filter((item) => item.id >= id));
      const numbers = turnNumbers(blocks, SERVER_TURNS_BEFORE[id]!);
      return blocks.flatMap((block, index) => block.map((item) => [item.id, numbers[index]] as const));
    };
    const whole = new Map(numbered(1));

    for (const id of items.map((item) => item.id)) {
      for (const [entry, number] of numbered(id)) {
        if (number !== undefined) expect({ from: id, entry, number }).toEqual({ from: id, entry, number: whole.get(entry) });
      }
    }
  });
});

describe('Server 停掉后台任务', () => {
  it('不算回合内容：回合结束后单独一行（还没唤醒 claude，或随 Dispatcher 中断）不成回合、不占号', () => {
    const t = new Timeline()
      .user('一')
      .text('走查交给后台的子 agent 了。')
      .turnEnd('completed', { backgroundPending: true })
      .backgroundStopped('orphan', ['sleep 3600']);
    const lone = toBlocks(t.items);
    expect(lone.map(isTurn)).toEqual([true, false]);
    expect(turnNumbers(lone, 0)).toEqual([1, undefined]);

    t.interrupted().started({ resumed: true }).user('二').text('好。').turnEnd();
    expect(toBlocks(t.items).map(isTurn)).toEqual([true, false, true]);
    expect(turnNumbers(toBlocks(t.items), 0)).toEqual([1, undefined, 2]);
  });

  it('唤醒 claude 开的回合照常是回合，停掉的那一行在它开头', () => {
    const t = new Timeline().backgroundStopped('orphan', ['sleep 3600']).text('那条命令停了。').turnEnd();
    expect(isTurn(t.items)).toBe(true);
  });

  it('不是一步，也不当成不认识的记录', () => {
    const t = new Timeline().backgroundStopped('orphan', ['sleep 3600']).text('那条命令停了。').turnEnd();

    const steps = turnOf(t.items).steps;

    expect(steps.count).toBe(0);
    expect(steps.unknown).toBe(0);
  });

  it('折叠的回合也列出来：孤儿唤醒 claude 开的回合，超时后 Server 代发消息的回合', () => {
    const orphan = new Timeline().backgroundStopped('orphan', ['sleep 3600']).text('那条命令停了。').turnEnd();
    const timeout = new Timeline()
      .user('These background tasks were still running…', { origin: 'background_timeout' })
      .backgroundStopped('timeout', ['pnpm test:hosted'], 20)
      .text('测试被停了，下面是现在的情况。')
      .turnEnd();

    expect(turnOf(orphan.items).stops.map((item) => item.reason)).toEqual(['orphan']);
    expect(turnOf(orphan.items).opening).toBeUndefined();
    const turn = turnOf(timeout.items);
    expect(turn.opening).toMatchObject({ origin: 'background_timeout' });
    expect(turn.stops).toEqual([expect.objectContaining({ reason: 'timeout', minutes: 20 })]);
    expect(turn.reply).toMatchObject({ text: '测试被停了，下面是现在的情况。' });
  });
});

describe('/clear：上下文已清空', () => {
  const clearTurn = () => new Timeline().user('/clear').contextCleared().turnEnd();

  it('不是一步，也不当成不认识的记录，折叠的回合也列出来；/clear 的回合靠那条消息算回合', () => {
    const t = clearTurn();
    const turn = turnOf(t.items);
    expect(turn.steps).toMatchObject({ count: 0, unknown: 0 });
    expect(kinds(turn.cleared)).toEqual(['context_cleared']);
    expect(isTurn(t.items)).toBe(true);
  });

  it('不算回合内容：页从它开始时，只剩它和结束的块不占号（和 Server 的计数一样）', () => {
    expect(isTurn(clearTurn().items.slice(1))).toBe(false);
  });
});

describe('步数和用到的工具', () => {
  it('每次调用和每段过程文字是一步，最终回答不算；数出出错的调用', () => {
    const block = firstTurn().turnEnd().items;

    const steps = turnOf(block).steps;

    expect(steps.count).toBe(8);
    expect(steps.texts).toBe(2);
    expect(steps.errors).toBe(1);
    expect(steps.unknown).toBe(0);
    expect(steps.items.map((item) => (item.kind === 'tool_call' ? (item as ToolCallItem).name : item.kind))).toEqual([
      'assistant_text',
      'Read',
      'Read',
      'Edit',
      'Bash',
      'assistant_text',
      'Edit',
      'Bash',
    ]);
    expect(steps.latest).toMatchObject({ kind: 'tool_call', summary: 'pnpm test', state: 'done' });
  });

  it('工具按用的次数从多到少，同样多的按先用到的', () => {
    const steps = turnOf(firstTurn().turnEnd().items).steps;

    expect(steps.tools).toEqual([
      { name: 'Read', count: 2 },
      { name: 'Edit', count: 2 },
      { name: 'Bash', count: 2 },
    ]);
  });

  it('消息、会话就绪、提问本身、打断、回合结束都不是一步；提问用的那次调用是', () => {
    const t = new Timeline()
      .user('一')
      .started()
      .request('AskUserQuestion', { questions: [] })
      .interrupt()
      .user('二')
      .turnEnd('interrupted');

    const steps = turnSteps(t.items);

    expect(steps.count).toBe(1);
    expect(steps.items[0]).toMatchObject({ kind: 'tool_call', name: 'AskUserQuestion' });
  });

  it('不认识的条目和无法显示的消息也算一步，不丢掉', () => {
    const t = new Timeline().user('一').text('先压缩一下上下文。').unknown('compact_boundary', { trigger: 'auto' });
    t.items.push({ ...t.items[1]!, id: 99, kind: 'unrenderable_event' } as Item);

    const steps = turnSteps(t.items);

    expect(steps.count).toBe(3);
    expect(steps.unknown).toBe(2);
    expect(steps.latest).toMatchObject({ id: 99 });
  });

  it('结束后的一行：工具和次数，过程文字几段，多出的工具合成「其他」', () => {
    expect(toolLine(turnOf(firstTurn().turnEnd().items).steps)).toBe('Read 2 · Edit 2 · Bash 2 · 文字 2 段');

    const t = new Timeline().user('一');
    for (const name of ['Edit', 'Edit', 'Edit', 'Bash', 'Bash', 'Read', 'Grep', 'Glob', 'Write']) t.tool(name, 'x');
    t.unknown('compact_boundary', {});
    expect(toolLine(turnSteps(t.items))).toBe('Edit 3 · Bash 2 · Read 1 · Grep 1 · 其他 2 · 不认识的记录 1 条');
  });

  it('一步也没有时那一行是空的', () => {
    expect(toolLine(turnSteps(new Timeline().user('一').started().items))).toBe('');
  });
});

describe('最终回答', () => {
  it('回合结束前的最后一步是 Agent 的文字：那就是回答', () => {
    const block = firstTurn().turnEnd().items;

    expect(finalReply(block)?.text).toBe('## 完成\n\n- 登录接口每分钟最多 5 次\n- 测试全部通过');
    expect(turnOf(block).reply?.id).toBe(block.at(-2)!.id);
  });

  it('回合还没结束：没有回答，最后那段文字是一步', () => {
    const block = firstTurn().items;

    expect(finalReply(block)).toBeUndefined();
    expect(turnSteps(block).count).toBe(9);
  });

  it('最后一段文字之后又调用了工具、或者你又发了消息：没有回答', () => {
    expect(
      finalReply(
        new Timeline().user('一').text('先跑一下测试。').tool('Bash', 'pnpm test', 'unfinished').turnEnd('interrupted')
          .items,
      ),
    ).toBeUndefined();
    expect(finalReply(new Timeline().user('一').text('好的。').user('再看看').turnEnd().items)).toBeUndefined();
  });

  it('回合没有正常结束（打断、出错、额度用完）：最后那段文字是一步，不是回答', () => {
    for (const outcome of ['interrupted', 'error', 'usage_limit', 'max_turns']) {
      const block = new Timeline().user('一').text('接下来改 auth.ts。').turnEnd(outcome).items;
      expect(finalReply(block)).toBeUndefined();
      expect(turnOf(block).steps.count).toBe(1);
    }
  });

  it('不是回合结束（进程停止、会话中断）：没有回答', () => {
    expect(finalReply(new Timeline().user('一').text('改好了。').ended('stopped').items)).toBeUndefined();
    expect(finalReply(new Timeline().user('一').text('改好了。').interrupted().items)).toBeUndefined();
  });
});

describe('一个回合', () => {
  it('开头的消息、中途追加的消息', () => {
    const t = firstTurn();
    t.user('顺便把注册接口也加上')
      .text('好。')
      .tool('Edit', 'src/routes/register.ts')
      .user('还有找回密码')
      .text('都加上了。')
      .turnEnd();

    const turn = turnOf(t.items);

    expect((turn.opening as UserMessageItem).text).toBe('给登录接口加上限流。');
    expect(turn.extraMessages.map((item) => item.text)).toEqual(['顺便把注册接口也加上', '还有找回密码']);
  });

  it('Server 代发的消息开头时，它就是开头（带着 origin）', () => {
    const t = new Timeline()
      .started({ resumed: true })
      .user('Continue.', { origin: 'auto_resume' })
      .text('接着跑测试。');

    expect(turnOf(t.items).opening).toMatchObject({ text: 'Continue.', origin: 'auto_resume' });
  });

  it('块从半路开始（只读到了后一段）：第一条消息在步骤之后，它是中途追加的，不是开头', () => {
    const t = new Timeline({ firstId: 40 }).tool('Read', 'a.ts').text('b').user('再看看').text('好。');

    const turn = turnOf(t.items);

    expect(turn.opening).toBeUndefined();
    expect(turn.extraMessages.map((item) => item.text)).toEqual(['再看看']);
  });

  it('还在等你的提问或 plan：最后一个 pending 的请求', () => {
    const t = new Timeline()
      .user('一')
      .request('AskUserQuestion', { questions: [] }, 'answered')
      .text('再确认一件事。')
      .request('AskUserQuestion', { questions: [] });

    const turn = turnOf(t.items);

    expect(turn.pending).toBe(t.items.at(-1));
    expect((turn.pending as RequestItem).state).toBe('pending');
    expect(
      turnOf(new Timeline().user('一').request('AskUserQuestion', { questions: [] }, 'answered').items).pending,
    ).toBeUndefined();
  });

  it('用时：回合结束时记下的；还没结束就从第一条到最后一条', () => {
    expect(turnOf(firstTurn().turnEnd('completed', { durationMs: 292_000 }).items).durationMs).toBe(292_000);

    const t = new Timeline({ startedAgo: 600 })
      .user('一')
      .pause(90)
      .text('a')
      .pause(30)
      .tool('Bash', 'pnpm test', 'running');
    expect(turnOf(t.items).durationMs).toBe(Date.parse(t.items.at(-1)!.createdAt) - Date.parse(t.items[0]!.createdAt));
  });

  it('结束没记下用时（进程停止、会话中断）：只算到结束之前的最后一步或消息，不算之后干等的时间', () => {
    const DAY = 86_400;
    const waited = new Timeline({ startedAgo: 10 * DAY })
      .user('一')
      .pause(90)
      .text('先看看。')
      .request('AskUserQuestion', { questions: [] })
      .pause(9 * DAY)
      .interrupted();
    const call = waited.items.find((item) => item.kind === 'tool_call')!;
    expect(turnOf(waited.items).durationMs).toBe(Date.parse(call.createdAt) - Date.parse(waited.items[0]!.createdAt));

    const stopped = new Timeline({ startedAgo: 7200 }).user('一').pause(60).text('a').pause(3600).ended('stopped');
    expect(turnOf(stopped.items).durationMs).toBe(
      Date.parse(stopped.items[1]!.createdAt) - Date.parse(stopped.items[0]!.createdAt),
    );

    const unrecorded = new Timeline({ startedAgo: 7200 }).user('一').pause(60).text('a').pause(3600).turnEnd('error', {
      durationMs: undefined,
    });
    expect(turnOf(unrecorded.items).durationMs).toBe(
      Date.parse(unrecorded.items[1]!.createdAt) - Date.parse(unrecorded.items[0]!.createdAt),
    );
  });

  it('块里只有结束记录，或结束之前只有开头那一条：没有用时', () => {
    expect(turnOf(new Timeline().ended('stopped').items).durationMs).toBeUndefined();
    expect(turnOf(new Timeline().interrupted().items).durationMs).toBeUndefined();
    expect(turnOf(new Timeline().user('一').pause(3600).ended('stopped').items).durationMs).toBeUndefined();
    expect(
      turnOf(new Timeline().started({ resumed: true }).pause(3600).interrupted().items).durationMs,
    ).toBeUndefined();
  });

  it('只有一条、没有结束的块（比如没送到的消息）：没有用时，不写 0', () => {
    expect(turnOf(new Timeline().user('一', { delivery: 'failed' }).items).durationMs).toBeUndefined();
  });

  it('没成功的打断；回合的结束条目', () => {
    const t = new Timeline()
      .user('一')
      .tool('Bash', 'pnpm test', 'running')
      .interrupt('session.interrupt: command_timeout')
      .interrupt()
      .turnEnd('interrupted');

    const turn = turnOf(t.items);

    expect(turn.failedInterrupts.map((item) => item.error)).toEqual(['session.interrupt: command_timeout']);
    expect(turn.end).toBe(t.items.at(-1));
    expect(turnOf(new Timeline().user('一').text('a').items).end).toBeUndefined();
  });
});

describe('回合怎么结束的', () => {
  const end = (fields: Partial<TurnEndItem>) => new Timeline().turnEnd(fields.outcome, fields).items[0]!;

  it('灯和文字按结束条目：完成是 done，你打断的是熄灭的（不是出错），出错是 fault', () => {
    expect(turnEndState(end({ outcome: 'completed' }))).toEqual({ tone: 'done', label: '回合结束' });
    expect(turnEndState(end({ outcome: 'interrupted' }))).toEqual({ tone: 'off', label: '已被你打断' });
    expect(turnEndState(end({ outcome: 'error' }))).toEqual({ tone: 'fault', label: '回合出错' });
    expect(turnEndState(end({ outcome: 'usage_limit' }))).toEqual({ tone: 'off', label: '额度用完' });
    expect(turnEndState(new Timeline().ended('stopped').items[0])).toEqual({ tone: 'off', label: '进程已停止' });
    expect(turnEndState(new Timeline().interrupted().items[0])).toEqual({ tone: 'off', label: '会话中断' });
    expect(turnEndState(undefined)).toEqual({ tone: 'off', label: '未完成' });
  });

  it('不认识的结果照登记簿写：出错的灯，带上原样的结果', () => {
    expect(turnEndState(end({ outcome: 'max_turns' }))).toEqual({ tone: 'fault', label: '回合结束（max_turns）' });
  });

  it('不是正常结束的那一条：折叠时也要显示', () => {
    const block = (finish: (t: Timeline) => Timeline) => finish(new Timeline().user('一').text('a')).items;

    expect(abnormalEnd(block((t) => t.turnEnd('completed')))).toBeUndefined();
    expect(abnormalEnd(block((t) => t))).toBeUndefined();
    for (const finish of [
      (t: Timeline) => t.turnEnd('interrupted'),
      (t: Timeline) => t.turnEnd('error', { errorText: 'API Error: 500' }),
      (t: Timeline) => t.turnEnd('usage_limit'),
      (t: Timeline) => t.turnEnd('max_turns'),
      (t: Timeline) => t.ended('failed'),
      (t: Timeline) => t.ended('stopped'),
      (t: Timeline) => t.interrupted(),
    ]) {
      const held = block(finish);
      expect(abnormalEnd(held)).toBe(held.at(-1));
    }
  });
});

describe('一步写成一行字', () => {
  const working = { working: true };
  const over = { working: false };

  it('调用：工具名、参数和状态；进行中的回合里还没结果的调用在运行，结束后是没做完', () => {
    const t = new Timeline().tool('Bash', 'pnpm test test/orders', 'error').tool('Read', 'a.ts', 'running');
    const [failed, running] = t.items;

    expect(stepLabel(failed!, over)).toBe('Bash pnpm test test/orders，出错');
    expect(stepLabel(running!, working)).toBe('Read a.ts，运行中');
    expect(stepState(running!, working)).toBe('running');
    expect(stepLabel(running!, over)).toBe('Read a.ts，未完成');
    expect(stepState(running!, over)).toBe('unfinished');
  });

  it('等你回答的那次调用；做完的', () => {
    const t = new Timeline().request('AskUserQuestion', { questions: [] }).tool('Read', 'a.ts');

    expect(stepLabel(t.items[0]!, { working: false, waitingOn: 'AskUserQuestion' })).toBe('AskUserQuestion，等你回答');
    expect(stepState(t.items[0]!, { working: false, waitingOn: 'AskUserQuestion' })).toBe('waiting');
    expect(stepLabel(t.items[2]!, over)).toBe('Read a.ts，完成');
  });

  it('过程文字：第一行，去掉 Markdown 的标题和列表符号', () => {
    const t = new Timeline().text('\n## 先看看现在的接口\n\n然后再改。');

    expect(stepLabel(t.items[0]!, over)).toBe('先看看现在的接口');
    expect(stepState(t.items[0]!, over)).toBe('text');
  });

  it('不认识的条目写出它的 kind；无法显示的消息照登记簿', () => {
    const t = new Timeline().unknown('compact_boundary', {});
    const unrenderable = { ...t.items[0]!, kind: 'unrenderable_event' } as Item;

    expect(stepLabel(t.items[0]!, over)).toBe('不认识的记录（compact_boundary）');
    expect(stepState(t.items[0]!, over)).toBe('unknown');
    expect(stepLabel(unrenderable, over)).toBe('有一条消息无法显示');
    expect(stepState(unrenderable, over)).toBe('unknown');
  });

  it('用户处理过的提问和 plan：那次调用照请求和版本写出（执行之后、detached 回答之后）', () => {
    const planned = new Timeline().request('ExitPlanMode', { plan: '# 登录\n', planFilePath: '/p.md' }, 'answered', {}, {
      decision: 'execute',
      executionSessionId: 'ses_2',
    });
    const asked = new Timeline().request('AskUserQuestion', { questions: [] }, 'answered', { detached: true });
    const held = planned.issueItems[0]!.versions[0]!;
    const versionOf = (id: string) => (id === held.id ? planVersion(1, { id, state: 'executed', decision: 'execute' }) : undefined);
    const executed = { working: false, handled: handledCalls(planned.items, versionOf) };
    const answered = { working: false, handled: handledCalls(asked.items) };

    expect(stepLabel(planned.items[0]!, executed)).toBe('ExitPlanMode，已执行');
    expect(stepState(planned.items[0]!, executed)).toBe('executed');
    expect(stepLabel(asked.items[0]!, answered)).toBe('AskUserQuestion，已回答');
  });

  it('不认识的调用状态原样写出', () => {
    const call = new Timeline().tool('Task', '检查鉴权', 'queued').items[0]!;

    expect(stepLabel(call, over)).toBe('Task 检查鉴权，queued');
    expect(stepState(call, over)).toBe('queued');
  });
});

describe('文字的开头', () => {
  it('Agent 的文字：第一行非空的，去掉标题、列表、引用符号', () => {
    expect(firstLine('\n\n## 完成\n- a')).toBe('完成');
    expect(firstLine('- 列表开头')).toBe('列表开头');
    expect(firstLine('> 引用')).toBe('引用');
    expect(firstLine('1. 第一步')).toBe('第一步');
    expect(firstLine('')).toBe('');
  });

  it('你的消息：第一行非空的，原样', () => {
    expect(openingLine('\n  - 先别动 Web。  \n第二行')).toBe('  - 先别动 Web。  ');
    expect(openingLine('Implement the following plan:\n\n# 订单')).toBe('Implement the following plan:');
  });

  it('回答的预览：纯文字，没有 Markdown 符号、代码块的围栏和表格的分隔行', () => {
    expect(
      replyPreview(
        '## 完成\n\n- 新增 `createSession()`\n- **测试**全部通过\n\n```ts\nconst a = 1;\n```\n| 文件 | 改动 |\n|---|---|\n| `a.ts` | +1 |',
      ),
    ).toBe('完成\n新增 createSession()\n测试全部通过\nconst a = 1;\n| 文件 | 改动 |\n| a.ts | +1 |');
  });
});

describe('Dispatcher 反复重启：只有恢复和中断的块合成一块，折成一行', () => {
  /** claude asked to leave plan mode and waits; the dispatcher restarted `times` times since. */
  function waitingThrough(times: number): Timeline {
    const t = new Timeline().user('做个看板').started().tool('Read', 'src/a.ts').request('ExitPlanMode', { plan: '# plan' }, 'pending', { detached: true });
    for (let index = 0; index < times; index++) t.pause(1000).interrupted().pause(3).started({ resumed: true });
    return t;
  }

  it('等 plan 时重启 6 次：中断结束了 plan 那个回合，之后的 6 次恢复、5 次中断是一块，折成「恢复了 6 次」', () => {
    const t = waitingThrough(6);
    const blocks = registerBlocks(t.items);
    expect(blocks.map(kinds)).toEqual([
      ['user_message', 'session_started', 'tool_call', 'tool_call', 'request', 'session_interrupted'],
      ['session_started', ...Array.from({ length: 5 }, () => ['session_interrupted', 'session_started']).flat()],
    ]);
    const run = restartRun(blocks[1]!);
    expect(run).toEqual({ folded: blocks[1], resumed: 6, tail: undefined });
    // Folding changes no turn's number: the run is no turn.
    expect(turnNumbers(blocks, 0)).toEqual([1, undefined]);
    expect(restartRun(blocks[0]!)).toBeUndefined();
  });

  it('不改输入，也不改 toBlocks 分出的块', () => {
    const t = waitingThrough(3);
    const before = toBlocks(t.items).map(ids);
    const items = structuredClone(t.items);
    registerBlocks(t.items);
    expect(t.items).toEqual(items);
    expect(toBlocks(t.items).map(ids)).toEqual(before);
  });

  it('回合正常结束后（空闲）重启：中断开头的也并进去', () => {
    const t = new Timeline().user('一').started().text('好了').turnEnd();
    for (let index = 0; index < 2; index++) t.pause(1000).interrupted().pause(3).started({ resumed: true });
    const blocks = registerBlocks(t.items);
    expect(blocks.map(kinds)).toEqual([
      ['user_message', 'session_started', 'assistant_text', 'turn_end'],
      ['session_interrupted', 'session_started', 'session_interrupted', 'session_started'],
    ]);
    expect(restartRun(blocks[1]!)).toMatchObject({ resumed: 2, tail: undefined });
  });

  it('最后一次中断还没恢复：它留在折叠的外面，照原样显示', () => {
    const t = waitingThrough(3).pause(1000).interrupted();
    const blocks = registerBlocks(t.items);
    const run = restartRun(blocks.at(-1)!)!;
    expect(kinds(run.folded)).toEqual(['session_started', 'session_interrupted', 'session_started', 'session_interrupted', 'session_started']);
    expect(run).toMatchObject({ resumed: 3, tail: t.items.at(-1) });
  });

  it('恢复了两次才折；只恢复过一次的照原样一行', () => {
    const blocks = registerBlocks(waitingThrough(2).items);
    expect(kinds(blocks[1]!)).toEqual(['session_started', 'session_interrupted', 'session_started']);
    expect(restartRun(blocks[1]!)).toMatchObject({ resumed: 2 });
    expect(restartRun(registerBlocks(waitingThrough(1).items)[1]!)).toBeUndefined();
  });

  it('保护暂停的中断、带着消息的恢复（是一个回合）不并进去', () => {
    const t = waitingThrough(2).pause(1000).interrupted({ reason: 'halted' }).pause(60).started({ resumed: true });
    t.pause(1000).interrupted().pause(3).started({ resumed: true }).user('接着做').text('好');
    const blocks = registerBlocks(t.items);
    expect(blocks.map(kinds).slice(1)).toEqual([
      ['session_started', 'session_interrupted'],
      ['session_started', 'session_interrupted'],
      ['session_started', 'session_interrupted'],
      ['session_started', 'user_message', 'assistant_text'],
    ]);
    expect(blocks.slice(1, 4).map(block => restartRun(block))).toEqual([undefined, undefined, undefined]);
    expect(turnNumbers(blocks, 0)).toEqual([1, undefined, undefined, undefined, 2]);
  });
});

describe('暂停连接的中断', () => {
  it('回合的结束状态写「暂停连接」，灭灯；不当成重启折进去', () => {
    const t = new Timeline().user('一').started().text('好了').turnEnd().pause(1000).interrupted({ reason: 'paused' });
    expect(turnEndState(t.items.at(-1))).toEqual({ tone: 'off', label: '暂停连接' });
    const blocks = registerBlocks(t.items);
    expect(restartRun(blocks.at(-1)!)).toBeUndefined();
  });
});
