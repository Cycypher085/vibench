// The processes of this machine, read the way each system gives them: `ps` on macOS, /proc on Linux. Everything that
// looks at processes (orphans.ts, monitor.ts, commands/process.ts) goes through the reader of this system.
//
// What tells one process from a later one with the same pid differs too. macOS keeps the start as a time, and ps gives it
// to the second. Linux keeps the ticks since the boot; a time is worked out from the clock, and changes when the clock
// is set. So there a process has a birth, its boot and tick, and its startedAt is only for people and the protocol.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export interface ProcessInfo extends ProcessStart {
  pid: number;
  ppid: number;
  pgid: number;
  /** User and system CPU time so far. */
  cpuSeconds: number;
  rssBytes: number;
  command: string;
}

export interface ProcessStart {
  /** An ISO time. From ps to the second; on Linux worked out from the clock, so not the same at every look. */
  startedAt: string;
  /** Linux only. */
  birth?: Birth;
}

export interface Birth {
  /** The id the system gave this boot. */
  boot: string;
  /** Ticks from the boot to the start, never changed afterwards. */
  ticks: number;
}

/** A moment to compare the starts of processes with. */
export interface Moment {
  /** Wall clock, ms. */
  at: number;
  /** Linux only: ticks since the boot. */
  ticks?: number;
}

export interface ProcessReader {
  /** The whole process table, read synchronously: for startup and process.end. */
  table(): ProcessInfo[];
  /** The same without blocking on another program: ps takes about 100 ms with a thousand processes. */
  read(): Promise<ProcessInfo[]>;
  find(pid: number): ProcessInfo | undefined;
  moment(): Moment;
}

/** Whether two starts of the same pid are the same process. */
export function sameProcess(a: ProcessStart, b: ProcessStart): boolean {
  if (a.birth || b.birth) return a.birth?.boot === b.birth?.boot && a.birth?.ticks === b.birth?.ticks;
  return a.startedAt === b.startedAt;
}

const PS_COLUMNS = 'pid=,ppid=,pgid=,lstart=,time=,rss=,command=';
// lstart is five words in the C locale: `Sun Nov 15 13:21:15 2026`.
const PS_LINE =
  /^\s*(\d+)\s+(\d+)\s+(\d+)\s+\w{3}\s+(\w{3})\s+(\d{1,2})\s+(\d\d):(\d\d):(\d\d)\s+(\d{4})\s+(\S+)\s+(\d+)\s?(.*)$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// lstart in UTC, read as UTC: the runtime's own time zone may differ from the system's (bun test sets
// UTC for JavaScript only), and a local time is ambiguous around a DST change.
const PS_ENV = { ...process.env, LC_ALL: 'C', TZ: 'UTC' };

export const psReader: ProcessReader = {
  table: () => parsePs(Bun.spawnSync(['/bin/ps', '-axww', '-o', PS_COLUMNS], { env: PS_ENV }).stdout.toString()),
  async read() {
    const ps = Bun.spawn(['/bin/ps', '-axww', '-o', PS_COLUMNS], { env: PS_ENV, stdout: 'pipe', stderr: 'ignore' });
    const output = await new Response(ps.stdout).text();
    await ps.exited;
    return parsePs(output);
  },
  find(pid) {
    const args = ['/bin/ps', '-ww', '-o', PS_COLUMNS, '-p', String(pid)];
    return parsePs(Bun.spawnSync(args, { env: PS_ENV }).stdout.toString()).find((info) => info.pid === pid);
  },
  moment: () => ({ at: Date.now() }),
};

function parsePs(output: string): ProcessInfo[] {
  return output.split('\n').flatMap((line) => {
    const match = PS_LINE.exec(line);
    if (!match) return [];
    const [, pid, ppid, pgid, month, day, hours, minutes, seconds, year, time, rss, command] = match;
    const startedAt = utcTime(year!, month!, day!, hours!, minutes!, seconds!);
    if (!startedAt) return [];
    return [
      {
        pid: Number(pid),
        ppid: Number(ppid),
        pgid: Number(pgid),
        startedAt,
        cpuSeconds: cpuSeconds(time!),
        rssBytes: Number(rss) * 1024,
        command: command!,
      },
    ];
  });
}

function utcTime(
  year: string,
  month: string,
  day: string,
  hours: string,
  minutes: string,
  seconds: string,
): string | undefined {
  const index = MONTHS.indexOf(month);
  if (index < 0) return undefined;
  return new Date(
    Date.UTC(Number(year), index, Number(day), Number(hours), Number(minutes), Number(seconds)),
  ).toISOString();
}

