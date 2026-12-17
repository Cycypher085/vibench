import { describe, expect, it } from 'vitest';
import { blockNotes, currentBlock, READING_LINE } from '../src/lib/issue-blocks.ts';

// Which block of the issue column is being read as it scrolls (issue header plan「4. 区块导航」):
// the block navigation in the header names it.

// Four blocks whose tops are at 60, 400, 900 and 1500 in a column 800 tall, its content 1700.
const TOPS = [60, 400, 900, 1500];
const at = (scrollTop: number) => currentBlock(TOPS, scrollTop, 800, 1700);

describe('读到的是哪一块', () => {
  it('最顶上是第一块，哪怕第一块的顶边还在阅读线下面', () => {
    expect(at(0)).toBe(0);
    expect(currentBlock([120, 130], 0, 800, 1700)).toBe(0);
  });

  it('顶边到了阅读线（往下 48）以上的最后一块', () => {
    expect(READING_LINE).toBe(48);
    expect(at(400 - 48)).toBe(1);
    expect(at(400 - 49)).toBe(0);
    // Jumped to, a block stops 16px under the top: it is the one read.
    expect(at(900 - 16)).toBe(2);
  });

  it('滚到底：最后一块，哪怕它太矮、顶边到不了阅读线', () => {
    // Two pixels short of the end the line decides; at the end the short last block is read.
    expect(at(1700 - 800 - 2)).toBe(2);
    expect(at(1700 - 800)).toBe(3);
    // Within a pixel of the end, as a fractional scroll stops.
    expect(at(1700 - 800 - 0.5)).toBe(3);
  });

  it('内容太短、滚不动：停在第一块', () => {
    expect(currentBlock([60, 300, 500], 0, 800, 800)).toBe(0);
  });

  it('没有块：-1', () => {
    expect(currentBlock([], 300, 800, 1700)).toBe(-1);
  });
});

describe('导航里名字旁边的附注', () => {
  it('等了多久、第几位、几条、几批、几次', () => {
    expect(blockNotes.waited('11 分钟')).toBe('等了 11 分钟');
    // A space only before a figure (V2): 等了不到 1 分钟.
    expect(blockNotes.waited('不到 1 分钟')).toBe('等了不到 1 分钟');
    expect(blockNotes.place(2)).toBe('第 2 位');
    expect(blockNotes.place(null)).toBeUndefined();
    expect(blockNotes.rows(12)).toBe('12 条');
    expect(blockNotes.batches(2)).toBe('共 2 批');
    expect(blockNotes.times(3)).toBe('共 3 次');
  });

  it('worktree：和标签一样的 ↑领先 ↓落后 *改动；什么都没有时不写', () => {
    expect(blockNotes.worktree({ ahead: 3, behind: 0, dirty: true })).toBe('↑3 *');
    expect(blockNotes.worktree({ ahead: 5, behind: 8, dirty: false })).toBe('↑5 ↓8');
    expect(blockNotes.worktree({ ahead: 0, behind: 0, dirty: false })).toBeUndefined();
    expect(blockNotes.worktree(undefined)).toBeUndefined();
  });
});

// A fixed-seed draw of columns: blocks at any height, scrolled anywhere.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

interface Column {
  tops: number[];
  clientHeight: number;
  scrollHeight: number;
}

function drawColumn(next: () => number): Column {
  const count = 1 + Math.floor(next() * 9);
  // A brief and notices above the first block, then blocks of any height, some very short (a last one that cannot reach the line).
  let top = Math.floor(next() * 200);
  const tops: number[] = [];
  for (let index = 0; index < count; index++) {
    tops.push(top);
    top += next() < 0.3 ? 20 + Math.floor(next() * 60) : 100 + Math.floor(next() * 1500);
  }
  const clientHeight = 300 + Math.floor(next() * 700);
  // Content shorter than the column now and then: it does not scroll.
  const scrollHeight = Math.max(top + Math.floor(next() * 80), next() < 0.1 ? clientHeight : 0);
  return { tops, clientHeight, scrollHeight };
}

describe('任何一栏（固定种子生成）', () => {
  const next = rng(20261124);
  const columns = Array.from({ length: 300 }, () => drawColumn(next));

  it('读到的那一块：顶边过了阅读线、下一块还没过；只有最顶上和滚到底例外', () => {
    for (const { tops, clientHeight, scrollHeight } of columns) {
      const end = Math.max(0, scrollHeight - clientHeight);
      for (let step = 0; step <= 40; step++) {
        const scrollTop = (end * step) / 40;
        const index = currentBlock(tops, scrollTop, clientHeight, scrollHeight);
        const line = scrollTop + READING_LINE;
        const where = `${tops.join(',')} at ${scrollTop} of ${end}`;
        expect(index, where).toBeGreaterThanOrEqual(0);
        expect(index, where).toBeLessThan(tops.length);
        if (scrollTop === 0) expect(index, where).toBe(0);
        else if (scrollTop >= end - 1) expect(index, where).toBe(tops.length - 1);
        else {
          if (index > 0) expect(tops[index]!, where).toBeLessThanOrEqual(line);
          if (index < tops.length - 1) expect(tops[index + 1]!, where).toBeGreaterThan(line);
        }
      }
    }
  });

  it('往下滚只会往后走，不会跳回前面的块；滚到底总是最后一块', () => {
    for (const { tops, clientHeight, scrollHeight } of columns) {
      const end = Math.max(0, scrollHeight - clientHeight);
      let before = 0;
      for (let step = 0; step <= 60; step++) {
        const index = currentBlock(tops, (end * step) / 60, clientHeight, scrollHeight);
        expect(index, `${tops.join(',')} step ${step}`).toBeGreaterThanOrEqual(before);
        before = index;
      }
      if (end > 0) expect(currentBlock(tops, end, clientHeight, scrollHeight)).toBe(tops.length - 1);
    }
  });
});
