// Atomic installation for the development install-local command.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { assertHomeAllowed, vibenchPaths } from '../../../packages/home/src/index.ts';

/** A semantic version; the same pattern as src/version.ts. */
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/;

function versionOf(binary: string): string {
  const result = spawnSync(binary, ['--version'], { encoding: 'utf8', timeout: 10_000 });
  if (result.status !== 0) throw new Error(`${binary} --version failed`);
  const version = result.stdout.trim();
  if (!SEMVER.test(version)) throw new Error(`${binary} reported an invalid version`);
  return version;
}

export interface InstallOptions {
  /** The Vibench home to install into, as `<home>/bin/vibench`. */
  home: string;
  /** The production home to guard; tests pass a temporary one. Defaults to the real one. */
  production?: string;
}

/** `<binary>.version`: the version of a binary when there is one (src/version.ts). */
const sidecar = (binary: string) => `${binary}.version`;

/**
 * Atomically installs a verified executable as the command line of a Vibench home. Its version goes with it:
 * the source's `<source>.version` is copied next to it, and without one a version file left there by an
 * earlier upgrade is removed, so the installed binary says the version the source says.
 */
export function installLocal(source: string, { home, production }: InstallOptions): string {
  assertHomeAllowed(home, false, production);
  const target = vibenchPaths(home).cli;
  if (!existsSync(source)) throw new Error(`${source} does not exist; run pnpm build first`);
  const version = versionOf(source);
  const before = existsSync(target) ? versionOf(target) : null;

  mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
  const temporary = `${target}.install-${randomUUID()}`;
  const labelled = existsSync(sidecar(source));
  try {
    copyFileSync(source, temporary);
    chmodSync(temporary, 0o755);
    if (labelled) copyFileSync(sidecar(source), sidecar(temporary));
    if (versionOf(temporary) !== version) throw new Error('CLI changed while installing');
    // The binary first, its version second: a crash in between leaves an older version, never a newer one.
    renameSync(temporary, target);
    if (labelled) renameSync(sidecar(temporary), sidecar(target));
    else rmSync(sidecar(target), { force: true });
  } finally {
    rmSync(temporary, { force: true });
    rmSync(sidecar(temporary), { force: true });
  }
  return `installed ${target}: ${version}${before ? ` (was ${before})` : ''}`;
}