/** `ps` time: `[[dd-]hh:]mm:ss.cc`, minutes may exceed 59 (`985:30.90`). */
function cpuSeconds(time: string): number {
  const [days, clock] = time.includes('-') ? time.split('-') : ['0', time];
  const parts = clock!.split(':').map(Number).reverse();
  const [secondsPart = 0, minutesPart = 0, hoursPart = 0] = parts;
  return Number(days) * 86400 + hoursPart * 3600 + minutesPart * 60 + secondsPart;
}

/** USER_HZ, what /proc counts in: 100 on x86_64 and arm64, whatever the kernel's own clock runs at. */
const TICKS_PER_SECOND = 100;

interface ProcOptions {
  /** Tests: a directory laid out like /proc. */
  root?: string;
  now?: () => number;
  pageSize?: number;
}

/** A process that exits while it is read is left out, like one that ps no longer sees. */
export function procReader({ root = '/proc', now = Date.now, pageSize }: ProcOptions = {}): ProcessReader {
  const bytesPerPage = pageSize ?? systemPageSize(root);
  const boot = readFileSync(join(root, 'sys/kernel/random/boot_id'), 'utf8').trim();
  const moment = () => {
    const uptime = Number(readFileSync(join(root, 'uptime'), 'utf8').split(' ')[0]);
    return { at: now(), ticks: Math.floor(uptime * TICKS_PER_SECOND) };
  };
  const look = (pid: number, { at, ticks }: Required<Moment>): ProcessInfo | undefined => {
    const text = readOrGone(join(root, String(pid), 'stat'));
    const stat = text === undefined ? undefined : parseStat(text);
    const cmdline = stat && readOrGone(join(root, String(pid), 'cmdline'));
    if (!stat || cmdline === undefined) return undefined;
    return {
      pid,
      ppid: stat.ppid,
      pgid: stat.pgid,
      startedAt: new Date(at - ((ticks - stat.ticks) * 1000) / TICKS_PER_SECOND).toISOString(),
      birth: { boot, ticks: stat.ticks },
      cpuSeconds: stat.cpuSeconds,
      rssBytes: stat.rssPages * bytesPerPage,
      command: cmdline.split('\0').join(' ').trimEnd() || `[${stat.name}]`,
    };
  };
  const table = () => {
    const seen = moment();
    const pids = readdirSync(root).filter((name) => /^\d+$/.test(name));
    return pids
      .map(Number)
      .sort((a, b) => a - b)
      .flatMap((pid) => look(pid, seen) ?? []);
  };
  return { table, read: async () => table(), find: (pid) => look(pid, moment()), moment };
}

/** undefined when the process has gone (no such file, or ESRCH while reading) or is hidden from this user (hidepid). */
function readOrGone(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (['ENOENT', 'ESRCH', 'EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) return undefined;
    throw error;
  }
}

/** /proc/<pid>/stat (proc(5)). The name is in parentheses and may have any character, so the fields start after the last one. */
export function parseStat(text: string) {
  const end = text.lastIndexOf(')');
  const [, ppid, pgid, ...rest] = text
    .slice(end + 2)
    .split(' ')
    .map(Number);
  // By their numbers in proc(5): 14 utime, 15 stime, 22 starttime, 24 rss; rest starts at 6.
  const [utime, stime, ticks, rssPages] = [rest[8], rest[9], rest[16], rest[18]];
  const numbers = [ppid, pgid, utime, stime, ticks, rssPages];
  if (end < 0 || !numbers.every((value) => Number.isSafeInteger(value))) return undefined;
  return {
    name: text.slice(text.indexOf('(') + 1, end),
    ppid: ppid!,
    pgid: pgid!,
    ticks: ticks!,
    cpuSeconds: (utime! + stime!) / TICKS_PER_SECOND,
    rssPages: rssPages!,
  };
}

/** AT_PAGESZ in the auxiliary vector of this process, pairs of 64-bit words: arm64 machines have 4, 16 or 64 KB pages. */
function systemPageSize(root: string): number {
  const vector = readFileSync(join(root, 'self/auxv'));
  for (let at = 0; at + 16 <= vector.length; at += 16)
    if (vector.readBigUInt64LE(at) === 6n) return Number(vector.readBigUInt64LE(at + 8));
  throw new Error('no page size in /proc/self/auxv');
}

/** The reader of this system. */
export const processes: ProcessReader = process.platform === 'linux' ? procReader() : psReader;

export const processTable = (): ProcessInfo[] => processes.table();
