// The real build steps (spec A5「构建顺序」), run in the archived source: pnpm, Vite, and `bun build --compile` through
// each app's build script. The Server is compiled into bin/vibench with the command line
// (kb/plans/2026-12-07-runtime-layering/server-on-bun.md B6 C); a package carries no Node.
import { spawnSync } from 'node:child_process';
import type { BuildSteps } from './build.ts';
import { smokePackage } from './verify.ts';

function run(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = process.env): void {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    env: { ...env, COPYFILE_DISABLE: '1' },
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0)
    throw new Error(`${command} ${args.join(' ')} failed: ${result.stderr || result.stdout || result.error}`);
}

/**
 * apps/cli's script that compiles bin/vibench: `build` for every package, `build:test-break` for a --test-break one
 * (the same compile with the break defined in, apps/cli/src/entries.ts).
 */
export function cliBuildScript(testBreak: 'server-start' | undefined): string {
  return testBreak ? 'build:test-break' : 'build';
}

export function realSteps(): BuildSteps {
  return {
    install: (source) => run('pnpm', ['install', '--frozen-lockfile', '--ignore-scripts'], source),
    // Only what the build needs from the environment: the local page takes its top bar and the like from it.
    web: (source, build) =>
      run('pnpm', ['--filter', '@vibench/web', 'build'], source, {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        TMPDIR: process.env.TMPDIR,
        VIBENCH_BUILD_ID: build,
        VIBENCH_WEB_MODE: 'local',
      }),
    binaries: (source, testBreak) => {
      run('pnpm', ['--filter', '@vibench/cli', cliBuildScript(testBreak)], source);
      run('pnpm', ['--filter', '@vibench/dispatcher', 'build'], source);
    },
    smoke: (out, version) => void smokePackage(out, version),
  };
}
