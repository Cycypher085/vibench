// How package.json compiles bin/vibench (kb/plans/2026-12-07-runtime-layering/server-on-bun.md「升级的过渡」坏包):
// `build` for every package, `build:test-break` only for the package `pnpm release build --test-break server-start`
// makes, whose __server exits at once. The two differ only in the define, and the bundler leaves the broken start out
// of the real one. Neither loads a .env or bunfig.toml from where it runs (the Server runs in the Vibench home, an
// Agent's command in its project). Bundled, not compiled: the same bundler, without a 60 MB file per case.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const PACKAGE = join(import.meta.dirname, '..');
const scripts = (JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8')) as { scripts: Record<string, string> })
  .scripts;
const MARK = 'test-break server-start';

/** The value of `--define VIBENCH_TEST_BREAK=<value>` in a script, as the shell passes it. */
function defined(script: string): string {
  const match = /--define (?:'VIBENCH_TEST_BREAK=(.+?)'|VIBENCH_TEST_BREAK=(\S+))/.exec(script);
  if (!match) throw new Error(`no VIBENCH_TEST_BREAK define in: ${script}`);
  return match[1] ?? match[2]!;
}

async function bundle(define: string): Promise<string> {
  const result = await Bun.build({
    entrypoints: [join(PACKAGE, 'src/entries.ts')],
    target: 'bun',
    packages: 'external',
    define: { VIBENCH_TEST_BREAK: define },
  });
  if (!result.success) throw new Error(result.logs.join('\n'));
  return result.outputs[0]!.text();
}

describe('package.json builds', () => {
  test('build and build:test-break differ only in VIBENCH_TEST_BREAK; neither autoloads .env or bunfig.toml', () => {
    expect(defined(scripts.build!)).toBe('null');
    expect(defined(scripts['build:test-break']!)).toBe('"server-start"');
    const rest = (script: string) => script.replace(/--define (?:'VIBENCH_TEST_BREAK=.+?'|VIBENCH_TEST_BREAK=\S+)/, '');
    expect(rest(scripts['build:test-break']!)).toBe(rest(scripts.build!));
    // Bytecode: a read command starts in about 11 ms instead of about 45 (the Server in the binary is parsed at start).
    for (const flag of ['--compile', '--bytecode', '--format=esm', '--no-compile-autoload-dotenv', '--no-compile-autoload-bunfig'])
      expect(scripts.build!.split(' ')).toContain(flag);
  });

  test.each(['darwin-x64', 'linux-x64', 'linux-arm64'])('the build for %s differs from the host\'s in the target and the place only', (platform) => {
    const script = scripts[`build:${platform}`]!;
    expect(script).toContain(` --target=bun-${platform} `);
    expect(script.replace(`bun-${platform}`, 'bun-darwin-arm64').replace(`dist/${platform}/`, 'dist/')).toBe(scripts.build!);
  });

  test('the broken start is in the test-break build only', async () => {
    const real = await bundle(defined(scripts.build!));
    const broken = await bundle(defined(scripts['build:test-break']!));
    expect(broken).toContain(MARK);
    expect(real).not.toContain(MARK);
    expect(real).not.toContain('VIBENCH_TEST_BREAK');
    // Both still start the Server.
    for (const text of [real, broken]) expect(text).toContain('@vibench/server/src/main.ts');
  });
});
