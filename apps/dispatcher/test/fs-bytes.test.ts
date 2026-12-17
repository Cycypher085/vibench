import { afterAll, describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FS_READ_BYTES_MAX } from '@vibench/protocol';
import { fsReadBytes, fsStat } from '../src/commands/fs.ts';

const root = mkdtempSync(join(tmpdir(), 'vibench-fs-bytes-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const path = join(root, 'bytes.bin');
const bytes = Buffer.alloc(FS_READ_BYTES_MAX * 2 + 17);
for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
writeFileSync(path, bytes);
const modifiedAt = statSync(path).mtime.toISOString();
const empty = join(root, 'empty');
writeFileSync(empty, '');

describe('fs.stat', () => {
  it.each([false, undefined])('returns metadata without sha256 when hash is %s', async (hash) => {
    expect(await fsStat({ path, hash })).toEqual({ path, size: bytes.length, modifiedAt });
  });
  it('hashes the entire multi-chunk binary file', async () => {
    expect(await fsStat({ path, hash: true })).toEqual({
      path, size: bytes.length, modifiedAt,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
  });
  it('hashes an empty file', async () => {
    expect((await fsStat({ path: empty, hash: true })).sha256).toBe(createHash('sha256').digest('hex'));
  });
});

describe('fs.readBytes', () => {
  it('reassembles consecutive chunks byte for byte and marks only the last EOF', async () => {
    const chunks: Buffer[] = [];
    for (let offset = 0; offset < bytes.length; offset += FS_READ_BYTES_MAX) {
      const result = await fsReadBytes({ path, offset, length: FS_READ_BYTES_MAX });
      expect(result).toMatchObject({ path, offset, size: bytes.length, modifiedAt,
        eof: offset + FS_READ_BYTES_MAX >= bytes.length });
      const chunk = Buffer.from(result.base64, 'base64');
      expect(chunk).toEqual(bytes.subarray(offset, offset + FS_READ_BYTES_MAX));
      chunks.push(chunk);
    }
    expect(Buffer.concat(chunks)).toEqual(bytes);
  });
  it('reads an unaligned range crossing a chunk boundary', async () => {
    const offset = FS_READ_BYTES_MAX - 5;
    const result = await fsReadBytes({ path, offset, length: 13 });
    expect(Buffer.from(result.base64, 'base64')).toEqual(bytes.subarray(offset, offset + 13));
    expect(result.eof).toBe(false);
  });
  it.each([bytes.length, bytes.length + 10])('returns empty EOF at offset %i', async (offset) => {
    expect(await fsReadBytes({ path, offset, length: 20 })).toMatchObject({ offset, base64: '', eof: true });
  });
  it('returns empty EOF for an empty file', async () => {
    expect(await fsReadBytes({ path: empty, offset: 0, length: 1 })).toMatchObject({ size: 0, base64: '', eof: true });
  });
});

for (const [name, read] of [
  ['fs.stat', (path: string) => fsStat({ path, hash: true })],
  ['fs.readBytes', (path: string) => fsReadBytes({ path, offset: 0, length: 10 })],
] as const) {
  describe(name + ' errors', () => {
    it.each([[join(root, 'missing'), 'path_not_found'], [root, 'not_a_file']])('rejects %s as %s', async (path, code) => {
      const error = await read(path!).then(() => null, (error: unknown) => error);
      expect(error).toMatchObject({ code });
    });
  });
}
