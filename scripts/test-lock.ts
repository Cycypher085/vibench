import { spawn } from 'node:child_process';
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { loadavg } from 'node:os';
import { basename, join } from 'node:path';
import { once } from 'node:events';

export const LOCK_DIR = '/tmp/vibench-test-heavy.lock';
/** No command runs this long (the limits add up to 56 minutes in quiet mode), so an older lock is left over from a crash and a reused pid. */
const STALE_MS = 3 * 3600_000;

export type LockOwner = {
  pid: number;
  command: string;
  cwd: string;
  startedAt: string;
  group?: number;
  summary?: boolean;
};

export function needsLock(pkg: string, command: string, args: string[], env: NodeJS.ProcessEnv): boolean {
  if (command === 'typecheck') return false;
  if (env.VIBENCH_TEST_LOCKED === '1' || env.VIBENCH_TEST_UNLOCKED === '1') return false;
  if (
    command !== 'test' ||
    pkg === 'noise' ||
    env.VIBENCH_E2E === '1' ||
    env.VIBENCH_E2E_HOSTED === '1' ||
    args.some((arg) => /^--(browser|project)([.=]|$)/.test(arg))
  )
    return true;
  if (['home', 'http', 'prompts', 'protocol', 'connection', 'test-kit', 'work-report'].includes(pkg)) return false;
  // Unknown filters (a directory, substring or test name) can select the whole package.
  const files: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-t' || args[i] === '--testNamePattern') i++;
    else files.push(args[i]!);
  }
  return (
    !files.length ||
    files.length > 3 ||
    !files.every((file) => /\.test\.tsx?$/.test(file) && statSync(file, { throwIfNoEntry: false })?.isFile())
  );
}

export function trackGroup(dir: string, group: number) {
  const holder = readOwner(dir);
  if (holder?.pid !== process.pid) return;
  const pending = join(dir, 'owner.tmp');
  writeFileSync(pending, JSON.stringify({ ...holder, group }));
  renameSync(pending, join(dir, 'owner.json'));
}

export function testTiming(now = () => performance.now()) {
  let queued: number | undefined;
  let started: number | undefined;
  return {
    onQueue() {
      queued = now();
    },
    start() {
      started = now();
    },
    summary() {
      const end = now();
      const start = started ?? end;
      const seconds = (ms: number) => (ms / 1000).toFixed(3) + 's';
      return '排队 ' + seconds(start - (queued ?? start)) + '，运行 ' + seconds(end - start);
    },
  };
}

