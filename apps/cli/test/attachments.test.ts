import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdirSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ATTACHMENT_MAX_BYTES, ATTACHMENTS_PER_ISSUE } from '@vibench/connection/attachments';
import { prepareAttachments } from '../src/attachments.ts';
import { tempDir } from './support/run.ts';

let dir: ReturnType<typeof tempDir>;
beforeEach(() => { dir = tempDir('vb-images-'); });
afterEach(() => dir.remove());

const png = '89504e470d0a1a0a0000000d494844520000001200000034';
function image(name: string, hex: string) {
  const path = join(dir.path, name);
  writeFileSync(path, Buffer.from(hex, 'hex'));
  return path;
}

test.each([
  ['PNG', png],
  ['GIF', '474946383961120034000000002c000000001200340000'],
  ['JPEG', 'ffd8ffe100040000ffffc2000b080034001201011100ffd9'],
  ['WebP VP8X', '524946461600000057454250565038580a00000000000000110000330000'],
  ['WebP VP8L', '5249464612000000574542505650384c050000002f11c00c0000'],
  ['WebP VP8', '524946461600000057454250565038200a0000000000009d012a12003400'],
])('%s 的尺寸取自文件头', (_, hex) => {
  expect(prepareAttachments([image('图', hex!)], '![[图]]')).toMatchObject([{ name: '图', width: 18, height: 52 }]);
});

test('按上传顺序清洗、消解重名，用最终名字匹配占位符', () => {
  mkdirSync(join(dir.path, 'sub'));
  const files = [image('a|b.png', png), image('sub/a-b.png', png)];
  expect(prepareAttachments(files, '![[a-b-2.png]] ![[a-b.png]]').map(f => f.name)).toEqual(['a-b.png', 'a-b-2.png']);
});

test('超限、缺文件、缺引用、未知格式或截短的文件头均指明原因', () => {
  const path = image('big.png', png);
  truncateSync(path, ATTACHMENT_MAX_BYTES + 1);
  expect(() => prepareAttachments([path], '')).toThrow(/big.png.*16 MiB/);
  expect(() => prepareAttachments(Array(ATTACHMENTS_PER_ISSUE + 1).fill(path), '')).toThrow('20');
  expect(() => prepareAttachments([join(dir.path, 'missing.jpg')], '')).toThrow('missing.jpg');
  expect(() => prepareAttachments([], 'a ![[forgot.png]]')).toThrow('forgot.png');
  for (const hex of ['0000000000', 'ffd8ffe1ffff', '89504e47']) {
    expect(() => prepareAttachments([image('bad.png', hex)], '')).toThrow('bad.png');
  }
});
