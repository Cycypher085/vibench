// The hosted page's offline shell (kb/plans/2026-11-05-hosted-offline-shell.md): what the build hands
// the service worker, and what the worker and the page say to each other. No DOM: sw/ imports it too.

/** What the service worker keeps of its build: the cache it fills and every page file with its SHA-256 in hex. */
export interface ShellManifest {
  /** `vibench-shell-<build>-<digest>`; empty when there is no shell (the local page, development). */
  cache: string;
  files: Record<string, string>;
}

/** The local page's worker, and the hosted page's in development: nothing kept, nothing answered. */
export const NO_SHELL: ShellManifest = { cache: '', files: {} };

/** Every shell cache starts so; nothing else of the site's is in Cache Storage. */
export const SHELL_CACHE_PREFIX = 'vibench-shell-';

/**
 * Kept in a build's cache beside its files once its worker has taken over: the turn it took over in,
 * the later the higher. Never a file of the site.
 */
export const SHELL_TURN = '__vibench-shell/turn';

/** The bundled dependencies' licenses, beside the hosted page. */
export const LICENSES_FILE = 'third-party-licenses.md';

/**
 * The build's files the page never loads, so the shell neither keeps them nor answers for them: the
 * worker itself, the release's record (build.json), the licenses.
 */
export const NOT_IN_SHELL: readonly string[] = ['sw.js', 'build.json', 'release.json', 'install.sh', LICENSES_FILE];

/** The worker serves this build now, every file of it kept: posted on taking over and as the answer to SHELL_ASK. */
export const SHELL_READY = 'vibench:shell-ready';

/** The page asks the worker controlling it which build it serves. */
export const SHELL_ASK = 'vibench:shell-ask';

export interface ShellReady {
  type: typeof SHELL_READY;
  build: string;
}

export interface ShellAsk {
  type: typeof SHELL_ASK;
}

/** The build a worker's message says it serves, or undefined for any other message. */
export function readShellReady(data: unknown): string | undefined {
  if (typeof data !== 'object' || data === null) return undefined;
  const { type, build } = data as { type?: unknown; build?: unknown };
  return type === SHELL_READY && typeof build === 'string' && build !== '' ? build : undefined;
}

export function isShellAsk(data: unknown): boolean {
  return typeof data === 'object' && data !== null && (data as { type?: unknown }).type === SHELL_ASK;
}
