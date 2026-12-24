// pkill and killall find processes by name, on the whole machine: a pattern that is too wide ends the sessions of other
// projects and the programs of the user (kb/plans/2026-12-23-process-kill-guard.md). In a session they are ours, first on
// the PATH, and go on to the system's only when all that would be signalled was started by the session.
import { join } from 'node:path';
import type { Logger } from '../log.ts';
import script from './kill-guard.sh' with { type: 'text' };
import { ownProgram } from './own-program.ts';

/** The pid of the dispatcher, for the script to find its agent: the process above it that this one started. */
export const AGENT_PARENT_VARIABLE = 'VIBENCH_AGENT_PARENT';

/** Where programs are when the environment does not say. */
const SYSTEM_PATH = '/usr/bin:/bin:/usr/sbin:/sbin';

/**
 * What to add to `env`, the environment of a session, for its pkill and killall to be ours. Only a default: a session
 * starts without them when they cannot be written.
 */
export function killGuard(
  env: Record<string, string | undefined>,
  log: Logger,
  stateDir: string | undefined,
): Record<string, string> {
  if (!stateDir) return {};
  const dir = join(stateDir, 'guards');
  try {
    // A colon ends a directory of the PATH.
    if (dir.includes(':') || !['bin/pkill', 'bin/killall'].every((path) => ownProgram(dir, path, script)))
      throw new Error('the directory cannot be used');
  } catch (error) {
    log.warn('pkill and killall of this session are not guarded', { dir, error: String(error) });
    return {};
  }
  return { PATH: `${join(dir, 'bin')}:${env.PATH || SYSTEM_PATH}`, [AGENT_PARENT_VARIABLE]: String(process.pid) };
}
