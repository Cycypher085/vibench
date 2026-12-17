// A stand-in for the Server or the Dispatcher under service-run (launcher.test.ts). Modes:
//   env           print the environment as JSON and exit 0
//   exit <n>      write a line to each stream (the last one without a newline) and exit n
//   self-kill     kill itself with SIGKILL
//   chatty <n>    write n lines of 100 bytes to stdout, exit 0
//   trap <dir> [pause]   like a Dispatcher: start a process group of its own (as it does for claude) and
//                 one in its group, record their pids in <dir>/ready; on SIGTERM or SIGINT write
//                 <dir>/child-<signal> and exit 7 a little later, leaving the grandchildren to the test
//   grandchild <dir> <name>   wait; write <dir>/<name>-<signal> on SIGTERM or SIGINT, then exit
//   stubborn <dir> [pause]   write <dir>/ready, then ignore SIGTERM and SIGINT (writing <dir>/child-<signal>)
// [pause]: milliseconds to stay in the middle of writing <dir>/ready (see writeReady).
import { spawn } from 'node:child_process';
import { closeSync, openSync, renameSync, writeFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';

// option: the grandchild's <name>, or [pause] for trap and stubborn.
const [mode, arg, option] = process.argv.slice(2);
const forever = () => setInterval(() => {}, 1000);

/**
 * The test reads `ready` the moment it exists, so it has to appear complete: written beside and renamed.
 * `pauseMs` holds the file open and empty that long, which is what a busy machine does now and then.
 */
function writeReady(dir: string, pids: Record<string, number | undefined>, pauseMs: number): void {
  const temp = join(dir, 'ready.tmp');
  const fd = openSync(temp, 'w');
  if (pauseMs > 0) Bun.sleepSync(pauseMs);
  writeSync(fd, JSON.stringify(pids));
  closeSync(fd);
  renameSync(temp, join(dir, 'ready'));
}

if (mode === 'env') {
  console.log(JSON.stringify(process.env));
} else if (mode === 'exit') {
  process.stdout.write('out line\n');
  process.stderr.write('err line\nerr partial');
  process.exitCode = Number(arg);
} else if (mode === 'self-kill') {
  process.kill(process.pid, 'SIGKILL');
} else if (mode === 'chatty') {
  for (let i = 0; i < Number(arg); i++) process.stdout.write(`${String(i).padStart(4, '0')} ${'x'.repeat(94)}\n`);
} else if (mode === 'trap') {
  const dir = arg!;
  const start = (label: string, detached: boolean) =>
    spawn(process.execPath, [import.meta.filename, 'grandchild', dir, label], { detached, stdio: 'ignore' });
  const own = start('own-group', true);
  const same = start('same-group', false);
  own.unref();
  same.unref();
  for (const signal of ['SIGTERM', 'SIGINT'] as const)
    process.on(signal, () => {
      writeFileSync(join(dir, `child-${signal}`), '');
      setTimeout(() => process.exit(7), 100);
    });
  // Give the grandchildren a moment to install their handlers before the test signals anyone.
  setTimeout(() => writeReady(dir, { child: process.pid, own: own.pid, same: same.pid }, Number(option ?? 0)), 300);
  forever();
} else if (mode === 'stubborn') {
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => writeFileSync(join(arg!, `child-${signal}`), ''));
  writeReady(arg!, { child: process.pid }, Number(option ?? 0));
  forever();
} else if (mode === 'grandchild') {
  for (const signal of ['SIGTERM', 'SIGINT'] as const)
    process.on(signal, () => {
      writeFileSync(join(arg!, `${option}-${signal}`), '');
      process.exit(0);
    });
  forever();
} else {
  console.error(`unknown mode ${mode}`);
  process.exit(64);
}
