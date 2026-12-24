import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseStat, procReader, psReader, sameProcess, type ProcessInfo } from '../src/process-table.ts';
import sample from './fixtures/linux-proc.json';
import { fc } from './support/property.ts';

const dir = mkdtempSync(join(tmpdir(), 'vibench-proc-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

interface FakeProc {
  bootId?: string;
  uptime?: string;
  processes?: Record<string, { stat?: Uint8Array | string; cmdline?: Uint8Array | string }>;
}
let roots = 0;
/** A directory laid out like /proc. */
function proc({ bootId = sample.bootId, uptime = sample.uptime, processes = {} }: FakeProc = {}): string {
  const root = join(dir, String(++roots));
  mkdirSync(join(root, 'sys/kernel/random'), { recursive: true });
  writeFileSync(join(root, 'sys/kernel/random/boot_id'), bootId);
  writeFileSync(join(root, 'uptime'), uptime);
  writeFileSync(join(root, 'meminfo'), sample.meminfo);
  for (const [pid, files] of Object.entries(processes)) {
    mkdirSync(join(root, pid));
    if (files.stat !== undefined) writeFileSync(join(root, pid, 'stat'), files.stat);
    if (files.cmdline !== undefined) writeFileSync(join(root, pid, 'cmdline'), files.cmdline);
  }
  return root;
}
const bytes = (text: string) => Buffer.from(text, 'base64');
const recorded = Object.fromEntries(
  Object.entries(sample.processes).map(([pid, files]) => [
    pid,
    { stat: bytes(files.stat), cmdline: bytes(files.cmdline) },
  ]),
);

describe('the process table from /proc', () => {
  const reader = (root: string, now = Date.parse('2026-12-22T16:44:48.097Z')) =>
    procReader({ root, now: () => now, pageSize: 4096 });

  it('has the same columns as the one from ps, for what a real Linux machine had', () => {
    const table = reader(proc({ processes: recorded })).table();
    const brief = table.map(({ pid, ppid, pgid, command }) => ({ pid, ppid, pgid, command }));
    expect(brief).toEqual([
      { pid: 531796, ppid: 1, pgid: 531796, command: '/usr/lib/systemd/systemd --user' },
      {
        pid: 533710,
        ppid: 533709,
        pgid: 533710,
        command: '/bin/sh -c "/home/vibench-test/sample/odd ) (name" 300 & /usr/bin/sleep 301 & wait',
      },
      // A process that is gone but not waited for has no command line: its name, as ps shows it.
      { pid: 533711, ppid: 533709, pgid: 533708, command: '[true]' },
      { pid: 533712, ppid: 533710, pgid: 533710, command: '/home/vibench-test/sample/odd ) (name 300' },
      { pid: 533713, ppid: 533710, pgid: 533710, command: '/usr/bin/sleep 301' },
    ]);
    const systemd = table[0]!;
    // utime 12 + stime 8 ticks, 2880 pages, started 1487702529 ticks after a boot 14877502.23 s ago.
    expect(systemd.cpuSeconds).toBe(0.2);
    expect(systemd.rssBytes).toBe(2880 * 4096);
    expect(systemd.birth).toEqual({ boot: sample.bootId.trim(), ticks: 1487702529 });
    expect(systemd.startedAt).toBe('2026-12-22T16:36:51.157Z');
  });

  it('leaves out what is no process and what exits while it is read', () => {
    const root = proc({
      processes: {
        self: { stat: recorded['531796']!.stat, cmdline: 'x' },
        '12': {},
        '13': { stat: 'garbage', cmdline: '' },
        '531796': recorded['531796']!,
      },
    });
    expect(
      reader(root)
        .table()
        .map((info) => info.pid),
    ).toEqual([531796]);
    expect(reader(root).find(12)).toBeUndefined();
    expect(reader(root).find(99)).toBeUndefined();
    expect(reader(root).find(531796)?.ppid).toBe(1);
  });

  it('a clock that was set does not make a process another one; a restart does', () => {
    const before = reader(proc({ processes: recorded })).find(533713)!;
    // The same uptime, the wall clock a second on: ps would give another start time here.
    const after = reader(proc({ processes: recorded }), Date.parse('2026-12-22T16:44:49.097Z')).find(533713)!;
    expect(after.startedAt).not.toBe(before.startedAt);
    expect(sameProcess(before, after)).toBe(true);
    const restarted = reader(proc({ processes: recorded, bootId: '11111111-2222-4333-8444-555555555555\n' })).find(
      533713,
    )!;
    expect(sameProcess(before, restarted)).toBe(false);
  });

  it('tells a process by its boot and start tick whatever the clock says', () => {
    const tick = fc.integer({ min: 0, max: 2 ** 40 });
    const drift = fc.integer({ min: -86_400_000, max: 86_400_000 });
    fc.assert(
      fc.property(tick, tick, drift, fc.string(), (a, b, ms, name) => {
        const stat = (ticks: number) =>
          `7 (${name}) S 1 7 7 0 -1 0 0 0 0 0 5 6 0 0 20 0 1 0 ${ticks} 4096 3 184467 1 1 0`;
        const at = Date.parse('2026-12-22T00:00:00.000Z');
        const birth = (ticks: number, now: number) => {
          const info = parseStat(stat(ticks))!;
          return { startedAt: new Date(now - ticks * 10).toISOString(), birth: { boot: 'b', ticks: info.ticks } };
        };
        expect(sameProcess(birth(a, at), birth(a, at + ms))).toBe(true);
        expect(sameProcess(birth(a, at), birth(b, at))).toBe(a === b);
      }),
    );
  });

  it('takes the fields after the name, whatever is in the name', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), fc.nat(), fc.nat(), fc.nat(), (name, ppid, pgid, ticks) => {
        const line = `42 (${name}) R ${ppid} ${pgid} 1 0 -1 0 0 0 0 0 7 8 0 0 20 0 1 0 ${ticks} 4096 3 184467 1 1 0 0\n`;
        expect(parseStat(line)).toEqual({ name, ppid, pgid, ticks, cpuSeconds: 0.15, rssPages: 3 });
      }),
    );
  });

  it('the moment has the uptime in ticks, like the starts of the processes', () => {
    const at = Date.parse('2026-12-22T16:44:48.097Z');
    expect(reader(proc(), at).moment()).toEqual({ at, ticks: 1487750223 });
  });
});

describe('the process table from ps', () => {
  it('has no birth: its processes are told apart by their start time', () => {
    const self = psReader.find(process.pid)!;
    expect(self.birth).toBeUndefined();
    expect(psReader.table().find((info) => info.pid === process.pid)?.startedAt).toBe(self.startedAt);
    expect(psReader.moment().ticks).toBeUndefined();
    const other: ProcessInfo = { ...self, startedAt: '2026-01-01T00:00:00.000Z' };
    expect(sameProcess(self, { ...self })).toBe(true);
    expect(sameProcess(self, other)).toBe(false);
  });

  it('a start with a birth and one without are never the same process', () => {
    const startedAt = '2026-12-22T16:36:52.257Z';
    expect(sameProcess({ startedAt }, { startedAt, birth: { boot: 'b', ticks: 1 } })).toBe(false);
  });
});
