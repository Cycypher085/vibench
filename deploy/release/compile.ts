// The first stage of a package: everything that runs other people's code. git archive → install → Web → the two Bun
// binaries and the device programs → Vibench.app, into a folder of unsigned files (unsigned.ts). It never needs the
// signing certificate.
// The heavy steps come in `steps` (steps.ts has the real ones, deploy/test/release-fixture.ts the fakes).
import { spawnSync } from 'node:child_process';
import { constants, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describeDevices, DEVICE_PLATFORMS, devicePrograms, type DevicePlatform } from './devices.ts';
import { PLATFORM } from './manifest.ts';
import { sourceNote, writeNotices } from './notices.ts';
import { unsignedDevices, unsignedPackage, writeUnsigned, type Unsigned } from './unsigned.ts';

export interface CompileSteps {
  /** pnpm install in the archived source. */
  install(source: string): void;
  /** Leaves the Web in <source>/apps/web/dist, built with `build` as its build id. */
  web(source: string, build: string): void;
  /**
   * Leaves <source>/apps/cli/dist/vibench (the command line and the Server) and
   * <source>/apps/dispatcher/dist/vibench-dispatcher. With `testBreak`, bin/vibench is compiled so that its Server
   * exits at once (apps/cli/src/entries.ts); without, that code is not in it at all. Then the same two for each of
   * devicePlatforms(source), in <platform>/ of the same folders.
   */
  binaries(source: string, testBreak?: 'server-start', notices?: () => void): void;
  /** Assemble the native launcher and its resources before signing. */
  app(source: string, bundle: string): void;
}

export interface CompileOptions {
  /** The git repository to build from. */
  repo: string;
  ref: string;
  /** Builds a package whose Server (bin/vibench __server) exits at once, marked testOnly in build.json. */
  testBreak?: 'server-start';
  log?: (line: string) => void;
}

