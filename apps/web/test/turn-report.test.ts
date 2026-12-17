import { describe, expect, it } from 'vitest';
import { attemptOnBlock, lastEndedTurn, partKey, reportOfBlock, togglePart } from '../src/lib/turn-report.ts';
import { registerBlocks, turnNumbers } from '../src/lib/turns.ts';
import { session, Timeline } from '../src/storybook/fixtures.ts';
import { EMPTY_REPORT } from '../src/storybook/report-fixture.ts';

describe('回报只属于对应的结束条目', () => {
  const timeline = new Timeline()
    .user('开发')
    .tool('Edit', 'src/page.ts')
    .turnEnd('completed')
    .user('截图')
    .text('没有权限')
    .turnEnd('completed')
    .user('继续');
  const blocks = registerBlocks(timeline.items);
  const first = blocks[0]!.at(-1)!.id;
  const second = blocks[1]!.at(-1)!.id;
  const applied = { ...EMPTY_REPORT, turnItemId: first, id: 'before', verification: 'none', at: '', conclusion: '' };
  it('生效回报和最近一次失败可以属于不同回合', () => {
    const work = session({ report: { ...applied, turnItemId: second, status: 'failed', error: '超时' } });
    expect(reportOfBlock([applied], blocks[0]!)).toBe(applied);
    expect(reportOfBlock([applied], blocks[1]!)).toBeUndefined();
    expect(attemptOnBlock(work, blocks[0]!)).toBeUndefined();
    expect(attemptOnBlock(work, blocks[1]!)).toBe('failed');
    expect(attemptOnBlock(work, blocks[2]!)).toBeUndefined();
  });
  it('进行中、只有压缩或额度结束的块均不能顶替最后一个已结束回合', () => {
    const empty = new Timeline().turnEnd('usage_limit').items;
    const list = [empty, blocks[0]!, [{ ...empty[0]!, kind: 'compaction' }, ...empty], blocks[1]!, empty, blocks[2]!];
    expect(lastEndedTurn(list, turnNumbers(list, 3))).toMatchObject({ block: blocks[1], number: 5 });
  });
  it('消息、回答、回报独立展开，再次点按只收起同一回合的同一部位', () => {
    const keys = [partKey(first, 'reply'), partKey(first, 'opening'), partKey(second, 'report')];
    const opened = keys.reduce((held, key) => togglePart(held, key), new Set<string>());
    expect([...togglePart(opened, keys[1]!)]).toEqual([keys[0], keys[2]]);
    expect(opened.size).toBe(3);
  });
});
