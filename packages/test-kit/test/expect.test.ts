// Runs under Vitest (the reference) and under bun test (src/expect.ts): both must pass.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from '@vibench/test-kit';

const onBun = typeof Bun !== 'undefined';

afterEach(() => {
  vi.useRealTimers();
});

async function failure(run: () => Promise<unknown>): Promise<Error | undefined> {
  try {
    await run();
  } catch (error) {
    return error as Error;
  }
  return undefined;
}

describe('expect.poll', () => {
  it('reads again until the matcher passes', async () => {
    let reads = 0;
    await expect.poll(() => ++reads).toBe(3);
    expect(reads).toBe(3);
  });

  it('negates with not', async () => {
    let reads = 0;
    await expect.poll(() => ++reads).not.toBeLessThan(3);
    expect(reads).toBe(3);
  });

  it('fails once the timeout has passed', async () => {
    let reads = 0;
    const error = await failure(() => expect.poll(() => ++reads, { timeout: 50, interval: 5 }).toBe(0));
    expect(error).toBeInstanceOf(Error);
  });

  it('moves a fake clock by the interval before each retry', async () => {
    vi.useFakeTimers();
    const start = Date.now();
    let reads = 0;
    await expect.poll(() => ++reads, { interval: 5 }).toBe(3);
    expect(Date.now() - start).toBe(10);
  });
});

describe('rejects and resolves', () => {
  it('can be built before the promise settles and awaited after the clock moves (M10)', async () => {
    vi.useFakeTimers();
    const late = new Promise((_, reject) => setTimeout(() => reject(new Error('too late')), 100));
    const assertion = expect(late).rejects.toThrow('too late');
    await vi.advanceTimersByTimeAsync(100);
    await assertion;
  });

  it('checks the rejection reason with toThrow and toMatchObject', async () => {
    const reason = Object.assign(new Error('refused'), { code: 'nope' });
    await expect(Promise.reject(reason)).rejects.toThrow('refused');
    await expect(Promise.reject(reason)).rejects.toThrow(/fuse/);
    await expect(Promise.reject(reason)).rejects.toMatchObject({ code: 'nope' });
    await expect(Promise.reject(reason)).rejects.not.toThrow('accepted');
  });

  it('fails rejects on a promise that resolves, and resolves on one that rejects', async () => {
    expect(await failure(() => expect(Promise.resolve(1)).rejects.toThrow())).toBeInstanceOf(Error);
    expect(await failure(() => expect(Promise.reject(new Error('x'))).resolves.toBe(1))).toBeInstanceOf(Error);
    expect(await failure(() => expect(Promise.reject(new Error('real'))).rejects.toThrow('other'))).toBeInstanceOf(
      Error,
    );
  });

  it('matches the resolved value', async () => {
    await expect(Promise.resolve({ id: 'a', at: 1 })).resolves.toMatchObject({ id: 'a' });
    await expect(Promise.resolve(undefined)).resolves.toBeUndefined();
    await expect(Promise.resolve(2)).resolves.not.toBe(3);
  });

  it('calls a function for its promise', async () => {
    await expect(() => Promise.reject(new Error('from fn'))).rejects.toThrow('from fn');
  });

  it('refuses a value that is not a promise', () => {
    expect(() => expect(1).rejects).toThrow(TypeError);
  });
});

describe('toMatchObject', () => {
  it('leaves the received value as it was after a match with asymmetric matchers', () => {
    const received = { at: 5, nested: { id: 'x' }, items: [{ n: 1 }] };
    expect(received).toMatchObject({
      at: expect.any(Number),
      nested: { id: expect.any(String) },
      items: [{ n: expect.any(Number) }],
    });
    expect(received.at).toBe(5);
    expect(received.nested.id).toBe('x');
    expect(received.items[0]!.n).toBe(1);
  });

  it('still fails a mismatch', () => {
    expect(() => expect({ at: 5 }).toMatchObject({ at: expect.any(String) })).toThrow();
  });
});

describe('expect.soft', () => {
  it('passes a passing assertion and copies for toMatchObject', () => {
    const received = { at: 5 };
    expect.soft(received).toMatchObject({ at: expect.any(Number) });
    expect.soft(received.at).toBe(5);
  });
});

describe('toMatchFileSnapshot', () => {
  it('passes when the text equals the file next to the test', async () => {
    await expect('recorded text\n').toMatchFileSnapshot('./fixtures/snapshot.txt');
  });

  // Vitest records a mismatch as a failed snapshot of the run even when the error is caught; on Bun it is a plain
  // failed assertion.
  it.runIf(onBun)('fails when the text differs or the file is missing (Bun)', async () => {
    vi.stubEnv('VIBENCH_UPDATE_SNAPSHOTS', '');
    expect(
      await failure(async () => expect('other text\n').toMatchFileSnapshot('./fixtures/snapshot.txt')),
    ).toBeInstanceOf(Error);
    expect(await failure(async () => expect('x').toMatchFileSnapshot('./fixtures/missing.txt'))).toBeInstanceOf(Error);
  });

  // `bun test -u` never reaches the test process, so recording is asked for through the environment.
  it.runIf(onBun)('records the file when VIBENCH_UPDATE_SNAPSHOTS is 1 (Bun)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'test-kit-snapshot-'));
    const file = join(dir, 'new', 'snapshot.txt');
    try {
      vi.stubEnv('VIBENCH_UPDATE_SNAPSHOTS', '1');
      await expect('first\n').toMatchFileSnapshot(file);
      await expect('second\n').toMatchFileSnapshot(file);
      expect(readFileSync(file, 'utf8')).toBe('second\n');
      vi.stubEnv('VIBENCH_UPDATE_SNAPSHOTS', '');
      expect(await failure(async () => expect('third\n').toMatchFileSnapshot(file))).toBeInstanceOf(Error);
    } finally {
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('static members', () => {
  it('keeps the asymmetric matchers on expect', () => {
    expect({ text: 'hello world', list: [1, 2] }).toEqual({
      text: expect.not.stringContaining('bye'),
      list: expect.arrayContaining([2]),
    });
    expect({ a: 1 }).toEqual(expect.objectContaining({ a: expect.anything() }));
  });
});
