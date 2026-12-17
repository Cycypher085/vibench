import { describe, expect, it } from '@vibench/test-kit';
import {
  ATTACHMENT_CHUNK_MAX,
  ATTACHMENT_IMAGE_MIMES,
  ERROR_CODES,
  FS_READ_BYTES_MAX,
  commandSchema,
  successResultSchema,
} from '../src/index.ts';

const sha256 = 'a'.repeat(64);
const ref = { scope: 'iss_1', itemId: 'ii_1', name: 'design-login.png', sha256, size: 5 };
const command = (name: string, payload: object) => ({ kind: 'command', id: 'cmd_att', name, payload });

describe('attachment.stat and attachment.write (v12)', () => {
  it('does not take issueId, the name of scope before v26', () => {
    const { scope, ...rest } = ref;
    expect(commandSchema.safeParse(command('attachment.stat', { ...rest, issueId: scope })).success).toBe(false);
  });

  it('asks whether the copy on the device is there, by the same sha256 and size', () => {
    const message = command('attachment.stat', ref);
    expect(commandSchema.parse(message)).toEqual(message);
  });

  it('writes in chunks of at most the byte-read limit, by offset', () => {
    expect(ATTACHMENT_CHUNK_MAX).toBe(FS_READ_BYTES_MAX);
    const full = Buffer.alloc(ATTACHMENT_CHUNK_MAX).toString('base64');
    const size = ATTACHMENT_CHUNK_MAX * 2;
    for (const offset of [0, ATTACHMENT_CHUNK_MAX]) {
      const message = command('attachment.write', { ...ref, size, offset, base64: full });
      expect(commandSchema.parse(message)).toEqual(message);
    }
  });

  it('writes an empty file in one empty chunk', () => {
    const message = command('attachment.write', { ...ref, size: 0, offset: 0, base64: '' });
    expect(commandSchema.parse(message)).toEqual(message);
  });

  it('rejects a chunk over the limit, or one that runs past the size', () => {
    const over = Buffer.alloc(ATTACHMENT_CHUNK_MAX + 1).toString('base64');
    expect(
      commandSchema.safeParse(
        command('attachment.write', { ...ref, size: ATTACHMENT_CHUNK_MAX + 1, offset: 0, base64: over }),
      ).success,
    ).toBe(false);
    expect(
      commandSchema.safeParse(command('attachment.write', { ...ref, size: 5, offset: 1, base64: 'aGVsbG8=' })).success,
    ).toBe(false);
    expect(
      commandSchema.safeParse(command('attachment.write', { ...ref, offset: -1, base64: 'aGVsbG8=' })).success,
    ).toBe(false);
  });

  it.each([
    ['scope', '..'],
    ['scope', 'a/b'],
    ['itemId', '.'],
    ['name', '../x.png'],
    ['name', 'a\u0000b'],
    ['name', ''],
    ['name', 'x'.repeat(256)],
  ])('keeps every path segment inside the root: %s %j is rejected', (field, value) => {
    for (const name of ['attachment.stat', 'attachment.write']) {
      const payload = { ...ref, base64: 'aGVsbG8=', offset: 0, [field]: value };
      expect(commandSchema.safeParse(command(name, payload)).success).toBe(false);
    }
  });

  it('rejects a sha256 that is not 64 lowercase hex digits', () => {
    expect(commandSchema.safeParse(command('attachment.stat', { ...ref, sha256: 'A'.repeat(64) })).success).toBe(false);
  });

  it('answers with the absolute path and whether the file is there, or complete after the last chunk', () => {
    const path = '/Users/me/.vibench/attachments/iss_1/ii_1/design-login.png';
    for (const [name, payload] of [
      ['attachment.stat', { path, present: true }],
      ['attachment.write', { path, complete: false }],
    ] as const) {
      const message = { kind: 'result', id: 'cmd_att', name, ok: true, payload };
      expect(successResultSchema.parse(message)).toEqual(message);
    }
    expect(
      successResultSchema.safeParse({
        kind: 'result',
        id: 'x',
        name: 'attachment.stat',
        ok: true,
        payload: { path: 'a.png', present: true },
      }).success,
    ).toBe(false);
  });

  it('has an error code for a file that does not match what it was sent with', () => {
    expect(ERROR_CODES).toContain('checksum_mismatch');
  });
});

describe('the images of a session (v12)', () => {
  it('takes the four image types Claude and Codex both accept', () => {
    expect([...ATTACHMENT_IMAGE_MIMES]).toEqual(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
  });
});
