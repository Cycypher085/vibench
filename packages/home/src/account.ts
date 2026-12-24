// The home directory of the account this process runs as, from the user database: HOME is what the guard must not
// believe (index.ts, productionHome).
import { spawnSync } from 'node:child_process';
import { isAbsolute } from 'node:path';

interface Answer {
  status: number | null;
  stdout: string;
  stderr: string;
  error?: Error;
}
type Run = (program: string, args: string[]) => Answer;
const runProgram: Run = (program, args) => spawnSync(program, args, { encoding: 'utf8', timeout: 10_000 });

/** macOS prints a master.passwd line for the real user id, Linux has getent for the passwd one. */
export function accountHome(platform: NodeJS.Platform = process.platform, run: Run = runProgram): string {
  const [program, args, field] =
    platform === 'darwin'
      ? (['/usr/bin/id', ['-P'], 8] as const)
      : (['/usr/bin/getent', ['passwd', String(process.getuid!())], 5] as const);
  const result = run(program, [...args]);
  const home = result.status === 0 ? result.stdout.trim().split(':')[field] : undefined;
  if (!home || !isAbsolute(home))
    throw new Error(
      `cannot read this account's home directory with ${[program, ...args].join(' ')}: ${result.error?.message ?? (result.stderr.trim() || `exit ${result.status}`)}`,
    );
  return home;
}
