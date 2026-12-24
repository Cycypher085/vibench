import { loadavg } from 'node:os';
import type { Logger } from './logger.ts';

// Everything the Server does runs on one thread, and SQLite reads are synchronous: while one thing runs, all others
// wait. A timer sees that it came late; what ran in between has said its name here, so the log line says who it was.
// How to read the line: kb/docs/server-cli.md「看 Server 的日志」.

const EVERY_MS = 100;
/** How late the timer has to come to be worth a line. */
const LATE_MS = 250;
const LISTED = 8;

/** Work that has begun. The name is asked for only when it is needed: it may be known only then. */
interface Work {
  name: string | (() => string);
  from: number;
}

export interface StallLine {
  /** How late the timer came. */
  ms: number;
  /** What the process computed meanwhile. Far less than ms: it waited for a core, the disk or memory, or the Mac slept. */
  cpuMs: number;
  /** Pages read back from the disk meanwhile, the swap file among it. */
  pageReads: number;
  /** The Mac's 1-minute load. */
  load: number;
  /** What finished meanwhile, the longest first, without the time of named work inside it. */
  work: { name: string; ms: number; count: number }[];
  /** Work nobody named, and up to 100 ms of idling before the stall. */
  unnamedMs: number;
  /** Begun and not finished: waiting for something, or cut in the middle. */
  open: string[];
}

export class StallWatch {
  private readonly logger: Logger;
  private readonly now: () => number;
  private readonly open = new Set<Work>();
  /** Since the last look: the time nobody has claimed yet, in order, and what each name has. */
  private unclaimed: { from: number; ms: number }[] = [];
  private claimed = new Map<string, { ms: number; count: number }>();
  /** The last moment anything here was heard of. */
  private mark: number;
  private checkedAt: number;
  private usage = usage();
  private timer?: ReturnType<typeof setInterval>;

  constructor(logger: Logger, now: () => number = () => performance.now()) {
    this.logger = logger;
    this.now = now;
    this.mark = this.checkedAt = now();
  }

  start(): void {
    this.reset(this.now());
    this.timer ??= setInterval(() => this.check(), EVERY_MS).unref();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /**
   * Names what runs until the returned function is called. It may wait in between: at its end it gets the time since
   * its beginning that nothing else has claimed, and none from before the timer last came on time.
   */
  begin(name: Work['name']): () => void {
    const work = { name, from: this.advance() };
    this.open.add(work);
    return () => this.end(work);
  }

  /** begin and end around a synchronous call. */
  run<T>(name: Work['name'], call: () => T): T {
    const end = this.begin(name);
    try {
      return call();
    } finally {
      end();
    }
  }

  /** The timer's. */
  check(): void {
    const now = this.advance();
    const ms = now - this.checkedAt - EVERY_MS;
    if (ms >= LATE_MS) this.logger.warn('main thread stalled', { ...this.line(ms) });
    this.reset(now);
  }

  private end(work: Work): void {
    if (!this.open.delete(work)) return;
    this.advance();
    let ms = 0;
    for (let last = this.unclaimed.at(-1); last && last.from >= work.from; last = this.unclaimed.at(-1)) {
      ms += last.ms;
      this.unclaimed.pop();
    }
    const name = nameOf(work);
    const total = this.claimed.get(name) ?? { ms: 0, count: 0 };
    this.claimed.set(name, { ms: total.ms + ms, count: total.count + 1 });
  }

  private advance(): number {
    const now = this.now();
    if (now > this.mark) this.unclaimed.push({ from: this.mark, ms: now - this.mark });
    return (this.mark = now);
  }

  private line(ms: number): StallLine {
    const { cpuMs, pageReads } = usage();
    return {
      ms: Math.round(ms),
      cpuMs: Math.round(cpuMs - this.usage.cpuMs),
      pageReads: pageReads - this.usage.pageReads,
      load: Math.round(loadavg()[0]! * 10) / 10,
      work: [...this.claimed]
        .map(([name, { ms, count }]) => ({ name, ms: Math.round(ms), count }))
        .filter(({ ms }) => ms > 0)
        .sort((a, b) => b.ms - a.ms)
        .slice(0, LISTED),
      unnamedMs: Math.round(this.unclaimed.reduce((sum, { ms }) => sum + ms, 0)),
      open: [...this.open].slice(0, LISTED).map(nameOf),
    };
  }

  private reset(now: number): void {
    this.mark = this.checkedAt = now;
    this.usage = usage();
    if (this.unclaimed.length) this.unclaimed = [];
    if (this.claimed.size) this.claimed = new Map();
  }
}

function nameOf(work: Work): string {
  return typeof work.name === 'string' ? work.name : work.name();
}

function usage(): { cpuMs: number; pageReads: number } {
  const { userCPUTime, systemCPUTime, majorPageFault } = process.resourceUsage();
  return { cpuMs: (userCPUTime + systemCPUTime) / 1000, pageReads: majorPageFault };
}
