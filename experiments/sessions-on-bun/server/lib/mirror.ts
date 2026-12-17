// Q2, Q8: a copy of one package's test directory that can be changed without touching the repository.
// <dest> mirrors the repository: every top-level entry is a symlink to the real one, except along the path to
// the package, whose test/ is a real copy. Relative imports, fixtures and import.meta paths keep working; the
// package's src/ and node_modules are the real ones (Bun resolves symlinks to their real path).
// Optionally swaps `from 'vitest'` for a shim in the copied files and applies extra rewrites.
// Run: bun lib/mirror.ts <repo> <dest> <package path, e.g. apps/server> [--shim <abs path>]
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

export interface MirrorOptions {
  /** Replace `from 'vitest'` with this module in every copied .ts file. */
  shim?: string;
}

export function mirror(
  repo: string,
  dest: string,
  pkg: string,
  options: MirrorOptions = {},
): { root: string; changed: number } {
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  const segments = pkg.split('/');
  let from = repo;
  let to = dest;
  for (const [index, segment] of segments.entries()) {
    for (const entry of readdirSync(from)) {
      if (entry === segment || entry === '.git') continue;
      symlinkSync(join(from, entry), join(to, entry));
    }
    from = join(from, segment);
    to = join(to, segment);
    mkdirSync(to);
    if (index === segments.length - 1) {
      for (const entry of readdirSync(from)) {
        if (entry === 'test') continue;
        symlinkSync(join(from, entry), join(to, entry));
      }
    }
  }
  const test = join(to, 'test');
  cpSync(join(from, 'test'), test, { recursive: true });
  let changed = 0;
  if (options.shim) {
    for (const file of walk(test)) {
      if (!file.endsWith('.ts')) continue;
      const text = readFileSync(file, 'utf8');
      const next = text.replace(/from (['"])vitest\1/g, `from '${options.shim}'`);
      if (next !== text) {
        writeFileSync(file, next);
        changed++;
      }
    }
  }
  return { root: to, changed };
}

export function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}

if (import.meta.main) {
  const [repo, dest, pkg] = process.argv.slice(2);
  const shimAt = process.argv.indexOf('--shim');
  if (!repo || !dest || !pkg) throw new Error('usage: mirror.ts <repo> <dest> <package> [--shim <abs path>]');
  const result = mirror(repo, dest, pkg, { shim: shimAt > 0 ? process.argv[shimAt + 1] : undefined });
  console.log(
    JSON.stringify({ ...result, relative: relative(process.cwd(), result.root), exists: existsSync(result.root) }),
  );
}
