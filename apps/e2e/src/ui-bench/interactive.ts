// Runs the bench as a launchd job of its own that is declared interactive. What an Agent runs in a Vibench session has
// a lower priority, at which macOS puts timers off: in a Chromium started there frames came 80 ms apart instead of 17
// and a 50 ms timer took 195 (2026-12-22), and `taskpolicy` did not lift that. The job's file is
// in a temporary directory, never in ~/Library/LaunchAgents, and the job is taken out at the end.
import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sleep } from '../wait.ts';

/** In the job's environment: who started it, and its own directory and name. */
const FRONT = 'UI_BENCH_FRONT';
const DIRECTORY = 'UI_BENCH_JOB_DIRECTORY';
const TARGET = 'UI_BENCH_JOB';

const launchctl = (...args: string[]) => spawnSync('/bin/launchctl', args, { encoding: 'utf8' });

export const isTheJob = () => process.env[TARGET] !== undefined;

/** Runs `script` in the job and passes on what it prints and the signals this process gets. Resolves to its exit code. */
export async function runAsJob(script: string, args: string[]): Promise<number> {
  const directory = mkdtempSync(join(tmpdir(), 'vibench-ui-bench-job-'));
  const domain = `gui/${process.getuid!()}`;
  const label = `dev.vibench.ui-bench.${process.pid}`;
  const target = `${domain}/${label}`;
  const [out, err, exit] = ['out', 'err', 'exit'].map((name) => join(directory, name)) as [string, string, string];
  writeFileSync(out, '');
  writeFileSync(err, '');
  // Only what programs need to run: the rest of a shell's environment may hold secrets, and this is a file.
  const { PATH = '', HOME = '', USER = '', TMPDIR = tmpdir(), LANG = 'en_US.UTF-8' } = process.env;
  const job = {
    Label: label,
    ProcessType: 'Interactive',
    ProgramArguments: [process.execPath, ...process.execArgv, script, ...args],
    WorkingDirectory: process.cwd(),
    EnvironmentVariables: {
      ...{ PATH, HOME, USER, TMPDIR, LANG },
      [FRONT]: String(process.pid),
      [DIRECTORY]: directory,
      [TARGET]: target,
    },
    StandardOutPath: out,
    StandardErrorPath: err,
    RunAtLoad: true,
  };
  const plist = join(directory, 'job.plist');
  writeFileSync(plist, JSON.stringify(job));
  spawnSync('/usr/bin/plutil', ['-convert', 'xml1', plist]);

  const passed = [passOn(out, process.stdout), passOn(err, process.stderr)];
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
    process.on(signal, () => launchctl('kill', signal, target));
  try {
    const started = launchctl('bootstrap', domain, plist);
    if (started.status !== 0) throw new Error(`launchd 不接受这个测量任务：${started.stderr.trim()}`);
    for (let turn = 1; !existsSync(exit); turn++) {
      await sleep(200);
      for (const pass of passed) pass();
      // Killed, it leaves no exit code.
      if (turn % 10 === 0 && !launchctl('print', target).stdout.includes('state = running') && !existsSync(exit))
        throw new Error('测量任务被强行结束了');
    }
    return Number(readFileSync(exit, 'utf8'));
  } finally {
    for (const pass of passed) pass();
    launchctl('bootout', target);
    rmSync(directory, { recursive: true, force: true });
  }
}

/** Each call writes what was added to the file since the last one. */
function passOn(path: string, to: NodeJS.WriteStream): () => void {
  const buffer = Buffer.alloc(1 << 16);
  let at = 0;
  return () => {
    const file = openSync(path, 'r');
    for (let read = 1; read > 0; at += read) {
      read = readSync(file, buffer, 0, buffer.length, at);
      if (read) to.write(Buffer.from(buffer.subarray(0, read)));
    }
    closeSync(file);
  };
}

/** In the job: `end` is called once whoever started it is gone, and the exit code is left for them. */
export function answerToFront(end: () => Promise<void>): void {
  const { [FRONT]: front, [DIRECTORY]: directory, [TARGET]: target } = process.env;
  let alone = false;
  const watch = setInterval(() => {
    if (isRunning(Number(front))) return;
    clearInterval(watch);
    alone = true;
    void end().finally(() => process.exit(130));
  }, 1000);
  watch.unref();
  process.on('exit', (code) => {
    if (!alone) return writeFileSync(join(directory!, 'exit'), String(code));
    // Nobody is left to do it. Taking the job out ends this process too, so it is the last thing.
    rmSync(directory!, { recursive: true, force: true });
    launchctl('bootout', target!);
  });
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
