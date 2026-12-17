import { describe, expect, it } from 'vitest';
import { TABS, tabParam } from '../src/features/workbench/workbench-context.ts';

// The Workbench's sidebar tab from the address (`?tab=`): a tab it does not know opens 轮到你.

describe('Workbench 侧栏的标签', () => {
  it('四个标签依次是轮到你、工作中、暂缓、已结束', () => {
    expect(TABS.map((tab) => tab.label)).toEqual(['轮到你', '工作中', '暂缓', '已结束']);
    expect(TABS.map((tab) => tab.tab)).toEqual(['attention', 'working', 'hold', 'ended']);
  });

  it('工作中和暂缓空着时说清各收什么', () => {
    const about = (tab: string) => TABS.find((held) => held.tab === tab)!;
    expect(about('working')).toMatchObject({ empty: '没有工作中的 Issue', hint: 'Agent 在工作或在排队的 Issue 在这里。' });
    expect(about('hold')).toMatchObject({ empty: '没有暂缓的 Issue', hint: '草稿和你搁置的 Issue 在这里。' });
  });

  it('地址里的标签认得就用它，没有或不认得就是轮到你', () => {
    expect(tabParam('ended')).toBe('ended');
    expect(tabParam('working')).toBe('working');
    expect(tabParam('hold')).toBe('hold');
    expect(tabParam(null)).toBe('attention');
    expect(tabParam('bogus')).toBe('attention');
  });

  it('以前的链接：进行中进工作中，未开始进暂缓', () => {
    expect(tabParam('active')).toBe('working');
    expect(tabParam('todo')).toBe('hold');
  });
});
