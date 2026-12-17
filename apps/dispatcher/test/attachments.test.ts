// attachment.stat / attachment.write (protocol v12): copies of Issue attachments under attachment_root.
import { afterAll, describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ATTACHMENT_CHUNK_MAX } from '@vibench/protocol';
import { attachmentStat, attachmentWrite } from '../src/commands/attachments.ts';
import { CommandError } from '../src/errors.ts';

const base = mkdtempSync(join(tmpdir(), 'vibench-attachments-'));
afterAll(() => rmSync(base, { recursive: true, force: true }));
let next = 0;
const freshRoot = () => join(base, `root-${++next}`);

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const hello = Buffer.from('hello');
const ref = (bytes: Buffer, patch: Record<string, unknown> = {}) => ({
  scope: 'iss_1',
  itemId: 'ii_1',
  name: 'design login.png',
  sha256: sha256(bytes),
  size: bytes.length,
  ...patch,
});

async function failure(promise: Promise<unknown>): Promise<CommandError> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  if (!(error instanceof CommandError)) throw new Error(`expected a CommandError, got ${error}`);
  return error;
}

async function writeAll(root: string, bytes: Buffer, patch: Record<string, unknown> = {}) {
  const results = [];
  for (let offset = 0; offset < bytes.length || offset === 0; offset += ATTACHMENT_CHUNK_MAX) {
    const chunk = bytes.subarray(offset, offset + ATTACHMENT_CHUNK_MAX);
    results.push(await attachmentWrite({ ...ref(bytes, patch), offset, base64: chunk.toString('base64') }, root));
    if (bytes.length === 0) break;
  }
  return results;
}

describe('attachment.stat', () => {
  it('names the path <root>/<scope>/<itemId>/<name> and says it is not there yet, without making anything', async () => {
    const root = freshRoot();
    expect(await attachmentStat(ref(hello), root)).toEqual({
      path: join(root, 'iss_1', 'ii_1', 'design login.png'),
      present: false,
    });
    expect(existsSync(root)).toBe(false);
  });

  it('is present only when the file there has the same size and sha256', async () => {
    const root = freshRoot();
    const [result] = await writeAll(root, hello);
    expect(await attachmentStat(ref(hello), root)).toEqual({ path: result!.path, present: true });
    writeFileSync(result!.path, 'hellO');
    expect((await attachmentStat(ref(hello), root)).present).toBe(false);
    writeFileSync(result!.path, 'hello!');
    expect((await attachmentStat(ref(hello), root)).present).toBe(false);
  });

  it('a directory at the path is not the file', async () => {
    const root = freshRoot();
    mkdirSync(join(root, 'iss_1', 'ii_1', 'design login.png'), { recursive: true });
    expect((await attachmentStat(ref(hello), root)).present).toBe(false);
  });
});

describe('attachment.write', () => {
  it('writes a small file in one chunk and renames it into place once checked', async () => {
    const root = freshRoot();
    const [result] = await writeAll(root, hello);
    expect(result).toEqual({ path: join(root, 'iss_1', 'ii_1', 'design login.png'), complete: true });
    expect(readFileSync(result!.path, 'utf8')).toBe('hello');
    expect(existsSync(`${result!.path}.part`)).toBe(false);
  });

  it('reassembles several chunks byte for byte; only the last one completes', async () => {
    const root = freshRoot();
    const bytes = Buffer.alloc(ATTACHMENT_CHUNK_MAX * 2 + 7);
    for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
    const results = await writeAll(root, bytes);
    expect(results.map((r) => r.complete)).toEqual([false, false, true]);
    expect(sha256(readFileSync(results[2]!.path))).toBe(sha256(bytes));
  });

  it('writes an empty file', async () => {
    const root = freshRoot();
    const [result] = await writeAll(root, Buffer.alloc(0));
    expect(result!.complete).toBe(true);
    expect(readFileSync(result!.path).length).toBe(0);
  });

  it('offset 0 starts over: what an interrupted attempt left behind is dropped', async () => {
    const root = freshRoot();
    const bytes = Buffer.alloc(ATTACHMENT_CHUNK_MAX + 3, 1);
    await attachmentWrite(
      { ...ref(bytes), offset: 0, base64: Buffer.alloc(ATTACHMENT_CHUNK_MAX, 9).toString('base64') },
      root,
    );
    const results = await writeAll(root, bytes);
    expect(results.at(-1)!.complete).toBe(true);
    expect(sha256(readFileSync(results.at(-1)!.path))).toBe(sha256(bytes));
  });

  it('a chunk that does not continue the partial file is refused', async () => {
    const root = freshRoot();
    const bytes = Buffer.alloc(ATTACHMENT_CHUNK_MAX + 3, 1);
    const error = await failure(attachmentWrite({ ...ref(bytes), offset: ATTACHMENT_CHUNK_MAX, base64: 'AQEB' }, root));
    expect(error.code).toBe('invalid_command');
  });

  it('a file that does not match its sha256 is dropped with checksum_mismatch', async () => {
    const root = freshRoot();
    const error = await failure(
      attachmentWrite(
        { ...ref(hello, { sha256: sha256(Buffer.from('other')) }), offset: 0, base64: hello.toString('base64') },
        root,
      ),
    );
    expect(error.code).toBe('checksum_mismatch');
    const path = join(root, 'iss_1', 'ii_1', 'design login.png');
    expect(existsSync(path)).toBe(false);
    expect(existsSync(`${path}.part`)).toBe(false);
  });

  it('writing again replaces the copy at the same path', async () => {
    const root = freshRoot();
    const [first] = await writeAll(root, hello);
    const other = Buffer.from('world!');
    const [second] = await writeAll(root, other);
    expect(second!.path).toBe(first!.path);
    expect(readFileSync(second!.path, 'utf8')).toBe('world!');
  });

  it.each([
    ['scope', '..'],
    ['itemId', '.'],
    ['name', '../../escape.png'],
    ['name', 'a/b.png'],
    ['name', 'nul\u0000.png'],
    ['name', ''],
  ])('never leaves the root: %s %j is refused', async (field, value) => {
    const root = freshRoot();
    for (const run of [
      () => attachmentStat(ref(hello, { [field]: value }), root),
      () => attachmentWrite({ ...ref(hello, { [field]: value }), offset: 0, base64: hello.toString('base64') }, root),
    ]) {
      expect((await failure(run())).code).toBe('invalid_command');
    }
    expect(existsSync(join(base, 'escape.png'))).toBe(false);
  });
});
