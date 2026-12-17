import { describe, expect, it } from '@vibench/test-kit';
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_NAME_MAX_CHARS,
  ATTACHMENTS_PER_ISSUE,
  attachmentName,
  attachmentPlaceholder,
  findPlaceholders,
  uniqueAttachmentName,
} from '../src/attachments.ts';

const utf8 = (value: string) => new TextEncoder().encode(value).length;

describe('附件上限', () => {
  it('单个文件 16 MiB，一个 Issue 20 个', () => {
    expect(ATTACHMENT_MAX_BYTES).toBe(16 * 1024 * 1024);
    expect(ATTACHMENTS_PER_ISSUE).toBe(20);
  });
});

describe('attachmentName：把用户的文件名规整成能当路径最后一段、也能放进占位符的名字', () => {
  it('普通文件名不变', () => {
    for (const name of ['image.png', 'design login.png', '设计稿.pdf', '.env', 'Makefile', 'a.tar.gz', '...'])
      expect(attachmentName(name)).toBe(name);
  });

  it('截短后只剩 . 或 .. 的也变成 file（property test 找到的）', () => {
    expect(attachmentName(`.${' '.repeat(120)}.`)).toBe('file');
    expect(attachmentName(`..${' '.repeat(130)}x`)).toBe('file');
  });

  it('去掉首尾空白', () => {
    expect(attachmentName('  report.log \n')).toBe('report.log');
  });

  it('路径分隔符、方括号、竖线、换行和控制字符换成 -', () => {
    expect(attachmentName('a/b\\c[d]e|f.txt')).toBe('a-b-c-d-e-f.txt');
    expect(attachmentName('a\nb\rc\td\u0000e\u007f.txt')).toBe('a-b-c-d-e-.txt');
    expect(attachmentName('../../etc/passwd')).toBe('..-..-etc-passwd');
  });

  it('空的、只剩空白的、. 和 .. 变成 file', () => {
    for (const name of ['', '   ', '.', '..', ' .. ']) expect(attachmentName(name)).toBe('file');
  });

  it(`超过 ${ATTACHMENT_NAME_MAX_CHARS} 个字符时截短，保留扩展名`, () => {
    const name = attachmentName(`${'a'.repeat(300)}.png`);
    expect(name).toBe(`${'a'.repeat(ATTACHMENT_NAME_MAX_CHARS - 4)}.png`);
  });

  it('按字符截，不切开 emoji；中文名的 UTF-8 长度不超过文件系统的 255 字节', () => {
    const emoji = attachmentName(`${'😀'.repeat(200)}.txt`);
    expect(emoji.endsWith('.txt')).toBe(true);
    expect(emoji).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    const chinese = attachmentName(`${'设'.repeat(200)}.pdf`);
    expect(chinese.endsWith('.pdf')).toBe(true);
    expect(utf8(chinese)).toBeLessThanOrEqual(240);
  });

  it('扩展名本身很长时当作名字的一部分截短', () => {
    const name = attachmentName(`a.${'x'.repeat(300)}`);
    expect(Array.from(name)).toHaveLength(ATTACHMENT_NAME_MAX_CHARS);
  });

  it('规整过的名字再规整一次不变', () => {
    for (const raw of ['a/b.png', ' x ', '', `${'a'.repeat(300)}.png`, `${'设'.repeat(200)}.pdf`, '[[x]]'])
      expect(attachmentName(attachmentName(raw))).toBe(attachmentName(raw));
  });
});

describe('uniqueAttachmentName：和已有附件重名时在扩展名前加序号', () => {
  it('不重名时不变', () => {
    expect(uniqueAttachmentName('image.png', ['other.png'])).toBe('image.png');
  });

  it('从 2 开始编号，跳过已占用的', () => {
    expect(uniqueAttachmentName('image.png', ['image.png'])).toBe('image-2.png');
    expect(uniqueAttachmentName('image.png', new Set(['image.png', 'image-2.png']))).toBe('image-3.png');
  });

  it('没有扩展名、点开头的文件、多段扩展名', () => {
    expect(uniqueAttachmentName('Makefile', ['Makefile'])).toBe('Makefile-2');
    expect(uniqueAttachmentName('.env', ['.env'])).toBe('.env-2');
    expect(uniqueAttachmentName('a.tar.gz', ['a.tar.gz'])).toBe('a.tar-2.gz');
  });

  it('大小写敏感', () => {
    expect(uniqueAttachmentName('Image.png', ['image.png'])).toBe('Image.png');
  });

  it('加了序号的名字仍是规整过的名字，不会被截回原名', () => {
    const long = attachmentName(`${'a'.repeat(300)}.png`);
    const next = uniqueAttachmentName(long, [long]);
    expect(next).not.toBe(long);
    expect(next.endsWith('-2.png')).toBe(true);
    expect(attachmentName(next)).toBe(next);
  });
});

describe('占位符', () => {
  it('样式是 ![[文件名]]', () => {
    expect(attachmentPlaceholder('design-login.png')).toBe('![[design-login.png]]');
  });

  it('只认对得上附件名的，按出现顺序返回位置', () => {
    const text = 'see ![[a.png]] and ![[foo]] then ![[b.log]]\n![[a.png]]';
    const found = findPlaceholders(text, ['a.png', 'b.log']);
    expect(found.map((p) => p.name)).toEqual(['a.png', 'b.log', 'a.png']);
    for (const p of found) expect(text.slice(p.start, p.end)).toBe(attachmentPlaceholder(p.name));
  });

  it('大小写敏感；名字里不能跨行、不能有方括号和竖线', () => {
    expect(findPlaceholders('![[A.png]]', ['a.png'])).toEqual([]);
    expect(findPlaceholders('![[a\n.png]]', ['a\n.png'])).toEqual([]);
    expect(findPlaceholders('![[x|y]]', ['x|y'])).toEqual([]);
  });

  it('没有附件时一个也不认', () => {
    expect(findPlaceholders('![[a.png]]', [])).toEqual([]);
  });

  it('![[[ 开头的不算占位符', () => {
    const text = '![[[a.png]]';
    const found = findPlaceholders(text, ['a.png']);
    expect(found).toEqual([]);
  });

  it('规整出的名字都能放进占位符被认出来', () => {
    for (const raw of ['a]]b.png', 'x|y', 'line\nbreak', ' 设计 稿.png ']) {
      const name = attachmentName(raw);
      expect(findPlaceholders(`>${attachmentPlaceholder(name)}<`, [name]).map((p) => p.name)).toEqual([name]);
    }
  });
});
