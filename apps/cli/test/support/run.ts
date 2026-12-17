// Runs the command line as an agent would, in a process of its own: from source by default, or a
// compiled binary. Its environment is only what the test gives it, so variables of the session
// running the tests never leak in.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CREDENTIAL } from './fixtures.ts';

export const ENTRY = join(import.meta.dirname, '../../src/main.ts');

export interface Ran {
  code: number;
  stdout: string;
  stderr: string;
}

/** The three variables the server gives a session. */
export function sessionEnv(url: string): Record<string, string> {
  return { VIBENCH_URL: url, VIBENCH_SESSION: CREDENTIAL.session, VIBENCH_SESSION_AUTH: CREDENTIAL.auth };
}

export function tempDir(prefix: string): { path: string; remove(): void } {
  const path = mkdtempSync(join(tmpdir(), prefix));
  return { path, remove: () => rmSync(path, { recursive: true, force: true }) };
}

/** Runs in `cwd` when given, where relative paths in the arguments start from. */
export async function run(
  args: string[],
  env: Record<string, string | undefined>,
  binary?: string,
  cwd?: string,
): Promise<Ran> {
  const command = binary ? [binary, ...args] : [process.execPath, ENTRY, ...args];
  const temporary = env.HOME ? undefined : tempDir('vibench-cli-home-');
  const home = env.HOME ?? temporary!.path;
  try {
    const child = Bun.spawn(command, {
      cwd,
      env: { PATH: process.env.PATH, BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0', VIBENCH_SERVER: 'http://127.0.0.1:1', ...env, HOME: home, VIBENCH_CONFIG_DIR: env.VIBENCH_CONFIG_DIR ?? join(home, '.config/vibench') },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { code, stdout, stderr };
  } finally {
    temporary?.remove();
  }
}
