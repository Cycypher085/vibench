import { ATTACHMENT_CHUNK_MAX, FS_READ_BYTES_MAX, pathSegmentSchema } from '@vibench/protocol';
import fc from 'fast-check';
import { describe, expect, it, vi } from '@vibench/test-kit';
import { type DeliverFile, type FilesEnv, deliverFiles, isPathSegment, readFile, statFile } from '../src/files.ts';
import { DEFAULTS } from '../src/host.ts';
import { FakeRunner, fail, sha256Hex } from '../src/testing.ts';
import { rig } from './support/host.ts';

// The package puts files on a device and reads them from it (kb/plans/coordinator/coordinator-interactions.md
// 「会话包的 deliverFiles」, artifacts.md 「会话包：statFile、readFile」): on a fake runner and a fake clock, no
// server, no database. The result is always a value; what a caller does with a failure depends on `retryable`.

const DEVICE = 'mac';
const SCOPE = 'crd_1';
const MIB = 1024 * 1024;

interface Setup {
  runner: FakeRunner;
  env: FilesEnv;
  clock: { at: number };
  state: { closed: boolean };
}

function setup(): Setup {
  const runner = new FakeRunner();
  runner.device(DEVICE).connected = true;
  const clock = { at: Date.parse('2026-12-08T10:00:00.000Z') };
  const state = { closed: false };
  const env: FilesEnv = { runner, isClosed: () => state.closed, now: () => new Date(clock.at) };
  return { runner, env, clock, state };
}

/** A pattern that tells where each byte of a file came from. */
function bytesOf(size: number, seed = 1): Uint8Array {
  const bytes = new Uint8Array(size);
  for (let at = 0; at < size; at++) bytes[at] = (at * 31 + seed) & 0xff;
  return bytes;
}

async function fileOf(id: string, name: string, bytes: Uint8Array, mime = 'image/png') {
  const read = vi.fn(() => bytes);
  const file: DeliverFile = { id, name, mime, size: bytes.length, sha256: await sha256Hex(bytes), read };
  return { file, read };
}

const sent = (runner: FakeRunner, name: Parameters<FakeRunner['of']>[0]) => runner.of(name);
const writeOffsets = (runner: FakeRunner) =>
  sent(runner, 'writeAttachment').map((command) => {
    const chunk = command.payload as { offset: number; bytes: Uint8Array };
    return [chunk.offset, chunk.bytes.length];
  });
const value = <T>(result: { ok: boolean }): T => {
  if (!result.ok) throw new Error(`expected ok, got ${JSON.stringify(result)}`);
  return (result as unknown as { value: T }).value;
};
const errorOf = (result: { ok: boolean }) => {
  if (result.ok) throw new Error('expected an error');
  return (result as unknown as { error: { code: string; retryable: boolean; file?: string; detail?: string } }).error;
};

