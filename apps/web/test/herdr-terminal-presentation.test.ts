import { describe, expect, it } from 'vitest';
import { textPresentation } from '../src/features/herdr/terminal/presentation.ts';

describe('终端符号使用文字字形', () => {
  it.each(['⏺', '✳', '↔', '©'])('%s 补 VS15', (symbol) => {
    expect(textPresentation(`${symbol} Reading`)).toBe(`${symbol}\uFE0E Reading`);
  });
  it.each(['⏺\uFE0E', '⏺\uFE0F', '❤\u200D🔥', '☝🏽'])('保留显式选择与组合 %s', (text) => {
    expect(textPresentation(text)).toBe(text);
  });
  it.each(['🎉', '0123456789 # *', '\x1b[38;2;78;186;101m', '中文 ↓'])('保留 %s', (text) => {
    expect(textPresentation(text)).toBe(text);
  });
  it('重复转换不会重复添加选择符', () => {
    const text = textPresentation('⏺ Reading ✳');
    expect(textPresentation(text)).toBe(text);
  });
});
