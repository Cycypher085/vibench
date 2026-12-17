import { describe, expect, it } from 'vitest';
import { EntryMemory, MAX_ENTRIES, scrollStep } from '../src/lib/entry-memory.ts';

// What the Issue column keeps per history entry (kb/docs/web/home-and-projects.md「滚动位置」): where it was
// scrolled to and which folds were open, so that going back lands on the same page.

describe('按历史记录项记住的值', () => {
  it('没写过的读出来是 undefined', () => {
    const memory = new EntryMemory();
    expect(memory.read('a', 'scroll')).toBeUndefined();
  });

  it('同一个记录项里各个名字互不影响，不同记录项也互不影响', () => {
    const memory = new EntryMemory();
    memory.write('a', 'scroll', 640);
    memory.write('a', 'last-words:r1', true);
    memory.write('b', 'scroll', 12);
    expect(memory.read('a', 'scroll')).toBe(640);
    expect(memory.read('a', 'last-words:r1')).toBe(true);
    expect(memory.read('b', 'scroll')).toBe(12);
    expect(memory.read('b', 'last-words:r1')).toBeUndefined();
  });

  it('再写同一个名字就是覆盖，false 也记得住', () => {
    const memory = new EntryMemory();
    memory.write('a', 'open', true);
    memory.write('a', 'open', false);
    expect(memory.read('a', 'open')).toBe(false);
  });

  it('字符串也能存（选中的标签页）', () => {
    const memory = new EntryMemory();
    memory.write('a', 'tab', '第 2 次');
    expect(memory.read('a', 'tab')).toBe('第 2 次');
  });

  it('不是有限数的值不记（序列化不了）', () => {
    const memory = new EntryMemory();
    memory.write('a', 'scroll', Number.NaN);
    memory.write('a', 'height', Number.POSITIVE_INFINITY);
    expect(memory.read('a', 'scroll')).toBeUndefined();
    expect(memory.read('a', 'height')).toBeUndefined();
  });

  it('forget 只忘掉一个记录项', () => {
    const memory = new EntryMemory();
    memory.write('a', 'scroll', 1);
    memory.write('b', 'scroll', 2);
    memory.forget('a');
    memory.forget('missing');
    expect(memory.read('a', 'scroll')).toBeUndefined();
    expect(memory.read('b', 'scroll')).toBe(2);
  });

  it('clear 清掉全部', () => {
    const memory = new EntryMemory();
    memory.write('a', 'scroll', 1);
    memory.clear();
    expect(memory.read('a', 'scroll')).toBeUndefined();
  });
});

describe('只留最近写过的记录项', () => {
  it(`超过 ${MAX_ENTRIES} 个，丢掉最早写的那个`, () => {
    const memory = new EntryMemory();
    for (let index = 0; index <= MAX_ENTRIES; index += 1) memory.write(`e${index}`, 'scroll', index);
    expect(memory.read('e0', 'scroll')).toBeUndefined();
    expect(memory.read('e1', 'scroll')).toBe(1);
    expect(memory.read(`e${MAX_ENTRIES}`, 'scroll')).toBe(MAX_ENTRIES);
  });

  it('刚写过的记录项不会被淘汰，哪怕它最早建立', () => {
    const memory = new EntryMemory();
    for (let index = 0; index < MAX_ENTRIES; index += 1) memory.write(`e${index}`, 'scroll', index);
    memory.write('e0', 'scroll', 999);
    memory.write('new', 'scroll', 1);
    expect(memory.read('e0', 'scroll')).toBe(999);
    expect(memory.read('e1', 'scroll')).toBeUndefined();
  });

  it('读不算写：只读过的记录项照样按写入的次序淘汰', () => {
    const memory = new EntryMemory();
    for (let index = 0; index < MAX_ENTRIES; index += 1) memory.write(`e${index}`, 'scroll', index);
    expect(memory.read('e0', 'scroll')).toBe(0);
    memory.write('new', 'scroll', 1);
    expect(memory.read('e0', 'scroll')).toBeUndefined();
  });
});