describe('deliverFiles', () => {
  it('writes a file of one chunk to <scope>/<id>/<name> and returns where it is', async () => {
    const { runner, env } = setup();
    const bytes = bytesOf(1000);
    const { file } = await fileOf('cfl_1', 'a.png', bytes);

    const result = await deliverFiles(env, DEVICE, SCOPE, [file]);

    expect(value(result)).toEqual([
      {
        itemId: 'cfl_1',
        name: 'a.png',
        mime: 'image/png',
        size: 1000,
        path: '/attachments/crd_1/cfl_1/a.png',
        native: false,
      },
    ]);
    expect(runner.of('statAttachment')).toHaveLength(1);
    expect(runner.of('statAttachment')[0]?.payload).toEqual({
      scope: SCOPE,
      itemId: 'cfl_1',
      name: 'a.png',
      sha256: file.sha256,
      size: 1000,
    });
    expect(writeOffsets(runner)).toEqual([[0, 1000]]);
    expect(runner.attachment(DEVICE, { scope: SCOPE, itemId: 'cfl_1', name: 'a.png' })?.bytes).toEqual(bytes);
  });

  it('writes a file bigger than a chunk in chunks of ATTACHMENT_CHUNK_MAX from offset 0', async () => {
    const { runner, env } = setup();
    const bytes = bytesOf(2 * ATTACHMENT_CHUNK_MAX + 5);
    const { file } = await fileOf('cfl_1', 'big.bin', bytes);

    const result = await deliverFiles(env, DEVICE, SCOPE, [file]);

    expect(value<unknown[]>(result)).toHaveLength(1);
    expect(writeOffsets(runner)).toEqual([
      [0, ATTACHMENT_CHUNK_MAX],
      [ATTACHMENT_CHUNK_MAX, ATTACHMENT_CHUNK_MAX],
      [2 * ATTACHMENT_CHUNK_MAX, 5],
    ]);
    expect(runner.attachment(DEVICE, { scope: SCOPE, itemId: 'cfl_1', name: 'big.bin' })?.bytes).toEqual(bytes);
  });

  it('does not send a file the device has already, and never calls its read', async () => {
    const { runner, env } = setup();
    const { file, read } = await fileOf('cfl_1', 'a.png', bytesOf(100));
    await deliverFiles(env, DEVICE, SCOPE, [file]);
    read.mockClear();
    const before = runner.commands.length;

    const again = await deliverFiles(env, DEVICE, SCOPE, [file]);

    expect(value<{ path: string }[]>(again)[0]?.path).toBe('/attachments/crd_1/cfl_1/a.png');
    expect(runner.commands.slice(before).map((command) => command.name)).toEqual(['statAttachment']);
    expect(read).not.toHaveBeenCalled();
  });

  it('writes again from offset 0 when the device has the name with other content', async () => {
    const { runner, env } = setup();
    const old = await fileOf('cfl_1', 'a.png', bytesOf(100, 1));
    await deliverFiles(env, DEVICE, SCOPE, [old.file]);
    const next = await fileOf('cfl_1', 'a.png', bytesOf(100, 2));
    runner.commands.length = 0;

    const result = await deliverFiles(env, DEVICE, SCOPE, [next.file]);

    expect(result.ok).toBe(true);
    expect(writeOffsets(runner)).toEqual([[0, 100]]);
    expect(next.read).toHaveBeenCalledTimes(1);
  });

  it('writes an empty file as one chunk of no bytes', async () => {
    const { runner, env } = setup();
    const { file } = await fileOf('cfl_1', 'empty.txt', new Uint8Array(0), 'text/plain');

    const result = await deliverFiles(env, DEVICE, SCOPE, [file]);

    expect(result.ok).toBe(true);
    expect(writeOffsets(runner)).toEqual([[0, 0]]);
    expect(runner.attachment(DEVICE, { scope: SCOPE, itemId: 'cfl_1', name: 'empty.txt' })?.size).toBe(0);
  });

  it('delivers the files of a group one after the other, in order', async () => {
    const { runner, env } = setup();
    const a = await fileOf('cfl_1', 'a.png', bytesOf(10));
    const b = await fileOf('cfl_2', 'b.png', bytesOf(20));

    const result = await deliverFiles(env, DEVICE, SCOPE, [a.file, b.file]);

    expect(value<{ itemId: string }[]>(result).map((delivered) => delivered.itemId)).toEqual(['cfl_1', 'cfl_2']);
    expect(runner.commands.map((command) => `${command.name}:${command.target}`)).toEqual([
      'statAttachment:crd_1/cfl_1/a.png',
      'writeAttachment:crd_1/cfl_1/a.png',
      'statAttachment:crd_1/cfl_2/b.png',
      'writeAttachment:crd_1/cfl_2/b.png',
    ]);
  });

  it('shares one delivery between concurrent calls for the same file id, with the same result', async () => {
    const { runner, env } = setup();
    const { file, read } = await fileOf('cfl_1', 'a.png', bytesOf(100));
    runner.hold('statAttachment');

    const first = deliverFiles(env, DEVICE, SCOPE, [file]);
    const second = deliverFiles(env, DEVICE, SCOPE, [{ ...file, mime: 'image/jpeg' }]);
    runner.release('statAttachment');
    const [one, two] = await Promise.all([first, second]);

    expect(runner.of('statAttachment')).toHaveLength(1);
    expect(runner.of('writeAttachment')).toHaveLength(1);
    expect(read).toHaveBeenCalledTimes(1);
    expect(value<{ path: string }[]>(one)[0]?.path).toBe(value<{ path: string }[]>(two)[0]?.path);
    // The path is the shared part; each caller's own words stay its own.
    expect(value<{ mime: string }[]>(two)[0]?.mime).toBe('image/jpeg');
  });

  it('does not share across devices or scopes', async () => {
    const { runner, env } = setup();
    runner.device('other').connected = true;
    const { file } = await fileOf('cfl_1', 'a.png', bytesOf(10));
    runner.hold('statAttachment');

    const calls = [
      deliverFiles(env, DEVICE, SCOPE, [file]),
      deliverFiles(env, 'other', SCOPE, [file]),
      deliverFiles(env, DEVICE, 'crd_2', [file]),
    ];
    runner.release('statAttachment');
    const results = await Promise.all(calls);

    expect(results.every((result) => result.ok)).toBe(true);
    expect(runner.of('writeAttachment')).toHaveLength(3);
  });

  it('refuses a concurrent call whose name, size or sha256 differ from the one running, and takes nothing of it', async () => {
    const { runner, env } = setup();
    const { file } = await fileOf('cfl_1', 'a.png', bytesOf(100));
    const other = await fileOf('cfl_1', 'a.png', bytesOf(100, 7));
    runner.hold('statAttachment');

    const first = deliverFiles(env, DEVICE, SCOPE, [file]);
    const renamed = await deliverFiles(env, DEVICE, SCOPE, [{ ...file, name: 'b.png' }]);
    const changed = await deliverFiles(env, DEVICE, SCOPE, [other.file]);
    const resized = await deliverFiles(env, DEVICE, SCOPE, [{ ...file, size: 101 }]);
    runner.release('statAttachment');
    const result = await first;

    for (const refused of [renamed, changed, resized]) {
      expect(errorOf(refused)).toMatchObject({ code: 'conflict', retryable: false, file: expect.any(String) });
    }
    expect(result.ok).toBe(true);
    expect(runner.of('statAttachment')).toHaveLength(1);
    expect(runner.attachment(DEVICE, { scope: SCOPE, itemId: 'cfl_1', name: 'a.png' })?.sha256).toBe(file.sha256);
  });

  it('forgets a finished delivery: the next call asks the device again', async () => {
    const { runner, env } = setup();
    const { file } = await fileOf('cfl_1', 'a.png', bytesOf(10));
    await deliverFiles(env, DEVICE, SCOPE, [file]);
    const changed = await fileOf('cfl_1', 'a.png', bytesOf(11));

    const result = await deliverFiles(env, DEVICE, SCOPE, [changed.file]);

    expect(result.ok).toBe(true);
    expect(runner.of('statAttachment')).toHaveLength(2);
  });

  it('fails the whole group when one file fails, naming the file and keeping the error code', async () => {
    const { runner, env } = setup();
    const a = await fileOf('cfl_1', 'a.png', bytesOf(10));
    const b = await fileOf('cfl_2', 'b.png', bytesOf(20));
    const c = await fileOf('cfl_3', 'c.png', bytesOf(30));
    // The second file's write: statAttachment 1, writeAttachment 0 is a.png, 1 is b.png.
    runner.failNth('writeAttachment', 1, fail('checksum_mismatch', 'wrong sha256'));

    const result = await deliverFiles(env, DEVICE, SCOPE, [a.file, b.file, c.file]);

    expect(errorOf(result)).toMatchObject({ code: 'checksum_mismatch', retryable: false, file: 'b.png' });
    expect(runner.attachment(DEVICE, { scope: SCOPE, itemId: 'cfl_1', name: 'a.png' })).toBeDefined();
    expect(c.read).not.toHaveBeenCalled();
    expect(runner.of('statAttachment')).toHaveLength(2);
    // What was delivered stays: the next try does not send a.png again.
    runner.commands.length = 0;
    await deliverFiles(env, DEVICE, SCOPE, [a.file]);
    expect(runner.of('writeAttachment')).toHaveLength(0);
  });

  it('fails a file at its kth chunk with the chunk written so far left on the device', async () => {
    const { runner, env } = setup();
    const { file } = await fileOf('cfl_1', 'big.bin', bytesOf(ATTACHMENT_CHUNK_MAX + 10));
    runner.failNth('writeAttachment', 1, fail('internal_error', 'disk full'));

    const result = await deliverFiles(env, DEVICE, SCOPE, [file]);

    expect(errorOf(result)).toMatchObject({ code: 'internal_error', retryable: false, file: 'big.bin' });
    expect(runner.of('writeAttachment')).toHaveLength(2);
  });

  describe('refuses a group before sending anything', () => {
    const cases: { name: string; make: (ok: DeliverFile) => { scope?: string; files: DeliverFile[] } }[] = [
      { name: 'two files with one name', make: (f) => ({ files: [f, { ...f, id: 'cfl_2' }] }) },
      { name: 'two files with one id', make: (f) => ({ files: [f, { ...f, name: 'b.png' }] }) },
      { name: 'an id of ..', make: (f) => ({ files: [{ ...f, id: '..' }] }) },
      { name: 'an id of .', make: (f) => ({ files: [{ ...f, id: '.' }] }) },
      { name: 'an empty id', make: (f) => ({ files: [{ ...f, id: '' }] }) },
      { name: 'an id with a slash', make: (f) => ({ files: [{ ...f, id: 'a/b' }] }) },
      { name: 'a name with a slash', make: (f) => ({ files: [{ ...f, name: 'a/b.png' }] }) },
      { name: 'a name with a NUL', make: (f) => ({ files: [{ ...f, name: 'a\u0000b.png' }] }) },
      { name: 'an empty name', make: (f) => ({ files: [{ ...f, name: '' }] }) },
      { name: 'a name of ..', make: (f) => ({ files: [{ ...f, name: '..' }] }) },
      {
        name: 'a name over 240 bytes of UTF-8 (121 characters of 2 bytes)',
        make: (f) => ({ files: [{ ...f, name: 'é'.repeat(121) }] }),
      },
      { name: 'a scope of ..', make: (f) => ({ scope: '..', files: [f] }) },
      { name: 'an empty scope', make: (f) => ({ scope: '', files: [f] }) },
      { name: 'a scope with a slash', make: (f) => ({ scope: 'a/b', files: [f] }) },
      { name: 'a file over the limit', make: (f) => ({ files: [{ ...f, size: DEFAULTS.fileMaxBytes + 1 }] }) },
      { name: 'a size that is not a whole number', make: (f) => ({ files: [{ ...f, size: 1.5 }] }) },
      { name: 'a sha256 that is not a sha256', make: (f) => ({ files: [{ ...f, sha256: 'xyz' }] }) },
    ];
    for (const { name, make } of cases) {
      it(name, async () => {
        const { runner, env } = setup();
        const good = await fileOf('cfl_1', 'a.png', bytesOf(10));
        const second = await fileOf('cfl_9', 'z.png', bytesOf(3));
        const { scope = SCOPE, files } = make(good.file);

        // A good file ahead of the bad one: nothing of the group goes out.
        const result = await deliverFiles(env, DEVICE, scope, [second.file, ...files]);

        expect(errorOf(result)).toMatchObject({ code: 'invalid_files', retryable: false });
        expect(runner.commands).toEqual([]);
        expect(second.read).not.toHaveBeenCalled();
      });
    }

    it('accepts a name of exactly 240 bytes and a file of exactly the limit', async () => {
      const { runner, env } = setup();
      const exact = '日'.repeat(80);
      expect(new TextEncoder().encode(exact).length).toBe(240);
      const { file } = await fileOf('cfl_1', exact, bytesOf(10));
      const big = { ...file, id: 'cfl_2', name: 'big.bin', size: DEFAULTS.fileMaxBytes, read: () => new Uint8Array(0) };

      expect((await deliverFiles(env, DEVICE, SCOPE, [file])).ok).toBe(true);
      // The limit itself passes validation (it fails later, on the bytes it does not have).
      const second = await deliverFiles(env, DEVICE, SCOPE, [big]);
      expect(errorOf(second).code).not.toBe('invalid_files');
    });

    it('the empty group is an empty result', async () => {
      const { runner, env } = setup();
      expect(value(await deliverFiles(env, DEVICE, SCOPE, []))).toEqual([]);
      expect(runner.commands).toEqual([]);
    });
  });

  it('sends no command when the device is offline, and says to try again', async () => {
    const { runner, env } = setup();
    runner.device(DEVICE).disconnect();
    const { file, read } = await fileOf('cfl_1', 'a.png', bytesOf(10));

    const result = await deliverFiles(env, DEVICE, SCOPE, [file]);

    expect(errorOf(result)).toMatchObject({ code: 'dispatcher_offline', retryable: true });
    expect(runner.commands).toEqual([]);
    expect(read).not.toHaveBeenCalled();
  });

  describe('tells a failure to wait out from a plain one by the error code', () => {
    const waits = ['dispatcher_offline', 'dispatcher_disconnected', 'command_timeout', 'shutting_down'];
    const plain = [
      'checksum_mismatch',
      'internal_error',
      'path_not_found',
      'invalid_command',
      'agent_protocol_error',
      'EACCES',
    ];
    for (const code of [...waits, ...plain]) {
      it(`${code}: ${waits.includes(code) ? 'retryable' : 'plain'}, from the check and from a write`, async () => {
        for (const command of ['statAttachment', 'writeAttachment'] as const) {
          const { runner, env } = setup();
          runner.failNth(command, 0, fail(code, `${code} on ${command}`));
          const { file } = await fileOf('cfl_1', 'a.png', bytesOf(10));

          const error = errorOf(await deliverFiles(env, DEVICE, SCOPE, [file]));

          expect(error).toMatchObject({ code, retryable: waits.includes(code), file: 'a.png' });
        }
      });
    }
  });

  it('is a plain error when read throws, with no write', async () => {
    const { runner, env } = setup();
    const { file } = await fileOf('cfl_1', 'a.png', bytesOf(10));
    const broken: DeliverFile = {
      ...file,
      read: async () => {
        throw new Error('the row is gone');
      },
    };

    const error = errorOf(await deliverFiles(env, DEVICE, SCOPE, [broken]));

    expect(error).toMatchObject({ code: 'read_failed', retryable: false, file: 'a.png' });
    expect(error.detail ?? '').toContain('the row is gone');
    expect(runner.of('writeAttachment')).toEqual([]);
  });

  it('is a plain error when read gives other than size bytes, with no write', async () => {
    const { runner, env } = setup();
    const { file } = await fileOf('cfl_1', 'a.png', bytesOf(10));

    for (const length of [9, 11, 0]) {
      const short: DeliverFile = { ...file, read: async () => new Uint8Array(length) };
      const error = errorOf(await deliverFiles(env, DEVICE, SCOPE, [short]));
      expect(error).toMatchObject({ code: 'size_mismatch', retryable: false, file: 'a.png' });
    }
    expect(runner.of('writeAttachment')).toEqual([]);
  });

  it('is a plain error when the last chunk is written but the device does not complete the file', async () => {
    const { runner, env } = setup();
    const { file } = await fileOf('cfl_1', 'a.png', bytesOf(10));
    runner.next('writeAttachment', { ok: true, value: { path: '/attachments/crd_1/cfl_1/a.png', complete: false } });

    const error = errorOf(await deliverFiles(env, DEVICE, SCOPE, [file]));

    expect(error).toMatchObject({ code: 'agent_protocol_error', retryable: false, file: 'a.png' });
  });

  it('stops at once when the sessions closed: no further command, a result that says to try again', async () => {
    const { runner, env, state } = setup();
    const { file } = await fileOf('cfl_1', 'big.bin', bytesOf(ATTACHMENT_CHUNK_MAX + 10));
    const second = await fileOf('cfl_2', 'b.png', bytesOf(10));
    runner.before = (command) => {
      if (command.name === 'writeAttachment') state.closed = true;
    };

    const result = await deliverFiles(env, DEVICE, SCOPE, [file, second.file]);

    expect(errorOf(result)).toMatchObject({ code: 'closed', retryable: true });
    expect(runner.of('writeAttachment')).toHaveLength(1);
    expect(second.read).not.toHaveBeenCalled();
  });

  it('does not hand a closed instance’s delivery to a new one on the same runner (S2)', async () => {
    const { runner, env, state } = setup();
    const fresh: FilesEnv = { ...env, isClosed: () => false };
    const { file } = await fileOf('cfl_1', 'a.png', bytesOf(10));
    runner.hold('writeAttachment');

    // The old call's delivery is registered as it is made; the new one comes once the old instance is closed.
    const old = deliverFiles(env, DEVICE, SCOPE, [file]);
    state.closed = true;
    const next = deliverFiles(fresh, DEVICE, SCOPE, [file]);
    runner.release('writeAttachment');

    expect(errorOf(await old)).toMatchObject({ code: 'closed' });
    expect((await next).ok).toBe(true);
  });

  it('answers closed to a call made after close, sending nothing', async () => {
    const { runner, env, state } = setup();
    const { file } = await fileOf('cfl_1', 'a.png', bytesOf(10));
    state.closed = true;

    expect(errorOf(await deliverFiles(env, DEVICE, SCOPE, [file]))).toMatchObject({ code: 'closed', retryable: true });
    expect(runner.commands).toEqual([]);
  });
});

