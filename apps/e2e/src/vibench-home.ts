// The Vibench home of a run (P1, plan D4): every Dispatcher of pnpm e2e and pnpm stack gets
// VIBENCH_HOME=<run>/vibench-home, and the command line is compiled into its bin/. Its attachments,
// worktrees, ssh directory and state live there too, and the session note and the Reporter point at this
// command line, because the Dispatcher reports this home. Nothing of a run is written to ~/.vibench.
import { isAbsolute, join, relative } from 'node:path';
import { assertHomeAllowed } from '@vibench/home';
import type { Run } from './run.ts';

export function runVibenchHome(run: Pick<Run, 'root'>): string {
  return join(run.root, 'vibench-home');
}

/**
 * Throws unless `home` is below the run directory and, followed through links, not the production
 * home. `production` is for tests and defaults to the real one.
 */
export function assertRunHome(run: Pick<Run, 'root'>, home: string, production?: string): void {
  const inside = relative(run.root, home);
  if (!isAbsolute(home) || inside === '..' || inside.startsWith('../') || isAbsolute(inside))
    throw new Error(`the Vibench home ${home} is outside the run directory ${run.root}`);
  assertHomeAllowed(home, false, production);
}
