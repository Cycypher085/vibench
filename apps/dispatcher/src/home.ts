// The Vibench home of this Dispatcher (P1, plan D1/D4): VIBENCH_HOME, else ~/.vibench. The production home
// ~/.vibench is for installed services only; every other process that resolves to it is refused before it
// writes anything. Default deny: a dev or test process that forgets VIBENCH_HOME stops at once.
import { existsSync, realpathSync } from 'node:fs';
import { assertHomeAllowed, resolveVibenchHome, vibenchPaths } from '@vibench/home';

/**
 * Resolves the Vibench home and applies the guard; throws with an explanation when refused. `production`
 * is for tests and defaults to the real production home.
 */
export function runtimeHome(
  env: Readonly<Record<string, string | undefined>>,
  osHome: string,
  execPath: string,
  production?: string,
): string {
  const root = resolveVibenchHome(env, osHome);
  assertHomeAllowed(root, isInstalled(root, execPath), production);
  return root;
}

/** Only the executable installed at <root>/bin/vibench-dispatcher may use the production home.
 * Compare real paths so symlinks work; source, dist and copied binaries never qualify.
 */
function isInstalled(root: string, execPath: string): boolean {
  const installed = vibenchPaths(root).dispatcherBin;
  if (!existsSync(installed) || !existsSync(execPath)) return false;
  return realpathSync.native(execPath) === realpathSync.native(installed);
}
