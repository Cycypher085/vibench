// A repository of a few files and build steps that only write small files, so that deploy/release/build.ts
// can be tested without pnpm, Vite or Bun (spec「测试与验证」, deploy/test/release.test.ts). The package they make
// is a real one in layout (kb/plans/2026-12-07-runtime-layering/server-on-bun.md B6 C): bin/* are shell scripts that
// answer --version from their .version file, and bin/vibench answers its hidden entries (apps/cli/src/entries.ts)
// like the real one where the build, verify and install.sh read the answer.
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { BuildSteps } from '../release/build.ts';
import { smokePackage } from '../release/verify.ts';

/** deploy/test/fake-codesign: one committed script, so that macOS scans only one new executable for the tests. */
export const FAKE_CODESIGN = join(import.meta.dirname, 'fake-codesign');
export const TEST_IDENTITY = 'Developer ID Application: Test Person (TEAM123456)';

export function scratch(t: { after(fn: () => void): void }, prefix = 'vibench release test '): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export function write(root: string, path: string, content: string, mode?: number): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
  if (mode !== undefined) chmodSync(join(root, path), mode);
}

/** apps/cli/package.json of a fixture commit: its version is the base of a local build's default version. */
export const cliPackage = (version: string) => JSON.stringify({ name: '@vibench/cli', version }, null, 2) + '\n';

/**
 * A git repository with what the build reads from a commit: the interface versions, migrations, a page and the
 * command line's version (0.21.0, so that a default version that does not come from here shows).
 */
export function fixtureRepo(t: { after(fn: () => void): void }) {
  const repo = join(scratch(t), 'repo');
  mkdirSync(repo);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'master');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'Test');
  write(
    repo,
    'packages/connection/src/version.ts',
    'export const API_VERSION = 44;\nexport const TUNNEL_VERSION = 1;\n',
  );
  write(repo, 'packages/protocol/src/common.ts', 'export const PROTOCOL_VERSION = 17;\n');
  write(repo, 'apps/server/drizzle/20260101000000_init/migration.sql', 'CREATE TABLE a (id text);\n');
  write(repo, 'apps/web/index.html', '<!doctype html><title>Vibench</title>\n');
  write(repo, 'apps/cli/package.json', cliPackage('0.21.0'));
  write(repo, 'LICENSE', 'fixture license');
  write(repo, 'mise.toml', 'bun = "1.4.2"');
  write(repo, 'apps/dispatcher/THIRD_PARTY_NOTICES.md', 'ws');
  for (const app of ['cli', 'dispatcher']) write(repo, 'apps/' + app + '/src/licenses.ts', '');
  write(repo, 'deploy/release/app/main.c', '// fixture');
  const commit = (message = 'change') => {
    git('add', '-A');
    git('commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  };
  const sha = commit('initial');
  return { repo, sha, git, commit, write: (path: string, content: string) => write(repo, path, content) };
}

const version = (fallback: string) =>
  `if [ "$1" = --version ]; then if [ -f "$0.version" ]; then cat "$0.version"; else echo ${fallback}; fi; exit 0; fi\n`;

/**
 * bin/vibench: the command line with the Server in it. `__server` starts and exits 0, or with the test-break exits 1
 * at once; `__server-cli smoke <root> --version <v>` answers like apps/server/src/cli/smoke.ts; `__db-tools
 * migrations <db>` reads the fake database, a file that holds the number of migrations it has had.
 */
const vibench = (testBreak: string | undefined) =>
  [
    '#!/bin/sh',
    version('0.16.0').trimEnd(),
    'case $1 in',
    testBreak
      ? `  __server) echo 'vibench test-break ${testBreak}: this package was built not to start (build.json testOnly)' >&2; exit 1 ;;`
      : '  __server) echo server; exit 0 ;;',
    `  __server-cli) [ "$2" = smoke ] && [ "$4" = --version ] || exit 2; printf '{"ok":true,"version":"%s","migrations":1,"checks":["fake"]}\\n' "$5"; exit 0 ;;`,
    `  __db-tools) [ "$2" = migrations ] || exit 2; printf '{"migrations":%s}\\n' "$(cat "$3")"; exit 0 ;;`,
    'esac',
    'exit 2',
  ].join('\n') + '\n';

/**
 * Steps that stand in for pnpm install, the Web and the Bun builds. `calls` lists them in order, `testBreaks` what
 * each binaries step was asked to break. smoke runs the real one (deploy/release/verify.ts) only with `smoke: true`:
 * each run costs about half a second of fresh executables, and verifyRelease runs it anyway.
 */
export function fakeSteps(options: { smoke?: boolean } = {}): BuildSteps & {
  calls: string[];
  testBreaks: Array<string | undefined>;
} {
  const calls: string[] = [];
  const testBreaks: Array<string | undefined> = [];
  return {
    calls,
    testBreaks,
    install(source) {
      calls.push('install');
      mkdirSync(join(source, 'node_modules'), { recursive: true });
    },
    web(source, build) {
      calls.push('web');
      const page = readFileSync(join(source, 'apps/web/index.html'), 'utf8');
      write(source, 'apps/web/dist/index.html', page.replace('</title>', `</title><!-- ${build} -->`));
      write(source, 'apps/web/dist/third-party-licenses.md', 'fixture-font\\nfixture-web');
      write(source, 'apps/web/dist/assets/index.js', 'console.log("page");\n');
    },
    app(_source, bundle) {
      calls.push('app');
      write(
        bundle,
        'Contents/Info.plist',
        '<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>dev.vibench.host</string></dict></plist>',
      );
      write(bundle, 'Contents/MacOS/Vibench', '#!/bin/sh\nexit 0\n', 0o755);
    },
    binaries(source, testBreak, notices) {
      for (const app of ['cli', 'dispatcher']) {
        const base = 'apps/' + app;
        write(source, base + '/dist/modules.json', JSON.stringify({ inputs: { 'node_modules/pkg/index.js': {} } }));
        write(
          source,
          base + '/node_modules/pkg/package.json',
          JSON.stringify({ name: 'fixture-' + app, version: '1', license: 'MIT' }),
        );
        write(source, base + '/node_modules/pkg/LICENSE', 'MIT fixture');
      }
      notices?.();
      calls.push('binaries');
      testBreaks.push(testBreak);
      write(source, 'apps/cli/dist/vibench', vibench(testBreak), 0o755);
      write(source, 'apps/dispatcher/dist/vibench-dispatcher', `#!/bin/sh\n${version('0.1.0')}exit 2\n`, 0o755);
    },
    smoke(out, version) {
      calls.push('smoke');
      if (options.smoke) smokePackage(out, version);
    },
  };
}
