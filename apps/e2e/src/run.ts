// One run of the checks: a temporary directory that every started process works in, a log
// directory that survives the run, and the bookkeeping to stop everything at the end.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  createWriteStream,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type ProcessInfo, kill, processesUnder } from './processes.ts';

export const E2E_DIR = resolve(import.meta.dirname, '..');
const GUARDIAN = join(import.meta.dirname, 'guardian.ts');

/** How long a process gets to exit after SIGTERM before it is killed. */
const STOP_GRACE_MS = 20_000;

export interface Exit {
  code: number | null;
  signal: NodeJS.Signals | null;
}

/** A process started by the run. stdout and stderr go to one log file and are also kept in memory. */
export class Child {
  readonly name: string;
  readonly process: ChildProcess;
  readonly logPath: string;
  readonly exited: Promise<Exit>;
  private text = '';

  constructor(name: string, proc: ChildProcess, logPath: string) {
    this.name = name;
    this.process = proc;
    this.logPath = logPath;
    const log = createWriteStream(logPath);
    for (const stream of [proc.stdout, proc.stderr]) {
      stream?.setEncoding('utf8');
      stream?.on('data', (chunk: string) => {
        this.text += chunk;
        log.write(chunk);
      });
    }
    this.exited = new Promise((resolve) => proc.once('exit', (code, signal) => resolve({ code, signal })));
    void this.exited.then(() => log.end());
  }

  get pid(): number {
    return this.process.pid!;
  }

  get running(): boolean {
    return this.process.exitCode === null && this.process.signalCode === null;
  }

  output(): string {
    return this.text;
  }

  /** Sends the signal and waits; kills the process when it takes longer than graceMs. */
  async stop(signal: NodeJS.Signals = 'SIGTERM', graceMs = STOP_GRACE_MS): Promise<Exit> {
    if (!this.running) return this.exited;
    kill(this.pid, signal);
    const timer = setTimeout(() => kill(this.pid, 'SIGKILL'), graceMs);
    const exit = await this.exited;
    clearTimeout(timer);
    return exit;
  }
}

export interface Cleanup {
  /** Processes that were still there after every child had been stopped, and had to be killed. */
  killed: ProcessInfo[];
  /** Processes that could not be killed. Should always be empty. */
  remaining: ProcessInfo[];
}

export interface RunOptions {
  /** Where the directory of this run's logs is created. */
  logsIn?: string;
  /** The start of the run directory's name, which also names claude's project directories. */
  prefix?: string;
  /** The logs are in the run directory and go with it, also when the guardian cleans up: for runs on the user's data. */
  keepNothing?: boolean;
}

export class Run {
  readonly root: string;
  readonly logDir: string;
  private readonly children: Child[] = [];

  constructor({ logsIn = join(E2E_DIR, 'tmp'), prefix = 'vibench-e2e-', keepNothing = false }: RunOptions = {}) {
    this.root = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
    this.logDir = keepNothing
      ? join(this.root, 'logs')
      : join(logsIn, new Date().toISOString().replace(/[:.]/g, '-'));
    mkdirSync(this.logDir, { recursive: true });
    // Outside the run directory, so that it is never taken for a leftover itself.
    const guardian = spawn(process.execPath, [GUARDIAN, String(process.pid), this.root, this.logDir], {
      cwd: '/',
      detached: true,
      stdio: 'ignore',
    });
    guardian.unref();
  }

  /** Starts a process that works inside the run directory, or in `cwd`. Log names are made unique. */
  spawn(name: string, command: string, args: string[], env: Record<string, string>, cwd = this.root): Child {
    const logName = this.uniqueName(name);
    const proc = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const child = new Child(logName, proc, join(this.logDir, `${logName}.log`));
    this.children.push(child);
    appendFileSync(join(this.root, 'pids'), `${child.pid} ${logName}\n`);
    return child;
  }

  /** A fresh git repository with one commit, for claude to work in. */
  repo(name: string): string {
    const dir = join(this.root, 'repos', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'README.md'), `# ${name}\n\nA throwaway repository for the vibench end-to-end checks.\n`);
    const git = (...args: string[]) => {
      const result = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
      if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
    };
    git('init', '-q', '-b', 'main');
    git('add', '.');
    // The user's hooks and signing setup have no business here.
    git(
      '-c',
      'user.email=e2e@vibench.test',
      '-c',
      'user.name=e2e',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.hooksPath=/dev/null',
      'commit',
      '-q',
      '-m',
      'init',
    );
    return dir;
  }

  /**
   * Stops every child (SIGTERM, then SIGKILL after a grace period), then kills whatever is still
   * working inside the run directory. Safe to call more than once.
   */
  async stopAll(): Promise<Cleanup> {
    // Dispatchers first: they stop their claude sessions on SIGTERM. A server that was started
    // again is logged as server-2, server-3, ...
    const running = this.children.filter((child) => child.running);
    const isServer = (child: Child) => /^server(-\d+)?$/.test(child.name);
    await Promise.all(running.filter((child) => !isServer(child)).map((child) => child.stop()));
    await Promise.all(running.filter(isServer).map((child) => child.stop()));

    const killed = processesUnder(this.root);
    for (const leftover of killed) kill(leftover.pid, 'SIGKILL');
    if (killed.length > 0) await new Promise((resolve) => setTimeout(resolve, 1000));
    const remaining = processesUnder(this.root).concat(
      this.children.filter((child) => child.running).map((child) => ({ pid: child.pid, cwd: '', command: child.name })),
    );
    return { killed, remaining };
  }

  /** Removes the run directory. The guardian exits when it sees it gone. */
  remove(): void {
    rmSync(this.root, { recursive: true, force: true });
  }

  private uniqueName(name: string): string {
    const taken = (candidate: string) => this.children.some((child) => child.name === candidate);
    if (!taken(name)) return name;
    let n = 2;
    while (taken(`${name}-${n}`)) n += 1;
    return `${name}-${n}`;
  }
}

/**
 * The environment of a started process, as if it had been started from the user's shell:
 * none of the variables of the claude session or the test runner this may be running in,
 * and none of the user's own VIBENCH_ settings.
 */
export function childEnv(extra: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined || isForeign(key)) continue;
    env[key] = value;
  }
  return { ...env, ...extra };
}

function isForeign(key: string): boolean {
  return (
    key.startsWith('CLAUDE') ||
    key.startsWith('VIBENCH_') ||
    key.startsWith('VITEST') ||
    key === 'NODE_ENV' ||
    key === 'TEST'
  );
}