describe('a path segment', () => {
  it('is what the protocol takes as one, with room for the .part the device writes next to it', () => {
    const segment = fc.oneof(
      fc.string({ unit: 'binary', maxLength: 300 }),
      fc.string({ unit: 'grapheme', maxLength: 300 }),
      fc.string({ unit: fc.constantFrom('é', '日', '😀', 'a', '.', '/', '\u0000', ' '), maxLength: 130 }),
      // Near the limit: 60 to 130 characters of one to four bytes.
      fc.array(fc.constantFrom('a', 'é', '日', '😀'), { minLength: 60, maxLength: 130 }).map((units) => units.join('')),
      fc.constantFrom('', '.', '..', 'a/b', 'a\u0000b', '...', '. '),
    );
    fc.assert(
      fc.property(segment, (value) => {
        if (!isPathSegment(value)) return true;
        const bytes = new TextEncoder().encode(value).length;
        return (
          value !== '' &&
          value !== '.' &&
          value !== '..' &&
          !value.includes('/') &&
          !value.includes('\u0000') &&
          bytes <= 240 &&
          new TextEncoder().encode(`${value}.part`).length <= 255 &&
          pathSegmentSchema.safeParse(value).success &&
          pathSegmentSchema.safeParse(`${value}.part`).success
        );
      }),
      { seed: 20261208, numRuns: 500 },
    );
  });

  it('accepts what is plainly a name, not only refuses', () => {
    fc.assert(
      fc.property(
        fc.string({ unit: fc.constantFrom('a', 'Z', '9', '-', '_', '.', 'é', '日'), minLength: 1, maxLength: 80 }),
        (value) => {
          // 80 characters of at most 3 bytes: 240 bytes.
          return value === '.' || value === '..' ? !isPathSegment(value) : isPathSegment(value);
        },
      ),
      { seed: 20261208, numRuns: 300 },
    );
  });

  it('refuses 241 bytes and accepts 240', () => {
    expect(isPathSegment('a'.repeat(240))).toBe(true);
    expect(isPathSegment('a'.repeat(241))).toBe(false);
    expect(isPathSegment('日'.repeat(80))).toBe(true);
    expect(isPathSegment(`${'日'.repeat(80)}a`)).toBe(false);
  });
});

