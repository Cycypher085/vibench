// What gives way when the machine is busy (kb/plans/2026-12-22-process-priority.md). The dispatcher and claude run like
// any program of the user, so that a session answers while builds run. The builds, all that claude's Bash tool starts,
// run one step below, and so do codex and agy as a whole: they have no setting for the shell alone. All of it only in
// a dispatcher that is itself a step above (inFront).
import { ownProgram } from './own-program.ts';

/** Names claude's shell for the Bash tool. claude takes only a path with zsh or bash in it. */
export const SHELL_VARIABLE = 'CLAUDE_CODE_SHELL';

/**
 * `Interactive` in the environment of the launchd job that has that ProcessType: apps/cli src/admin/launchd.ts and
 * ../service.ts write both into the plist. A dispatcher started from a plist without them is background work itself.
 * Commands lowered next to it do not give way: the sessions waited longer than with none lowered. On macOS only:
 * no other system has launchd's process types or taskpolicy.
 */
export const PROCESS_TYPE_VARIABLE = 'VIBENCH_PROCESS_TYPE';

export const inFront = (platform: NodeJS.Platform = process.platform) =>
  platform === 'darwin' && process.env[PROCESS_TYPE_VARIABLE] === 'Interactive';

/** Lowers itself to the priority of background work, then becomes the program: the same pid, and children inherit it. */
const TASKPOLICY = ['/usr/sbin/taskpolicy', '-c', 'utility'] as const;

/**
 * What to spawn for `command` to give way. One that cannot be run stays as it is: taskpolicy would start and fail
 * later, and the caller tells a program that is not installed by the ENOENT of its own spawn.
 */
export function yielding(command: string, args: string[], path = process.env.PATH): [string, string[]] {
  const found = inFront() && Bun.which(command, { PATH: path ?? '' });
  const [taskpolicy, ...clamp] = TASKPOLICY;
  return found ? [taskpolicy, [...clamp, found, ...args]] : [command, args];
}

/** Where claude looks for a shell after the PATH, in this order. */
const SHELL_DIRS = ['/bin', '/usr/bin', '/usr/local/bin', '/opt/homebrew/bin'];

/**
 * The shell claude picks by itself: $SHELL when it is a zsh or a bash that is there, otherwise the first zsh, then
 * the first bash (the other way round for a $SHELL that names a bash). scripts/shell-probe.ts holds it against a real
 * claude, kb/docs/claude-code-behavior.md N19.
 */
export function claudeShell(env: Record<string, string | undefined>): string | undefined {
  const own = env.SHELL ?? '';
  const first = (name: string) => Bun.which(name, { PATH: [env.PATH ?? '', ...SHELL_DIRS].join(':') });
  if (/zsh|bash/.test(own) && own.startsWith('/') && Bun.which(own)) return own;
  const [preferred, other] = own.includes('bash') ? ['bash', 'zsh'] : ['zsh', 'bash'];
  return first(preferred!) ?? first(other!) ?? undefined;
}

/**
 * A shell file under `dir` that runs `shell`, with the same arguments, so that it gives way. At the path of the shell
 * itself, `<dir>/bin/zsh`: claude tells a zsh from a bash by the path, and two shells never share a file. Undefined when
 * that path is not really in `dir`: the shells of the user and of the system are elsewhere.
 */
export function yieldingShell(shell: string, dir: string): string | undefined {
  return ownProgram(dir, shell, `#!/bin/sh\nexec ${TASKPOLICY.join(' ')} '${shell.replaceAll("'", `'\\''`)}' "$@"\n`);
}
