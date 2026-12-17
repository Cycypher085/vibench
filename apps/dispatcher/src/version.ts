// The version of this Dispatcher (spec T3): what `<executable>.version` next to the binary says, else
// package.json's, compiled in. The same rule as the command line's (apps/cli/src/version.ts); two Bun apps,
// a few lines each, so not a shared package.
import { readFileSync, rmSync, statSync, renameSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import pkg from '../package.json' with { type: 'json' };

/** A semantic version (semver.org 2.0.0): 0.1.0, 0.16.0-local.202611131200, 1.0.0-nightly.20261201.2. */
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/;

function isVersion(text: string): boolean {
  return SEMVER.test(text);
}

/** `<executable>.version`: one line, the version of the binary next to it. */
export function sidecarPath(executable: string): string {
  return `${executable}.version`;
}

/** The version in `<executable>.version` when that file holds exactly one, otherwise `fallback`. */
export function resolveVersion(executable: string, fallback: string): string {
  const path = sidecarPath(executable);
  if (!statSync(path, { throwIfNoEntry: false })?.isFile()) return fallback;
  const line = readFileSync(path, 'utf8').trim();
  return isVersion(line) ? line : fallback;
}

/**
 * Labels the binary at `executable` with `version`, atomically; without one (a Server from before 0.16.0,
 * or a header that is not a version) removes the label, so the binary says the version compiled into it.
 * Called after the binary is in place: a crash in between leaves the old label, never a newer one.
 */
export function labelBinary(executable: string, version: string | null): void {
  const path = sidecarPath(executable);
  if (version === null || !isVersion(version)) return rmSync(path, { force: true });
  const temporary = `${path}.${randomUUID()}`;
  writeFileSync(temporary, `${version}\n`, { flag: 'wx' });
  renameSync(temporary, path);
}

/** The version of this Dispatcher: in hello, in the pairing request, for --version. */
export const VERSION: string = resolveVersion(process.execPath, pkg.version);
