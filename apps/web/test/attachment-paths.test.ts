import { describe, expect, it } from 'vitest';
import { renderWithAttachments } from '@vibench/prompts';
import { attachmentPathParts, coordinatorFileId, type WordsWithFiles } from '../src/lib/attachment-paths.ts';

// The words a Worker got, as its session shows them (KI-162): the server turned each attached file into
// its path on the device ([Image: /…], [File: /…]) and listed the ones the words do not mention after a
// line of its own. The session draws each such file by its name; everything else stays as written.

const DIR = '/Users/me/.vibench/attachments/crd_01ABC/cfl_01DEF';

describe('Worker 收到的话里的附件按文件名画', () => {
  it('只认本 Coordinator 目录下的文件 ID，不按同名文件、任意路径或其他 Coordinator 猜', () => {
    for (const path of [
      '/tmp/图.png',
      '/crd_other/cfl_01DEF/图.png',
      '/crd_01ABC/../图.png',
      '/crd_01ABC/cfl_%2F/图.png',
      DIR + '/sub/图.png',
    ]) {
      expect(coordinatorFileId(path, 'crd_01ABC')).toBeUndefined();
    }
  });

  it('话里的图片和文件换成文件名，前后的字原样', () => {
    const text = `看这张 [Image: ${DIR}/shot.png] 和 [File: ${DIR}/notes.md]，然后改。`;
    expect(attachmentPathParts(text)).toEqual({
      parts: [
        { kind: 'text', text: '看这张 ' },
        { kind: 'file', name: 'shot.png', path: `${DIR}/shot.png`, image: true, ref: `[Image: ${DIR}/shot.png]` },
        { kind: 'text', text: ' 和 ' },
        { kind: 'file', name: 'notes.md', path: `${DIR}/notes.md`, image: false, ref: `[File: ${DIR}/notes.md]` },
        { kind: 'text', text: '，然后改。' },
      ],
      listed: [],
    });
  });

  it('话里没提到的附件：去掉 Server 加的那行说明，列成文件名', () => {
    const text = renderWithAttachments('先看日志', [
      { itemId: 'cfl_1', name: 'a.log', path: `${DIR}/a.log`, mime: 'text/plain', size: 1 },
      { itemId: 'cfl_2', name: 'b.png', path: `${DIR}/b.png`, mime: 'image/png', size: 1 },
    ]);
    const read = attachmentPathParts(text);
    expect(read.parts).toEqual([{ kind: 'text', text: '先看日志' }]);
    expect(read.listed.map((file) => [file.name, file.image])).toEqual([
      ['a.log', false],
      ['b.png', true],
    ]);
  });

  it('只发了附件：没有字，只有文件名', () => {
    const text = renderWithAttachments('', [
      { itemId: 'cfl_1', name: 'spec.pdf', path: `${DIR}/spec.pdf`, mime: 'application/pdf', size: 1 },
    ]);
    const read = attachmentPathParts(text);
    expect(read.parts).toEqual([]);
    expect(read.listed.map((file) => file.name)).toEqual(['spec.pdf']);
  });

  it('Issue 会话的编号图片 [Image #1: /…] 也认', () => {
    const read = attachmentPathParts(`[Image #1: ${DIR}/x.png]`);
    expect(read.parts).toEqual([
      { kind: 'file', name: 'x.png', path: `${DIR}/x.png`, image: true, ref: `[Image #1: ${DIR}/x.png]` },
    ]);
  });

  it('不是绝对路径、没有文件名、跨行的不当附件', () => {
    for (const text of [
      '[File: notes.md]',
      '[Image: path]',
      '[File: /tmp/]',
      '[File: /a\nb]',
      '[Doc: /a/b]',
      '[File:/a/b]',
    ]) {
      expect(attachmentPathParts(text)).toEqual({ parts: [{ kind: 'text', text }], listed: [] });
    }
  });

  it('说明那行后面不全是附件：整段当用户的字', () => {
    const text = `说明\n\nAttachments not referenced above:\n[File: ${DIR}/a.md]\n还有字`;
    const read = attachmentPathParts(text);
    expect(read.listed).toEqual([]);
    expect(read.parts.filter((part) => part.kind === 'file').map((part) => part.name)).toEqual(['a.md']);
    expect(unparse(read)).toBe(text);
  });
});

