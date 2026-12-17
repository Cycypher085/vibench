// Q10, third pass: a mirror of apps/server at a given commit (src/ and test/ copied from git, not the working tree,
// so other agents' uncommitted edits stay out) with q10/shim.ts and the fixes whose effect the pass checks.
// None of this touches the repository. Each fix names the item of server-on-bun.md it stands in for.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { mirror, walk } from '../lib/mirror.ts';

const EXPERIMENT = resolve(import.meta.dirname, '..');
/** The npm ws loaded under another name, as apps/dispatcher does with `ws-unix`: Bun only swaps the bare `ws`. */
const REAL_WS = join(EXPERIMENT, 'node_modules/ws-real/wrapper.mjs');

export const FIXES = {
  /** M5, M6, M9 and the owner socket of the tests: every `from 'ws'` in src/ and test/ loads the npm package. */
  ws: (text: string) => text.replace(/from (['"])ws\1/g, `from '${REAL_WS}'`),
  /** M7: the protected device entry, recognised by `encrypted` instead of `instanceof TLSSocket`. */
  tls: (text: string, file: string) =>
    file.endsWith('src/runtime.ts')
      ? text.replace(
          'request.socket instanceof TLSSocket &&',
          '(request.socket as { encrypted?: boolean }).encrypted === true &&',
        )
      : text,
} as const;

export function prepareFixes(repo: string, dest: string, commit: string, fixes: (keyof typeof FIXES)[]): string {
  const shim = join(EXPERIMENT, 'q10/shim.ts');
  const { root } = mirror(repo, dest, 'apps/server');
  // Everything of the package is a real file except node_modules: a test that writes next to a path it derives from
  // import.meta (db-tools copies MIGRATIONS_DIR and adds migrations to the copy) must not reach the repository
  // through a symlink. A first version kept drizzle/ as a symlink and wrote two migrations into the repository.
  for (const entry of readdirSync(root)) if (entry !== 'node_modules') rmSync(join(root, entry), { recursive: true, force: true });
  const archive = execFileSync('git', ['-C', repo, 'archive', commit, 'apps/server'], { maxBuffer: 1 << 30 });
  execFileSync('tar', ['-x', '-C', dest], { input: archive });
  for (const dir of ['src', 'test']) {
    for (const file of walk(join(root, dir))) {
      if (!file.endsWith('.ts')) continue;
      let text = readFileSync(file, 'utf8');
      const before = text;
      if (dir === 'test') text = text.replace(/from (['"])vitest\1/g, `from '${shim}'`);
      for (const name of fixes) text = FIXES[name](text, file);
      if (text !== before) writeFileSync(file, text);
    }
  }
  return root;
}