describe('statFile', () => {
  it('asks for the size and the time, without a hash', async () => {
    const { runner, env } = setup();
    runner.putFile(DEVICE, '/work/a.txt', 'hello', '2026-12-08T09:00:00.000Z');

    const result = await statFile(env, DEVICE, '/work/a.txt');

    expect(value(result)).toEqual({ size: 5, modifiedAt: '2026-12-08T09:00:00.000Z' });
    expect(runner.of('statPath').map((command) => command.payload)).toEqual([{ path: '/work/a.txt' }]);
  });

  it('gives its timeout to the command', async () => {
    const { runner, env } = setup();
    runner.putFile(DEVICE, '/work/a.txt', 'hello');

    await statFile(env, DEVICE, '/work/a.txt', { timeoutMs: 1234 });

    expect(runner.of('statPath')[0]?.timeoutMs).toBe(1234);
  });

  it('says path_not_found and not_a_file as they are', async () => {
    const { runner, env } = setup();
    runner.putDirectory(DEVICE, '/work/dir');

    expect(errorOf(await statFile(env, DEVICE, '/work/none'))).toMatchObject({
      code: 'path_not_found',
      retryable: false,
    });
    expect(errorOf(await statFile(env, DEVICE, '/work/dir'))).toMatchObject({ code: 'not_a_file', retryable: false });
  });

  it('sorts the other codes into unreachable, timeout and unreadable', async () => {
    const table: [string, string, boolean][] = [
      ['dispatcher_offline', 'unreachable', true],
      ['dispatcher_disconnected', 'unreachable', true],
      ['shutting_down', 'unreachable', true],
      ['command_timeout', 'timeout', true],
      ['internal_error', 'unreadable', false],
      ['invalid_command', 'unreadable', false],
      ['EACCES', 'unreadable', false],
    ];
    for (const [from, code, retryable] of table) {
      const { runner, env } = setup();
      runner.putFile(DEVICE, '/work/a.txt', 'x');
      runner.failNth('statPath', 0, fail(from, `${from} happened`));

      const error = errorOf(await statFile(env, DEVICE, '/work/a.txt'));

      expect(error).toMatchObject({ code, retryable });
      if (code === 'unreadable') expect(error.detail).toContain(from);
    }
  });

  it('answers closed after close, sending nothing; and closed when it closes during the command (S2)', async () => {
    const { runner, env, state } = setup();
    runner.putFile(DEVICE, '/work/a.txt', 'hello');
    state.closed = true;
    expect(errorOf(await statFile(env, DEVICE, '/work/a.txt'))).toMatchObject({ code: 'closed', retryable: true });
    expect(runner.commands).toEqual([]);

    state.closed = false;
    runner.before = () => {
      state.closed = true;
    };
    expect(errorOf(await statFile(env, DEVICE, '/work/a.txt'))).toMatchObject({ code: 'closed', retryable: true });
  });

  it('sends nothing to a device that is offline', async () => {
    const { runner, env } = setup();
    runner.device(DEVICE).disconnect();

    expect(errorOf(await statFile(env, DEVICE, '/work/a.txt'))).toMatchObject({ code: 'unreachable', retryable: true });
    expect(runner.commands).toEqual([]);
  });
});

