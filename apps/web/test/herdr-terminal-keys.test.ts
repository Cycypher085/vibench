import { describe, expect, it } from 'vitest';
import { controlKey, pasteText, terminalKeys, wheelText } from '../src/features/herdr/terminal/keys.ts';

describe('终端输入字节', () => {
  it('工具栏按 P6 发送 CSI、CR、DEL 和控制字节', () => {
    expect(terminalKeys).toEqual({
      Esc: '\x1b',
      Tab: '\t',
      'Shift+Tab': '\x1b[Z',
      '↑': '\x1b[A',
      '↓': '\x1b[B',
      '←': '\x1b[D',
      '→': '\x1b[C',
      Enter: '\r',
      Backspace: '\x7f',
      'Ctrl+C': '\x03',
      'Ctrl+U': '\x15',
      ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [String(i + 1), String(i + 1)])),
    });
  });
  it('粘住的 Ctrl 加 a–z，其他键保持原字节', () => {
    for (let i = 0; i < 26; i++) expect(controlKey(String.fromCharCode(97 + i))).toBe(String.fromCharCode(i + 1));
    expect(controlKey('A')).toBe('\x01');
    expect(controlKey('\x1b[A')).toBe('\x1b[A');
    expect(controlKey('1')).toBe('1');
  });
  it('多行包 bracketed paste，保留中文、首尾空白和换行', () => {
    expect(pasteText('  中文\n第二行\n ')).toBe('\x1b[200~  中文\n第二行\n \x1b[201~');
    expect(pasteText('a\rb')).toBe('\x1b[200~a\rb\x1b[201~');
  });
  it.each(['只回复 HD2-SINGLE-ACK。', '  中文 ', '/permissions'])('单行整段粘贴后由 Server 单独提交：%s', (text) => {
    expect(pasteText(text)).toBe(`\x1b[200~${text}\x1b[201~`);
  });
  it('SGR 滚轮每行一次、坐标从 1 开始，不使用 scroll 路由', () => {
    expect(wheelText(-3, { column: 0, row: 2 })).toBe('\x1b[<64;1;3M'.repeat(3));
    expect(wheelText(2, { column: 4, row: 0 })).toBe('\x1b[<65;5;1M'.repeat(2));
    expect(wheelText(0, { column: 0, row: 0 })).toBe('');
  });
});
