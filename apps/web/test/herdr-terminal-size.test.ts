import { describe, expect, it } from 'vitest';
import { snapFontSize, terminalSize } from '../src/features/herdr/terminal/size.ts';

describe('终端尺寸', () => {
  it('390 宽缩小字号，至少显示 62 列', () => {
    const size = terminalSize(366, 420);
    expect(size.cols).toBeGreaterThanOrEqual(62);
    expect(size.fontSize).toBeLessThan(14);
    expect(size.cols * size.fontSize * 0.6).toBeLessThanOrEqual(366 + 1e-9);
  });
  it('电脑放得下原尺寸时维持原尺寸，窄 pane 不加宽', () => {
    expect(terminalSize(1200, 900, { cols: 100, rows: 35 })).toMatchObject({ cols: 100, rows: 35, fontSize: snapFontSize(14, 0.6) });
    expect(terminalSize(390, 500, { cols: 45, rows: 30 })).toMatchObject({ cols: 45, rows: 30, fontSize: snapFontSize(14, 0.6) });
  });
  it('窗口与键盘改变高度时重新计算行数，零空间仍有一行', () => {
    expect(terminalSize(600, 200).rows).toBeLessThan(terminalSize(600, 500).rows);
    expect(terminalSize(0, 0).rows).toBe(1);
  });
});


describe('整数格宽字号', () => {
  it('向下取整格宽，不超过原字号', () => {
    const size = snapFontSize(13.37, 0.6154);
    expect(size * 0.6154).toBeCloseTo(8, 10);
    expect(size).toBeLessThanOrEqual(13.37);
  });
  it('接近整数格宽时保留原字号', () => {
    expect(snapFontSize(13, 0.6154)).toBeCloseTo(13, 2);
    expect(snapFontSize(10, 0.6)).toBe(10);
  });
  it('极小值至少保留一个像素的格宽', () => {
    expect(snapFontSize(0.5, 0.6)).toBe(1 / 0.6);
  });
});


describe('取整后的空间', () => {
  it('省下的宽度与高度变成更多列和行，且不超出可用空间', () => {
    const width = 366, height = 420, ratio = 0.6154, lineRatio = 1.2;
    const before = width / (62 * ratio);
    const size = terminalSize(width, height, undefined, ratio, lineRatio);
    const cell = size.fontSize * ratio;
    expect(size.fontSize).toBe(snapFontSize(before, ratio));
    expect(size.cols).toBeGreaterThan(62);
    expect(size.cols * cell).toBeLessThanOrEqual(width);
    expect(width - size.cols * cell).toBeLessThan(cell);
    expect(size.rows).toBeGreaterThan(Math.floor(height / (before * lineRatio)));
    expect(size.rows * size.fontSize * lineRatio).toBeLessThanOrEqual(height);
    expect(height - size.rows * size.fontSize * lineRatio).toBeLessThan(size.fontSize * lineRatio);
  });
  it('多出来的空间仍不突破原 pane 的列数与行数', () => {
    expect(terminalSize(366, 420, { cols: 62, rows: 20 }, 0.6154)).toMatchObject({ cols: 62, rows: 20 });
    expect(terminalSize(366, 420, { cols: 45, rows: 20 }, 0.6154)).toMatchObject({ cols: 45, rows: 20 });
  });
});