describe('readFile', () => {
  const OPTIONS = { maxBytes: 64 * MIB, deadlineMs: 60_000 };
  const names = (runner: FakeRunner) => runner.commands.map((command) => command.name);

  it('reads a file of one chunk: a stat, the bytes, a stat with the hash', async () => {
    const { runner, env } = setup();
    runner.putFile(DEVICE, '/work/a.txt', 'hello', '2026-12-08T09:00:00.000Z');

    const result = value<{ bytes: Uint8Array; size: number; sha256: string; modifiedAt: string }>(
      await readFile(env, DEVICE, '/work/a.txt', OPTIONS),
    );

    expect(new TextDecoder().decode(result.bytes)).toBe('hello');
    expect(result).toMatchObject({
      size: 5,
      modifiedAt: '2026-12-08T09:00:00.000Z',
      sha256: await sha256Hex(new TextEncoder().encode('hello')),
    });
    expect(names(runner)).toEqual(['statPath', 'readBytes', 'statPath']);
    expect(runner.of('statPath').map((command) => command.payload)).toEqual([
      { path: '/work/a.txt' },
      { path: '/work/a.txt', hash: true },
    ]);
    expect(runner.of('readBytes')[0]?.payload).toEqual({ path: '/work/a.txt', offset: 0, length: 5 });
  });

  it('reads a file of three chunks, 4 MiB at a time', async () => {
    const { runner, env } = setup();
    const bytes = bytesOf(2 * FS_READ_BYTES_MAX + 7);
    runner.putFile(DEVICE, '/work/big.bin', bytes);

    const result = value<{ bytes: Uint8Array; sha256: string }>(await readFile(env, DEVICE, '/work/big.bin', OPTIONS));

    expect(result.bytes).toEqual(bytes);
    expect(result.sha256).toBe(await sha256Hex(bytes));
    expect(runner.of('readBytes').map((command) => command.payload)).toEqual([
      { path: '/work/big.bin', offset: 0, length: FS_READ_BYTES_MAX },
      { path: '/work/big.bin', offset: FS_READ_BYTES_MAX, length: FS_READ_BYTES_MAX },
      { path: '/work/big.bin', offset: 2 * FS_READ_BYTES_MAX, length: 7 },
    ]);
  });

  it('asks for exactly as many chunks as there are when the size is a whole number of them', async () => {
    const { runner, env } = setup();
    runner.putFile(DEVICE, '/work/even.bin', bytesOf(2 * FS_READ_BYTES_MAX));

    const result = value<{ size: number }>(await readFile(env, DEVICE, '/work/even.bin', OPTIONS));

    expect(result.size).toBe(2 * FS_READ_BYTES_MAX);
    expect(runner.of('readBytes').map((command) => (command.payload as { length: number }).length)).toEqual([
      FS_READ_BYTES_MAX,
      FS_READ_BYTES_MAX,
    ]);
  });

  it('reads an empty file without asking for bytes', async () => {
    const { runner, env } = setup();
    runner.putFile(DEVICE, '/work/empty', new Uint8Array(0));

    const result = value<{ bytes: Uint8Array; size: number; sha256: string }>(
      await readFile(env, DEVICE, '/work/empty', OPTIONS),
    );

    expect(result.bytes.length).toBe(0);
    expect(result.sha256).toBe(await sha256Hex(new Uint8Array(0)));
    expect(names(runner)).toEqual(['statPath', 'statPath']);
  });

  it('is too_large over maxBytes, from a stat without a hash and with no bytes asked for', async () => {
    const { runner, env } = setup();
    runner.putFile(DEVICE, '/work/a.bin', bytesOf(101));

    const error = errorOf(await readFile(env, DEVICE, '/work/a.bin', { maxBytes: 100, deadlineMs: 1000 }));

    expect(error).toMatchObject({ code: 'too_large', retryable: false });
    expect(runner.commands.map((command) => [command.name, (command.payload as { hash?: boolean }).hash])).toEqual([
      ['statPath', undefined],
    ]);
  });

  it('reads a file of exactly maxBytes', async () => {
    const { runner, env } = setup();
    runner.putFile(DEVICE, '/work/a.bin', bytesOf(100));

    expect((await readFile(env, DEVICE, '/work/a.bin', { maxBytes: 100, deadlineMs: 1000 })).ok).toBe(true);
  });

  it('reads the file again, from the stat, when its time changed under the read, and gives the new content', async () => {
    const { runner, env } = setup();
    runner.putFile(DEVICE, '/work/a.txt', 'old');
    let changes = 0;
    runner.before = (command) => {
      if (command.name === 'readBytes' && changes++ === 0) runner.touchFile(DEVICE, '/work/a.txt');
    };

    const result = value<{ bytes: Uint8Array }>(await readFile(env, DEVICE, '/work/a.txt', OPTIONS));

    expect(new TextDecoder().decode(result.bytes)).toBe('old');
    expect(names(runner)).toEqual(['statPath', 'readBytes', 'statPath', 'readBytes', 'statPath']);
  });

  it('says changed when it changes again on the second read', async () => {
    const { runner, env } = setup();
    runner.putFile(DEVICE, '/work/a.txt', 'old');
    runner.before = (command) => {
      if (command.name === 'readBytes') runner.putFile(DEVICE, '/work/a.txt', 'new content');
    };

    const error = errorOf(await readFile(env, DEVICE, '/work/a.txt', OPTIONS));

    expect(error).toMatchObject({ code: 'changed', retryable: false });
    expect(runner.of('readBytes')).toHaveLength(2);
  });

  it('notices a size that changed between the stat and a chunk', async () => {
    const { runner, env } = setup();
    runner.putFile(DEVICE, '/work/a.bin', bytesOf(FS_READ_BYTES_MAX + 10));
    let first = true;
    runner.before = (command) => {
      if (command.name === 'readBytes' && first) {
        first = false;
        runner.putFile(DEVICE, '/work/a.bin', bytesOf(FS_READ_BYTES_MAX + 20), '2026-12-08T09:00:00.000Z');
      }
    };

    const result = value<{ size: number }>(await readFile(env, DEVICE, '/work/a.bin', OPTIONS));

    expect(result.size).toBe(FS_READ_BYTES_MAX + 20);
  });

  it('notices a content that changed after the read with the same size and time, by the final hash', async () => {
    const { runner, env } = setup();
    runner.putFile(DEVICE, '/work/a.txt', 'aaaa', '2026-12-08T09:00:00.000Z');
    let once = true;
    runner.before = (command) => {
      if (command.name === 'statPath' && (command.payload as { hash?: boolean }).hash && once) {
        once = false;
        runner.putFile(DEVICE, '/work/a.txt', 'bbbb', '2026-12-08T09:00:00.000Z');
      }
    };

    const result = value<{ bytes: Uint8Array }>(await readFile(env, DEVICE, '/work/a.txt', OPTIONS));

    expect(new TextDecoder().decode(result.bytes)).toBe('bbbb');
    expect(runner.of('readBytes')).toHaveLength(2);
  });

  it('says changed when the final hash is wrong twice', async () => {
    const { runner, env } = setup();
    runner.putFile(DEVICE, '/work/a.txt', 'aaaa', '2026-12-08T09:00:00.000Z');
    let flip = 0;
    runner.before = (command) => {
      if (command.name === 'statPath' && (command.payload as { hash?: boolean }).hash)
        runner.putFile(DEVICE, '/work/a.txt', `bbb${flip++}`, '2026-12-08T09:00:00.000Z');
    };

    expect(errorOf(await readFile(env, DEVICE, '/work/a.txt', OPTIONS))).toMatchObject({
      code: 'changed',
      retryable: false,
    });
  });

  it('sends nothing when the device is offline', async () => {
    const { runner, env } = setup();
    runner.device(DEVICE).disconnect();

    expect(errorOf(await readFile(env, DEVICE, '/work/a.txt', OPTIONS))).toMatchObject({
      code: 'unreachable',
      retryable: true,
    });
    expect(runner.commands).toEqual([]);
  });

  it('stops at once when the sessions closed: no further chunk, no final stat, closed (S2)', async () => {
    const { runner, env, state } = setup();
    runner.putFile(DEVICE, '/work/big.bin', bytesOf(3 * FS_READ_BYTES_MAX));
    runner.before = (command) => {
      if (command.name === 'readBytes') state.closed = true;
    };

    const error = errorOf(await readFile(env, DEVICE, '/work/big.bin', OPTIONS));

    expect(error).toMatchObject({ code: 'closed', retryable: true });
    expect(names(runner)).toEqual(['statPath', 'readBytes']);
  });

  it('answers closed to a call made after close, sending nothing (S2)', async () => {
    const { runner, env, state } = setup();
    runner.putFile(DEVICE, '/work/a.txt', 'hello');
    state.closed = true;
    expect(errorOf(await readFile(env, DEVICE, '/work/a.txt', OPTIONS))).toMatchObject({ code: 'closed' });
    expect(runner.commands).toEqual([]);
  });

  it('gives each command the time left of the deadline', async () => {
    const { runner, env, clock } = setup();
    runner.putFile(DEVICE, '/work/a.txt', 'hello');
    runner.before = () => {
      clock.at += 3000;
    };

    const result = await readFile(env, DEVICE, '/work/a.txt', { maxBytes: MIB, deadlineMs: 10_000 });

    expect(result.ok).toBe(true);
    expect(runner.commands.map((command) => command.timeoutMs)).toEqual([10_000, 7000, 4000]);
  });

  it('is a timeout, to try again, when the deadline is used up: no later command goes out', async () => {
    const { runner, env, clock } = setup();
    runner.putFile(DEVICE, '/work/a.txt', 'hello');
    runner.before = () => {
      clock.at += 1000;
    };

    const error = errorOf(await readFile(env, DEVICE, '/work/a.txt', { maxBytes: MIB, deadlineMs: 1000 }));

    expect(error).toMatchObject({ code: 'timeout', retryable: true });
    expect(runner.commands).toHaveLength(1);
  });

  it('is a timeout when a command times out', async () => {
    for (const at of [0, 1, 2]) {
      const { runner, env } = setup();
      runner.putFile(DEVICE, '/work/a.txt', 'hello');
      const name = (['statPath', 'readBytes', 'statPath'] as const)[at]!;
      runner.failNth(name, at === 2 ? 1 : 0, fail('command_timeout'));

      const error = errorOf(await readFile(env, DEVICE, '/work/a.txt', OPTIONS));

      expect(error).toMatchObject({ code: 'timeout', retryable: true });
    }
  });

  it('sorts the errors of the commands as statFile does', async () => {
    const { runner, env } = setup();
    runner.putDirectory(DEVICE, '/work/dir');
    expect(errorOf(await readFile(env, DEVICE, '/work/none', OPTIONS))).toMatchObject({
      code: 'path_not_found',
      retryable: false,
    });
    expect(errorOf(await readFile(env, DEVICE, '/work/dir', OPTIONS))).toMatchObject({
      code: 'not_a_file',
      retryable: false,
    });

    for (const [from, code, retryable] of [
      ['internal_error', 'unreadable', false],
      ['EACCES', 'unreadable', false],
      ['dispatcher_disconnected', 'unreachable', true],
      ['shutting_down', 'unreachable', true],
    ] as const) {
      for (const name of ['statPath', 'readBytes'] as const) {
        const one = setup();
        one.runner.putFile(DEVICE, '/work/a.txt', 'hello');
        one.runner.failNth(name, 0, fail(from, `${from} happened`));

        const error = errorOf(await readFile(one.env, DEVICE, '/work/a.txt', OPTIONS));

        expect(error).toMatchObject({ code, retryable });
        if (code === 'unreadable') expect(error.detail).toContain(from);
      }
    }
  });
});

describe('Sessions', () => {
  it('has the three functions on the runner of its host', async () => {
    const r = await rig();
    r.runner.putFile('mac', '/work/a.txt', 'hello');
    const { file } = await fileOf('cfl_1', 'a.png', bytesOf(10));

    expect((await r.sessions.deliverFiles('mac', SCOPE, [file])).ok).toBe(true);
    expect((await r.sessions.statFile('mac', '/work/a.txt')).ok).toBe(true);
    const read = await r.sessions.readFile('mac', '/work/a.txt', { maxBytes: MIB, deadlineMs: 1000 });
    expect(read.ok).toBe(true);
  });

  it('gives an in-flight delivery a closed result once the sessions are closed', async () => {
    const r = await rig();
    const { file } = await fileOf('cfl_1', 'big.bin', bytesOf(ATTACHMENT_CHUNK_MAX + 10));
    r.runner.hold('writeAttachment');

    const delivery = r.sessions.deliverFiles('mac', SCOPE, [file]);
    await r.settle();
    r.sessions.close();
    r.runner.release('writeAttachment');
    const result = await delivery;

    expect(errorOf(result)).toMatchObject({ code: 'closed', retryable: true });
    expect(r.runner.of('writeAttachment')).toHaveLength(1);
  });
});
