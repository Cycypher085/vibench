// Builds a Vibench package from a commit (kb/plans/2026-11-13-release-install/release-package.md A5,「逻辑变动」deploy/release/):
// git archive → install → Web → the two Bun binaries → signing → migrations → build.json → smoke → a reproducible
// tar.gz and, outside it, release.json. The Server is in bin/vibench (kb/plans/2026-12-07-runtime-layering/
// server-on-bun.md B6 C); its migrations and the Web stay on disk (M13: sirv cannot read files inside the binary).
// No Node: an old `vibench upgrade` runs a version's db-tools on its Node whenever node/ is there. The heavy steps
// come in `steps` (steps.ts has the real ones; deploy/test/release-fixture.ts the fakes); what decides the package's
// content and format is here.
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { writeNotices } from './notices.ts';
import { makePublicOutputDirectory } from '../public-artifacts.ts';
import {
  archiveName,
  contentIdOf,
  defaultLocalVersion,
  hashFiles,
  isSemver,
  listFiles,
  PLATFORM,
  releaseFileFor,
  sha256File,
  type BuildManifest,
  type ReleaseManifest,
} from './manifest.ts';
import { signBinaries } from './sign.ts';

export interface BuildSteps {
  /** pnpm install in the archived source. */
  install(source: string): void;
  /** Leaves the Web in <source>/apps/web/dist, built with `build` as its build id. */
  web(source: string, build: string): void;
  /**
   * Leaves <source>/apps/cli/dist/vibench (the command line and the Server) and
   * <source>/apps/dispatcher/dist/vibench-dispatcher. With `testBreak`, bin/vibench is compiled so that its Server
   * exits at once (apps/cli/src/entries.ts); without, that code is not in it at all.
   */
  binaries(source: string, testBreak?: 'server-start', notices?: () => void): void;
  /** Assemble the native launcher and its resources before signing. */
  app(source: string, bundle: string): void;
  /** Throws unless the package at `out` works as `version`. */
  smoke(out: string, version: string): void;
}

export interface BuildOptions {
  /** The git repository to build from. */
  repo: string;
  ref: string;
  /** Default for a local build: <apps/cli/package.json's version in `ref`>-local.<UTC yyyymmddHHMM>. */
  version?: string;
  channel?: 'local' | 'nightly';
  /** The folder the tar and release.json go to. */
  out: string;
  /** Builds a package whose Server (bin/vibench __server) exits at once, marked testOnly in build.json. */
  testBreak?: 'server-start';
  /** Signs the two binaries with this identity (VIBENCH_CODESIGN_IDENTITY); without it they stay ad-hoc. */
  signIdentity?: string;
  /** The codesign to run; tests give a fake one. */
  codesign?: string;
  now?: () => Date;
  log?: (line: string) => void;
}

export interface BuildResult {
  archive: string;
  release: string;
  version: string;
  channel: 'local' | 'nightly';
  build: string;
  contentId: string;
  sha256: string;
  size: number;
  signed: string | null;
  testOnly: boolean;
}