export function git(repo: string, args: string[]): string {
  const result = spawnSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

function run(command: string, args: string[]): void {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed: ${result.stderr || result.error}`);
}

export function commitAt(repo: string, ref: string): string {
  const sha = git(repo, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error(`${ref} is not a commit`);
  return sha;
}

/** The version tags (v*) on a commit. */
export function versionTags(repo: string, sha: string): string[] {
  return git(repo, ['tag', '--points-at', sha, '--list', 'v*']).split('\n').filter(Boolean);
}

export function checkTestBreak(testBreak: string | undefined): void {
  if (testBreak !== undefined && testBreak !== 'server-start')
    throw new Error(`--test-break only knows server-start: ${testBreak}`);
}

/** A whole-number constant `export const <name> = <n>;` in a source file of the commit. */
function constant(source: string, file: string, name: string): number {
  const match = new RegExp(`^export const ${name} = (\\d+);`, 'm').exec(readFileSync(join(source, file), 'utf8'));
  if (!match) throw new Error(`${file} has no ${name}`);
  return Number(match[1]);
}

/** Migrations are the folders of apps/server/drizzle named <14 digits>_… (as apps/server/src/smoke.ts counts). */
function countMigrations(drizzle: string): number {
  return readdirSync(drizzle).filter((name) => /^\d{14}_/.test(name)).length;
}

/** The device platforms both apps have a build script for: --ref can select a commit from before there were any. */
export function devicePlatforms(source: string): DevicePlatform[] {
  const scripts = ['cli', 'dispatcher'].map((app) => {
    const file = join(source, 'apps', app, 'package.json');
    return (JSON.parse(readFileSync(file, 'utf8')) as { scripts?: Record<string, string> }).scripts ?? {};
  });
  return DEVICE_PLATFORMS.filter((platform) => scripts.every((each) => each[`build:${platform}`]));
}

/** Compiles into <scratch>/unsigned and leaves the commit's source, as the steps left it, in <scratch>/source. */
export function compileIn(scratch: string, options: CompileOptions, steps: CompileSteps): Unsigned {
  const log = options.log ?? (() => {});
  const sha = commitAt(options.repo, options.ref);
  const source = join(scratch, 'source');
  const unsigned = join(scratch, 'unsigned');
  const stage = unsignedPackage(unsigned);
  mkdirSync(source);
  mkdirSync(stage, { recursive: true });
  log(`archiving ${sha}`);
  run('git', ['-C', options.repo, 'archive', '--format=tar', '--output', join(scratch, 'source.tar'), sha]);
  run('tar', ['-xf', join(scratch, 'source.tar'), '-C', source]);
  rmSync(join(scratch, 'source.tar'));

  log('installing dependencies');
  steps.install(source);
  log('building the Web');
  steps.web(source, sha);
  cpSync(join(source, 'apps/web/dist'), join(stage, 'web'), { recursive: true });
  const platforms = devicePlatforms(source);
  const others = platforms.length ? ` and the device programs for ${platforms.join(', ')}` : '';
  log(`compiling the two binaries${options.testBreak ? ` (test-break ${options.testBreak})` : ''}${others}`);
  const notices = existsSync(join(source, 'apps/cli/src/licenses.ts'))
    ? () => writeNotices(source, stage, sourceNote(options.repo, sha))
    : undefined;
  steps.binaries(source, options.testBreak, notices);
  mkdirSync(join(stage, 'bin'));
  cpSync(join(source, 'apps/cli/dist/vibench'), join(stage, 'bin/vibench'));
  cpSync(join(source, 'apps/dispatcher/dist/vibench-dispatcher'), join(stage, 'bin/vibench-dispatcher'));
  for (const { built, path } of devicePrograms(platforms))
    cpSync(join(source, built), join(unsignedDevices(unsigned), path));
  // --ref can select a commit from before the App was introduced.
  if (existsSync(join(source, 'deploy/release/app'))) steps.app(source, join(stage, 'app/Vibench.app'));
  // Where the launcher points VIBENCH_RESOURCE_DIR (current/server), as in the packages with Node.
  cpSync(join(source, 'apps/server/drizzle'), join(stage, 'server/drizzle'), { recursive: true });

  return writeUnsigned(unsigned, {
    build: sha,
    committedAt: Number(git(options.repo, ['show', '-s', '--format=%ct', sha])),
    tags: versionTags(options.repo, sha),
    platform: PLATFORM,
    apiVersion: constant(source, 'packages/connection/src/version.ts', 'API_VERSION'),
    tunnelVersion: constant(source, 'packages/connection/src/version.ts', 'TUNNEL_VERSION'),
    protocolVersion: constant(source, 'packages/protocol/src/common.ts', 'PROTOCOL_VERSION'),
    migrations: countMigrations(join(stage, 'server/drizzle')),
    ...(platforms.length ? { devices: describeDevices(unsignedDevices(unsigned), platforms) } : {}),
    ...(options.testBreak ? { testOnly: true as const } : {}),
  });
}

export interface CompileResult {
  /** The folder for packageRelease. */
  unsigned: string;
  build: string;
  /** Of the unsigned files. */
  contentId: string;
  testOnly: boolean;
}

/** The stage on its own: the unsigned files go to `out`, a folder that is empty or not there. */
export function compileRelease(options: CompileOptions & { out: string }, steps: CompileSteps): CompileResult {
  const { out } = options;
  checkTestBreak(options.testBreak);
  if (existsSync(out) && readdirSync(out).length) throw new Error(`${out} is not empty: give another --out`);
  const scratch = mkdtempSync(join(tmpdir(), 'vibench-compile-'));
  try {
    const { build, contentId, testOnly } = compileIn(scratch, options, steps);
    cpSync(join(scratch, 'unsigned'), out, { recursive: true, mode: constants.COPYFILE_FICLONE });
    return { unsigned: out, build, contentId, testOnly: !!testOnly };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
