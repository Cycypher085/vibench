// Cleans up after a run that could not clean up itself (the test process crashed, was killed, or
// the user pressed Ctrl-C). Started by the run as a detached process:
//
//   node guardian.ts <pid of the test process> <run directory> <log directory>
//
// Exits quietly once the run has removed its directory. When the test process is gone first, it
// kills every process the run started, keeps what a normal teardown keeps, and removes the run
// directory.
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { keepArtifacts } from './artifacts.ts';
import { isAlive, kill, processesUnder } from './processes.ts';

const CHECK_EVERY_MS = 1000;

const [watchedArg, root, logDir] = process.argv.slice(2);
const watched = Number(watchedArg);
if (!watched || !root || !logDir) throw new Error('usage: node guardian.ts <pid> <run directory> <log directory>');

setInterval(() => {
  if (!existsSync(root)) process.exit(0);
  if (isAlive(watched)) return;
  cleanUp(root, logDir);
  process.exit(0);
}, CHECK_EVERY_MS);

function cleanUp(runRoot: string, keepIn: string): void {
  for (const pid of trackedPids(runRoot)) kill(pid, 'SIGKILL');
  for (const leftover of processesUnder(runRoot)) kill(leftover.pid, 'SIGKILL');
  keepArtifacts(runRoot, keepIn);
  rmSync(runRoot, { recursive: true, force: true });
}

function trackedPids(runRoot: string): number[] {
  const file = join(runRoot, 'pids');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .map((line) => Number(line.split(' ')[0]))
    .filter((pid) => pid > 0);
}