function git(repo: string, args: string[]): string {
  const result = spawnSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

function run(command: string, args: string[], cwd?: string): void {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, COPYFILE_DISABLE: '1' },
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed: ${result.stderr || result.error}`);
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

/**
 * The command line's version in the commit, read from git like the rest of the build's input: the base of a local
 * build's default version. Only x.y.z, so that the default is <base>-local.<time> and nothing else.
 */
function cliVersionAt(repo: string, sha: string): string {
  const { version } = JSON.parse(git(repo, ['show', `${sha}:apps/cli/package.json`])) as { version?: unknown };
  if (typeof version !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version))
    throw new Error(
      `apps/cli/package.json of ${sha.slice(0, 12)} has no x.y.z version to base --version on: ${String(version)}`,
    );
  return version;
}

/** Version and channel, checked before any work. `base` is read only when no --version is given. */
function versionFor(options: BuildOptions, base: () => string): { version: string; channel: 'local' | 'nightly' } {
  const channel = options.channel ?? 'local';
  if (channel !== 'local' && channel !== 'nightly') throw new Error(`--channel must be local or nightly: ${channel}`);
  if (channel === 'nightly' && !options.version)
    throw new Error('a nightly build needs its --version (P5 numbers them)');
  if (channel === 'nightly' && !options.signIdentity)
    throw new Error('a nightly build is published: set VIBENCH_CODESIGN_IDENTITY to sign it');
  const version = options.version ?? defaultLocalVersion(base(), (options.now ?? (() => new Date()))());
  if (!isSemver(version)) throw new Error(`--version must be a semantic version (semver.org): ${version}`);
  return { version, channel };
}

/** Same modes and times for the same content, so that the same tree makes the same tar. */
function normalize(root: string, time: number): void {
  for (const path of listFiles(root)) {
    const file = join(root, path);
    chmodSync(file, statSync(file).mode & 0o111 ? 0o755 : 0o644);
    utimesSync(file, time, time);
  }
}

/**
 * The tar.gz of exactly `paths` under `root`, the same bytes for the same files: ustar, in the given order, no
 * owner names or extended attributes (no com.apple.* either), times as normalize() left them, and gzip without a
 * name or time in its header.
 */
async function pack(root: string, paths: string[], archive: string, scratch: string): Promise<void> {
  const list = join(scratch, 'files.txt');
  writeFileSync(list, paths.join('\n') + '\n');
  const tar = join(scratch, 'package.tar');
  run('tar', [
    '-c',
    '--format',
    'ustar',
    '--no-recursion',
    '--no-xattrs',
    '--no-acls',
    '--no-fflags',
    '--no-mac-metadata',
    '--uid',
    '0',
    '--gid',
    '0',
    '--uname',
    'root',
    '--gname',
    'wheel',
    '-f',
    tar,
    '-C',
    root,
    '-T',
    list,
  ]);
  await pipeline(createReadStream(tar), createGzip(), createWriteStream(archive));
}

export async function buildRelease(options: BuildOptions, steps: BuildSteps): Promise<BuildResult> {
  const log = options.log ?? (() => {});
  const now = options.now ?? (() => new Date());
  const sha = git(options.repo, ['rev-parse', '--verify', '--quiet', `${options.ref}^{commit}`]);
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error(`${options.ref} is not a commit`);
  const { version, channel } = versionFor(options, () => cliVersionAt(options.repo, sha));
  if (options.testBreak !== undefined && options.testBreak !== 'server-start')
    throw new Error(`--test-break only knows server-start: ${options.testBreak}`);
  const archive = join(options.out, archiveName(version));
  const releaseFile = releaseFileFor(archive);
  for (const path of [archive, releaseFile])
    if (existsSync(path)) throw new Error(`${path} is already there: build another --version, or remove it first`);

  const scratch = mkdtempSync(join(tmpdir(), 'vibench-release-'));
  try {
    const source = join(scratch, 'source');
    const stage = join(scratch, 'package');
    mkdirSync(source);
    mkdirSync(stage);
    log(`archiving ${sha}`);
    run('git', ['-C', options.repo, 'archive', '--format=tar', '--output', join(scratch, 'source.tar'), sha]);
    run('tar', ['-xf', join(scratch, 'source.tar'), '-C', source]);
    rmSync(join(scratch, 'source.tar'));

    log('installing dependencies');
    steps.install(source);
    log('building the Web');
    steps.web(source, sha);
    cpSync(join(source, 'apps/web/dist'), join(stage, 'web'), { recursive: true });
    log(`compiling the two binaries${options.testBreak ? ` (test-break ${options.testBreak})` : ''}`);
    const notices = existsSync(join(source, 'apps/cli/src/licenses.ts'))
      ? () => writeNotices(source, stage, sha)
      : undefined;
    steps.binaries(source, options.testBreak, notices);
    mkdirSync(join(stage, 'bin'));
    cpSync(join(source, 'apps/cli/dist/vibench'), join(stage, 'bin/vibench'));
    cpSync(join(source, 'apps/dispatcher/dist/vibench-dispatcher'), join(stage, 'bin/vibench-dispatcher'));
    // Before the files are hashed: build.json lists the signed bytes.
    // --ref can select a commit from before the App was introduced.
    const appSource = join(source, 'deploy/release/app');
    if (existsSync(appSource)) steps.app(source, join(stage, 'app/Vibench.app'));
    const signing = signBinaries(stage, options.signIdentity, {
      codesign: options.codesign,
      log,
      appEntitlements: join(appSource, 'entitlements.plist'),
    });
    // Where the launcher points VIBENCH_RESOURCE_DIR (current/server), as in the packages with Node.
    cpSync(join(source, 'apps/server/drizzle'), join(stage, 'server/drizzle'), { recursive: true });

    normalize(stage, Number(git(options.repo, ['show', '-s', '--format=%ct', sha])));
    const files = hashFiles(stage);
    const manifest: BuildManifest = {
      schema: 1,
      build: sha,
      builtAt: now().toISOString(),
      contentId: contentIdOf(files),
      platform: PLATFORM,
      apiVersion: constant(source, 'packages/connection/src/version.ts', 'API_VERSION'),
      tunnelVersion: constant(source, 'packages/connection/src/version.ts', 'TUNNEL_VERSION'),
      protocolVersion: constant(source, 'packages/protocol/src/common.ts', 'PROTOCOL_VERSION'),
      migrations: countMigrations(join(stage, 'server/drizzle')),
      signing,
      files,
      ...(options.testBreak ? { testOnly: true as const } : {}),
    };
    writeFileSync(join(stage, 'build.json'), JSON.stringify(manifest, null, 2) + '\n');
    normalize(stage, Number(git(options.repo, ['show', '-s', '--format=%ct', sha])));

    log('smoke');
    steps.smoke(stage, version);
    const left = listFiles(stage).filter((path) => path !== 'build.json' && !Object.hasOwn(files, path));
    if (left.length) throw new Error(`the smoke left files in the package: ${left.join(', ')}`);

    makePublicOutputDirectory(options.out);
    const partial = `${archive}.partial`;
    await pack(stage, ['build.json', ...Object.keys(files)], partial, scratch);
    chmodSync(partial, 0o644);
    renameSync(partial, archive);
    const release: ReleaseManifest = {
      schema: 1,
      version,
      channel,
      build: sha,
      contentId: manifest.contentId,
      archive: archiveName(version),
      sha256: sha256File(archive),
      apiVersion: manifest.apiVersion,
      tunnelVersion: manifest.tunnelVersion,
      size: statSync(archive).size,
      createdAt: now().toISOString(),
    };
    writeFileSync(releaseFile, JSON.stringify(release, null, 2) + '\n');
    chmodSync(releaseFile, 0o644);
    return {
      archive,
      release: releaseFile,
      version,
      channel,
      build: sha,
      contentId: manifest.contentId,
      sha256: release.sha256,
      size: release.size,
      signed: signing?.identity ?? null,
      testOnly: !!options.testBreak,
    };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
    rmSync(`${archive}.partial`, { force: true });
  }
}
