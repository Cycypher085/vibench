import { describe, expect, it } from '@vibench/test-kit';
import { commandSchema, successResultSchema } from '../src/index.ts';

const path = '/tmp/evidence.bin';
const command = (name: string, payload: object) => ({ kind: 'command', id: 'cmd_fs', name, payload });

describe('file reads (v10)', () => {
  it.each([undefined, false, true])('accepts stat with hash %s', (hash) => {
    const message = command('fs.stat', { path, ...(hash === undefined ? {} : { hash }) });
    expect(commandSchema.parse(message)).toEqual(message);
  });

  it.each([1, 4194304])('accepts a byte read of %i bytes', (length) => {
    const message = command('fs.readBytes', { path, offset: 0, length });
    expect(commandSchema.parse(message)).toEqual(message);
  });

  it.each([
    { offset: -1, length: 1 },
    { offset: 0.5, length: 1 },
    { offset: 0, length: 0 },
    { offset: 0, length: -1 },
    { offset: 0, length: 1.5 },
    { offset: 0, length: 4194305 },
  ])('rejects invalid byte ranges %j', (range) => {
    expect(commandSchema.safeParse(command('fs.readBytes', { path, ...range })).success).toBe(false);
  });

  it('allows metadata without a hash and an empty EOF chunk', () => {
    const metadata = { path, size: 0, modifiedAt: '2026-10-27T00:00:00.000Z' };
    for (const [name, payload] of [
      ['fs.stat', metadata],
      ['fs.readBytes', { ...metadata, offset: 0, base64: '', eof: true }],
    ]) {
      const message = { kind: 'result', id: 'cmd_fs', name, ok: true, payload };
      expect(successResultSchema.parse(message)).toEqual(message);
    }
  });
});

describe('fs.create', () => {
  const create = (content: string) => commandSchema.safeParse(command('fs.create', { path, content })).success;

  it('counts the limit in UTF-8 bytes, not characters', () => {
    expect(create('a'.repeat(64 * 1024))).toBe(true);
    expect(create('a'.repeat(64 * 1024 + 1))).toBe(false);
    expect(create('说'.repeat(21_845))).toBe(true);
    expect(create('说'.repeat(21_846))).toBe(false);
  });
});
