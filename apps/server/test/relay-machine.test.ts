import { afterEach, describe, expect, it, vi } from '@vibench/test-kit';
import { parseHardwareUuid, readHardwareUuid } from '../src/relay/machine.ts';
import { fc } from './support/property.ts';

const UUID = 'AAAAAAAA-1111-2222-3333-123456789ABC';
const line = (value: string) => `"IOPlatformUUID" = "${value}"`;

afterEach(() => {
  vi.useRealTimers();
});

describe('从 ioreg 的输出里取硬件标识', () => {
  it('取出 IOPlatformUUID，别的字段不算', () => {
    const output = [
      '+-o J516sAP  <class IOPlatformExpertDevice, id 0x100000224, registered, matched, active>',
      '    {',
      '      "IOPlatformSerialNumber" = "XXXXXXXXXX"',
      `      ${line(UUID)}`,
      '      "manufacturer" = <"Apple Inc.">',
      '    }',
    ].join('\n');
    expect(parseHardwareUuid(output)).toBe(UUID);
    expect(parseHardwareUuid(output.replace('IOPlatformUUID', 'OtherUUID'))).toBeUndefined();
    expect(parseHardwareUuid('')).toBeUndefined();
  });

  // The words around it never hold the key themselves, so the one put in is the only candidate.
  const words = fc.string({ unit: 'binary' }).filter((text) => !text.includes('IOPlatformUUID'));
  const uuids = fc.tuple(fc.uuid(), fc.boolean()).map(([id, upper]) => (upper ? id.toUpperCase() : id));

  it('合法的标识夹在任意文字里都原样取出，少一位或换成别的字符就取不出', () => {
    fc.assert(
      fc.property(
        words,
        uuids,
        words,
        fc.nat({ max: 35 }),
        fc.constantFrom('', 'g', '"', ' ', '\n'),
        (before, id, after, at, wrong) => {
          expect(parseHardwareUuid(before + line(id) + after)).toBe(id);
          const broken = id.slice(0, at) + wrong + id.slice(at + 1);
          expect(parseHardwareUuid(before + line(broken) + after)).toBeUndefined();
        },
      ),
    );
  });
});

describe('读硬件标识', () => {
  type Finish = (error: Error | null, stdout: string) => void;

  /** A child that ends only when the test says so. */
  function heldChild() {
    const child = { kill: vi.fn(() => true), unref: vi.fn() };
    let finish: Finish | undefined;
    const run = (_file: string, _args: readonly string[], _options: object, done: Finish) => {
      finish = done;
      return child;
    };
    return { child, run, finish: (...result: Parameters<Finish>) => finish!(...result) };
  }

  it.runIf(process.platform === 'darwin')('在 Mac 上真的读到一个 UUID', async () => {
    // Far over the product's limit: this checks the reading, a busy machine must not decide it.
    expect(await readHardwareUuid({ timeoutMs: 8000 })).toMatch(/^[A-F0-9]{8}(-[A-F0-9]{4}){3}-[A-F0-9]{12}$/i);
  });

  it.runIf(process.platform === 'darwin')('子进程一直不结束：500 毫秒到了就结束它，按读不到处理', async () => {
    vi.useFakeTimers();
    const { child, run, finish } = heldChild();
    const settled = vi.fn();
    const reading = readHardwareUuid({ run }).then(settled);
    await vi.advanceTimersByTimeAsync(499);
    expect(settled).not.toHaveBeenCalled();
    expect(child.kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await reading;
    expect(settled.mock.calls).toEqual([[undefined]]);
    expect(child.kill).toHaveBeenCalledTimes(1);
    // The end of the child arriving late changes nothing.
    finish(null, line(UUID));
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it.runIf(process.platform === 'darwin')('按时结束就用它的输出，出错按读不到处理，都不留定时器', async () => {
    vi.useFakeTimers();
    for (const [error, expected] of [
      [null, UUID],
      [Error('exit 1'), undefined],
    ] as const) {
      const { child, run, finish } = heldChild();
      const reading = readHardwareUuid({ run });
      finish(error, line(UUID));
      expect(await reading).toBe(expected);
      await vi.advanceTimersByTimeAsync(1000);
      expect(child.kill).not.toHaveBeenCalled();
    }
  });

  it.runIf(process.platform !== 'darwin')('不是 Mac 就不起进程', async () => {
    const run = vi.fn();
    expect(await readHardwareUuid({ run })).toBeUndefined();
    expect(run).not.toHaveBeenCalled();
  });
});
