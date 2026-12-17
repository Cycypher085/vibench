// Inspect the bytes that will actually be uploaded. Hold them until all files and references pass
// so a later missing file (or a file replaced on disk) cannot cause a partially validated upload.
import { readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import {
  ATTACHMENT_MAX_BYTES, ATTACHMENTS_PER_ISSUE, attachmentName, findPlaceholders, uniqueAttachmentName,
} from '@vibench/connection/attachments';
import { CliError } from './client.ts';

function jpegSize(bytes: Buffer) {
  let at = 2;
  while (at + 3 < bytes.length && bytes[at] === 0xff) {
    at++;
    const marker = bytes[at]!;
    if (marker === 0xff) continue;
    if (marker === 0xda || marker === 0xd9) break;
    at++;
    const length = bytes.readUInt16BE(at);
    if (length < 2 || at + length > bytes.length) break;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && length >= 8)
      return { width: bytes.readUInt16BE(at + 5), height: bytes.readUInt16BE(at + 3) };
    at += length;
  }
}

function imageSize(bytes: Buffer) {
  const tag = (at: number, size: number) => bytes.toString('latin1', at, at + size);
  if (bytes.length >= 24 && tag(0, 8) === '\x89PNG\r\n\x1a\n' && tag(12, 4) === 'IHDR')
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  if (bytes.length >= 13 && ['GIF87a', 'GIF89a'].includes(tag(0, 6)))
    return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return jpegSize(bytes);
  if (tag(0, 4) !== 'RIFF' || tag(8, 4) !== 'WEBP') return;
  const chunk = tag(12, 4);
  if (chunk === 'VP8X' && bytes.length >= 30)
    return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
  if (chunk === 'VP8L' && bytes.length >= 25 && bytes[20] === 0x2f) {
    const bits = bytes.readUInt32LE(21);
    return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) };
  }
  if (chunk === 'VP8 ' && bytes.length >= 30 && tag(23, 3) === '\x9d\x01\x2a')
    return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
}

function readAttachment(path: string) {
  const stat = statSync(path, { throwIfNoEntry: false });
  if (!stat?.isFile()) throw new CliError(`附件不存在或不是普通文件：${path}`);
  const tooBig = () => new CliError(`${path} 超过每张图片 16 MiB 的上限`);
  if (stat.size > ATTACHMENT_MAX_BYTES) throw tooBig();
  const bytes = readFileSync(path);
  if (bytes.length > ATTACHMENT_MAX_BYTES) throw tooBig();
  const size = imageSize(bytes);
  if (!size?.width || !size.height) throw new CliError(`${path} 无法读取图片宽高，支持 PNG、JPEG、GIF、WebP`);
  return { bytes, ...size };
}

export function prepareAttachments(paths: string[], description: string) {
  if (paths.length > ATTACHMENTS_PER_ISSUE) throw new CliError(`一个 Issue 最多可附 ${ATTACHMENTS_PER_ISSUE} 张图片`);
  const names = new Set<string>();
  const images = paths.map(path => {
    const name = uniqueAttachmentName(attachmentName(basename(path)), names);
    names.add(name);
    return { name, ...readAttachment(path) };
  });
  // findPlaceholders only returns references to supplied names. Include the description's candidate
  // names so references with no matching --attach can be diagnosed too.
  const candidates = Array.from(description.matchAll(/!\[\[([^\[\]\n|]+)\]\]/g), match => match[1]!);
  for (const { name } of findPlaceholders(description, candidates))
    if (!names.has(name)) throw new CliError(`描述引用了 ![[${name}]]，缺少对应的 --attach 文件`);
  return images;
}