export function sampleLoad() {
  let peak = loadavg()[0]!;
  const sample = () => {
    peak = Math.max(peak, loadavg()[0]!);
  };
  const timer = setInterval(sample, 5000).unref();
  return () => {
    clearInterval(timer);
    sample();
    return '运行期间 1 分钟负载峰值 ' + peak.toFixed(1);
  };
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function readOwner(dir: string): LockOwner | null {
  try {
    return JSON.parse(readFileSync(join(dir, 'owner.json'), 'utf8'));
  } catch {
    return null;
  }
}

/** Old clients write plain tickets and can only claim the original directory.
 * The oldest new client may also use slot two, even behind an old waiter. */
function candidates(queue: string, ticket: string, dir: string): string[] {
  let first = true;
  for (const name of readdirSync(queue).sort()) {
    if (name === ticket) return first ? [dir, dir + '.2'] : [dir + '.2'];
    if (!/^\d+-\d+(?:-v2)?$/.test(name)) continue;
    if (!alive(Number(name.split('-')[1]))) {
      rmSync(join(queue, name), { force: true });
      continue;
    }
    if (name.endsWith('-v2')) return [];
    first = false;
  }
  return [];
}

function busy(holder: LockOwner, live: typeof alive): boolean {
  return (
    (live(holder.pid) && Date.now() - Date.parse(holder.startedAt) <= STALE_MS) ||
    Boolean(holder.group && live(-holder.group))
  );
}

function trySlot(dir: string, owner: LockOwner, live: typeof alive): boolean {
  const holder = readOwner(dir);
  if (holder && busy(holder, live)) return false;
  if (holder || lockAge(dir) > 10000) {
    if (readOwner(dir)?.pid !== holder?.pid) return false;
    rmSync(dir, { recursive: true, force: true });
  }
  try {
    mkdirSync(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw error;
  }
  owner.startedAt = new Date().toISOString();
  writeFileSync(join(dir, 'owner.json'), JSON.stringify(owner));
  return true;
}

/** Returns the acquired directory for group tracking and release, or false on cancellation. */
export async function acquireLock(
  dir: string,
  owner: LockOwner,
  opts: {
    pollMs?: number;
    onWait?: (holder: LockOwner) => void;
    onQueue?: () => void;
    signal?: AbortSignal;
    wait?: () => Promise<void>;
    alive?: typeof alive;
  } = {},
): Promise<string | false> {
  let announced = '';
  let hinted = false;
  // Monotonic across processes on this host. Old clients read the pid from the second field.
  const queue = dir + '.queue';
  mkdirSync(queue, { recursive: true });
  const ticket = String(process.hrtime.bigint()).padStart(24, '0') + '-' + process.pid + '-v2';
  const path = join(queue, ticket);
  writeFileSync(path, '');
  try {
    for (;;) {
      if (opts.signal?.aborted) return false;
      const live = opts.alive ?? alive;
      const slots = candidates(queue, ticket, dir);
      const primary = readOwner(dir);
      const secondary = readOwner(dir + '.2');
      // pnpm -r --report-summary always writes the same file in the workspace root.
      const conflict =
        owner.summary &&
        [primary, secondary].find(
          (other) =>
            other &&
            other.cwd === owner.cwd &&
            busy(other, live) &&
            (other.summary ?? /^pnpm test(?::all)?(?: |$)/.test(other.command)),
        );
      if (!conflict) {
        for (const slot of slots) {
          if (trySlot(slot, owner, live)) return slot;
        }
      }
      const holder = conflict || primary || secondary;
      if (!hinted) {
        opts.onQueue?.();
        console.error('正在排队。让命令在后台排着，先做别的事，不用等。');
        hinted = true;
      }
      if (holder) {
        const minute = `${holder.pid}:${Math.floor((Date.now() - Date.parse(holder.startedAt)) / 60_000)}`;
        if (minute !== announced) opts.onWait?.(holder);
        announced = minute;
      }
      await (opts.wait?.() ?? sleep(opts.pollMs ?? 1000, opts.signal));
    }
  } finally {
    rmSync(path, { force: true });
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}

function lockAge(dir: string): number {
  try {
    return Date.now() - statSync(dir).mtimeMs;
  } catch {
    return 0;
  }
}

export function releaseLock(dir: string, pid: number): void {
  if (readOwner(dir)?.pid === pid) rmSync(dir, { recursive: true, force: true });
}

// package.json supplies one or two commands before --. Forward pnpm's filters to each.
async function main(argv: string[]) {
  const split = argv.indexOf('--');
  const args = argv.slice(split + 1);
  const commands = argv.slice(0, split);
  const next = commands.indexOf(':::');
  const steps = next < 0 ? [commands] : [commands.slice(0, next), commands.slice(next + 1)];
  const command = process.env.npm_lifecycle_event ?? 'test';
  const heavy = needsLock(basename(process.cwd()), command, args, process.env);
  const controller = new AbortController();
  let slot: string | false = false;
  let group: number | undefined;
  const stop = (signal: NodeJS.Signals) => {
    controller.abort(signal);
    if (group) {
      try {
        process.kill(-group, signal);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
      }
    }
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  let finish: ReturnType<typeof sampleLoad> | undefined;
  const timing = testTiming();
  try {
    if (heavy) {
      const owner = { pid: process.pid, command: 'pnpm ' + command, cwd: process.cwd(), startedAt: '' };
      slot = await acquireLock(LOCK_DIR, owner, {
        onQueue: timing.onQueue,
        signal: controller.signal,
        onWait: (h) => console.error('等待 ' + h.command + '（' + h.cwd + '，pid ' + h.pid + '）结束'),
      });
      if (!slot) return 130;
      finish = sampleLoad();
    }
    timing.start();
    for (const step of steps) {
      if (controller.signal.aborted) return 130;
      const child = spawn(step[0]!, [...step.slice(1), ...args], {
        stdio: 'inherit',
        detached: heavy,
        env: { ...process.env, VIBENCH_TEST_WRAPPED: '1', ...(heavy ? { VIBENCH_TEST_LOCKED: '1' } : {}) },
      });
      if (slot && child.pid) {
        group = child.pid;
        trackGroup(slot, group);
      }
      const [code, signal] = await once(child, 'exit');
      group = undefined;
      if (code !== 0) return code ?? (signal === 'SIGTERM' ? 143 : 130);
    }
    return 0;
  } finally {
    if (finish && slot) {
      releaseLock(slot, process.pid);
      console.error(finish());
    }
    const parent = basename(join(process.cwd(), '..'));
    if ((parent === 'apps' || parent === 'packages') && process.env.VIBENCH_TEST_LOCKED !== '1') {
      const line = `${new Date().toISOString()} ${parent}/${basename(process.cwd())} pnpm ${command} ${timing.summary()}`;
      console.error(line);
      const dir = join(process.cwd(), '../../tmp/test-runs');
      try {
        mkdirSync(dir, { recursive: true });
        appendFileSync(join(dir, 'packages.log'), line + '\n');
      } catch (error) {
        console.error('无法写入包测试日志', error);
      }
    }
  }
}
if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
