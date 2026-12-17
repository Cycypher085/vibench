import { describe, expect, it } from 'vitest';
import { foldMessage } from '../src/lib/coordinator-message.ts';

const bytes = (value: string) => new TextEncoder().encode(value).length;
const long = '正文'.repeat(400);
const fence = '```';

describe('发送气泡按 UTF-8 字节或原文行数折叠', () => {
  it('恰好 2048 字节、40 行都保留，单独越过任一条就折叠', () => {
    const exact = '汉'.repeat(669) + 'ab' + '\r\n'.repeat(19) + '\n';
    expect(bytes(exact)).toBe(2048);
    expect(foldMessage(exact)).toBeNull();
    expect(foldMessage(exact + 'x')).not.toBeNull();
    const rows = Array.from({ length: 40 }, (_, i) => String(i)).join('\r\n');
    expect(foldMessage(rows)).toBeNull();
    expect(foldMessage(rows + '\r\n40')).toMatchObject({
      head: '0\n1',
      tail: '26\r\n27\r\n28\r\n29\r\n30\r\n31\r\n32\r\n33\r\n34\r\n35\r\n36\r\n37\r\n38\r\n39\r\n40',
    });
  });

  it('跳过开头空行，末尾优先整行，其次句首；整行恰好 900 字节也保留', () => {
    const text = '\n第一行\n  \n第二行\n' + long;
    expect(foldMessage(text + '\n' + '文'.repeat(300))).toMatchObject({
      head: '第一行\n第二行',
      tail: '文'.repeat(300),
      midLine: false,
    });
    expect(foldMessage(text + '。' + '字'.repeat(225) + '\n收到  \n')).toMatchObject({
      tail: '字'.repeat(225) + '\n收到',
      midLine: true,
    });
    expect(foldMessage(long)).toMatchObject({ head: '正文'.repeat(40) + '…', tail: '正文'.repeat(150) });
    expect(foldMessage('x'.repeat(2100) + '. ' + 'y'.repeat(750))?.tail).toBe('y'.repeat(750));
    expect(foldMessage(long + '\n第 123 行\n' + '汉'.repeat(296))?.tail).toBe('第 123 行\n' + '汉'.repeat(296));
  });

  it('代码块后还有足够正文就跳过残块，否则从整行展示末尾的代码', () => {
    const lines = Array.from({ length: 20 }, (_, i) => '  return ' + i);
    const code = [long, fence + 'ts', ...lines, fence].join('\n');
    expect(foldMessage(code)?.tail).toBe([...lines.slice(-14), fence].join('\n'));
    expect(foldMessage(code + '\n' + '后续'.repeat(40))?.tail).toBe('后续'.repeat(40));
  });

  it('两端都避开附件占位，Worker 在折叠处和文后列出的附件都保留', () => {
    const path = '[Image #1: /tmp/图片.png]';
    for (const ref of ['![[图片.png]]', path]) {
      const text = 'a'.repeat(235) + ref + long + ref + 'b'.repeat(895);
      const view = foldMessage(text, ref === path ? 'worker' : ['图片.png'])!;
      expect(view.head).toBe('a'.repeat(235) + '…');
      expect(view.tail).toBe('b'.repeat(895));
    }
    const view = foldMessage(long + path + long + '\n\nAttachments not referenced above:\n[File: /a/x.md]', 'worker')!;
    expect(view.files.map((file) => file.name)).toEqual(['图片.png', 'x.md']);
    expect(view.tail).toBe('正文'.repeat(150));
  });

  it('任意组合的字素都完整，头尾不重叠，尾部同时受字节数和行数约束（固定种子）', () => {
    const tokens = ['👩🏽‍💻', 'e\u0301', '🇨🇳', '中', 'a', '。', '\n', ' '];
    let seed = 0x1215;
    for (let i = 0; i < 120; i++) {
      const chars = Array.from({ length: 750 }, () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return tokens[(seed >>> 16) % (i % 2 ? tokens.length : 5)]!;
      });
      const text = chars.join('');
      const view = foldMessage(text)!;
      expect(bytes(view.tail)).toBeLessThanOrEqual(900);
      expect(view.tail.split('\n').length).toBeLessThanOrEqual(15);
      expect(text.trimEnd().endsWith(view.tail)).toBe(true);
      const boundaries = new Set([0]);
      let offset = 0;
      for (const c of chars) boundaries.add((offset += c.length));
      const start = text.trimEnd().length - view.tail.length;
      expect(boundaries.has(start)).toBe(true);
      if (!text.includes('\n')) {
        const head = view.head.replace(/…$/, '');
        expect(boundaries.has(head.length)).toBe(true);
        expect(text.slice(0, start).startsWith(head)).toBe(true);
      }
    }
  });
});