describe('写进 sessionStorage 的字符串', () => {
  it('写出去再读回来，值和淘汰的次序都在', () => {
    const memory = new EntryMemory();
    memory.write('a', 'scroll', 640);
    memory.write('a', 'open', true);
    memory.write('b', 'tab', '第 2 次');
    const back = EntryMemory.parse(memory.serialize());
    expect(back.read('a', 'scroll')).toBe(640);
    expect(back.read('a', 'open')).toBe(true);
    expect(back.read('b', 'tab')).toBe('第 2 次');
    // a was written first, so it is the first to go.
    for (let index = 0; index < MAX_ENTRIES - 1; index += 1) back.write(`e${index}`, 'scroll', index);
    expect(back.read('a', 'scroll')).toBeUndefined();
    expect(back.read('b', 'tab')).toBe('第 2 次');
  });

  it.each([
    ['没有这个键', null],
    ['空串', ''],
    ['不是 JSON', 'not json'],
    ['旧格式：一个平铺的对象', '{"a":1}'],
    ['数组', '[]'],
    ['版本不认识', '{"v":2,"entries":[]}'],
    ['entries 不是数组', '{"v":1,"entries":{}}'],
    ['记录项的形状不对', '{"v":1,"entries":[["a"]]}'],
    ['值的类型不对', '{"v":1,"entries":[["a",[["scroll",null]]]]}'],
    ['值是对象', '{"v":1,"entries":[["a",[["scroll",{"x":1}]]]]}'],
  ])('读到坏数据当作空，不抛错：%s', (_, raw) => {
    const memory = EntryMemory.parse(raw);
    expect(memory.read('a', 'scroll')).toBeUndefined();
    // And it still works as a memory.
    memory.write('a', 'scroll', 5);
    expect(memory.read('a', 'scroll')).toBe(5);
  });

  it(`读到的记录项多于 ${MAX_ENTRIES} 个，只留最后写的这么多`, () => {
    const entries = Array.from({ length: MAX_ENTRIES + 5 }, (_, index) => [`e${index}`, [['scroll', index]]]);
    const memory = EntryMemory.parse(JSON.stringify({ v: 1, entries }));
    expect(memory.read('e4', 'scroll')).toBeUndefined();
    expect(memory.read('e5', 'scroll')).toBe(5);
    expect(memory.read(`e${MAX_ENTRIES + 4}`, 'scroll')).toBe(MAX_ENTRIES + 4);
  });
});

describe('恢复滚动的一步（scrollStep）', () => {
  it('内容够高：直接到目标，这一步就到了', () => {
    expect(scrollStep(640, 2000, 800)).toEqual({ top: 640, reached: true });
  });

  it('正好滚到底也算到了', () => {
    expect(scrollStep(1200, 2000, 800)).toEqual({ top: 1200, reached: true });
  });

  it('内容还不够高：先滚到能到的最远处，还没到', () => {
    expect(scrollStep(1500, 1000, 800)).toEqual({ top: 200, reached: false });
  });

  it('内容比窗口还矮：留在 0，还没到', () => {
    expect(scrollStep(300, 500, 800)).toEqual({ top: 0, reached: false });
  });

  it('目标是 0：到了', () => {
    expect(scrollStep(0, 500, 800)).toEqual({ top: 0, reached: true });
  });

  it('差不到 1px 的小数误差不算没到（scrollTop 可能带小数，高度是取整的）', () => {
    expect(scrollStep(1200.5, 2000, 800)).toEqual({ top: 1200, reached: true });
  });

  it('目标不是有限的正数：当作 0', () => {
    expect(scrollStep(-5, 2000, 800)).toEqual({ top: 0, reached: true });
    expect(scrollStep(Number.NaN, 2000, 800)).toEqual({ top: 0, reached: true });
  });
});