// Property, fixed seed: whatever the words and files, reading never loses or changes a character
// (put back, it is the text it came from); and what the server renders reads back as the user's words
// with each placeholder where it was and the unmentioned files in order.
describe('任意的话和附件（固定种子）', () => {
  const ALPHABET = ['a', 'Z', ' ', '\n', '[', ']', '!', '/', '#', '1', 'File', 'Image', ': ', '中', '，', '`'];
  const NAMES = ['a.png', 'b c.md', '截图 1@2x.jpg', 'x', 'report.final.pdf', '#1.txt'];

  it('投递根目录和文件名任意变化，仍按目录取同一个文件 ID', () => {
    const next = rng(0x22);
    for (let i = 0; i < 100; i++) {
      const root = Array.from({ length: 8 }, () => pick(next, ALPHABET)).join('');
      const path = '/' + root + '/crd_1/cfl_' + i + '/' + pick(next, NAMES);
      expect(coordinatorFileId(path, 'crd_1')).toBe('cfl_' + i);
      expect(coordinatorFileId(path, 'crd_2')).toBeUndefined();
    }
  });

  it('读出来再拼回去等于原文', () => {
    const next = rng(0x1a62);
    for (let round = 0; round < 2000; round++) {
      const pieces = Array.from({ length: Math.floor(next() * 14) }, () => pick(next, ALPHABET));
      if (next() < 0.5)
        pieces.splice(Math.floor(next() * (pieces.length + 1)), 0, `[File: ${DIR}/${pick(next, NAMES)}]`);
      const text = pieces.join('');
      expect(unparse(attachmentPathParts(text))).toBe(text);
    }
  });

  it('Server 拼的话读回来：占位符在原处，没提到的按顺序列出', () => {
    const next = rng(0x0162);
    const words = ALPHABET.filter((piece) => !piece.includes(':'));
    for (let round = 0; round < 2000; round++) {
      const files = NAMES.filter(() => next() < 0.4).map((name, index) => ({
        itemId: `cfl_${index}`,
        name,
        path: `${DIR}${index}/${name}`,
        mime: name.endsWith('.png') || name.endsWith('.jpg') ? 'image/png' : 'text/plain',
        size: 1,
      }));
      const mentioned = files.filter(() => next() < 0.5);
      const pieces = Array.from({ length: Math.floor(next() * 8) }, () => pick(next, words));
      for (const file of mentioned) pieces.splice(Math.floor(next() * (pieces.length + 1)), 0, `![[${file.name}]]`);
      const text = pieces.join('');
      const read = attachmentPathParts(renderWithAttachments(text, files));
      const back = read.parts.map((part) => (part.kind === 'text' ? part.text : `![[${part.name}]]`)).join('');
      expect(back).toBe(text);
      expect(read.listed.map((file) => file.name)).toEqual(
        files.filter((file) => !mentioned.includes(file)).map((file) => file.name),
      );
      for (const file of [...read.parts, ...read.listed]) {
        if (file.kind === 'file')
          expect(file.image).toBe(files.find((sent) => sent.path === file.path)!.mime.startsWith('image/'));
      }
    }
  });
});

const HEADER = '\n\nAttachments not referenced above:\n';

function unparse(read: WordsWithFiles): string {
  const words = read.parts.map((part) => (part.kind === 'text' ? part.text : part.ref)).join('');
  return read.listed.length === 0 ? words : words + HEADER + read.listed.map((file) => file.ref).join('\n');
}

function pick<T>(next: () => number, from: readonly T[]): T {
  return from[Math.floor(next() * from.length)]!;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
