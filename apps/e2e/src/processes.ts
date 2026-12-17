// Finding and ending the processes a run started. Everything a run starts works inside the
// run's directory (servers, dispatchers, claude and whatever claude runs), so "inside the run's
// directory" is how leftovers are found, even those whose parent is already gone.
import { spawnSync } from 'node:child_process';

export interface ProcessInfo {
  pid: number;
  cwd: string;
  command: string;
}

/** Processes whose working directory is root or below it. */
export function processesUnder(root: string): ProcessInfo[] {
  // lsof exits with 1 when it could not read some processes; what it printed is still right.
  const listed = spawnSync('lsof', ['-n', '-P', '-d', 'cwd', '-F', 'pn'], { encoding: 'utf8' }).stdout ?? '';
  const found: Omit<ProcessInfo, 'command'>[] = [];
  let pid = 0;
  for (const line of listed.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    if (line.startsWith('n') && isInside(line.slice(1), root)) found.push({ pid, cwd: line.slice(1) });
  }
  const unique = found.filter((entry, index) => found.findIndex((other) => other.pid === entry.pid) === index);
  return unique
    .filter((entry) => entry.pid !== process.pid)
    .map((entry) => ({ ...entry, command: commandOf(entry.pid) }));
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it exists, it just is not ours.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export function kill(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(pid, signal);
  } catch {
    // already gone
  }
}

function isInside(path: string, root: string): boolean {
  return path === root || path.startsWith(`${root}/`);
}

function commandOf(pid: number): string {
  return spawnSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).stdout.trim();
}
