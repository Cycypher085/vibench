// A stable release on its way out: one folder (tmp/release/<version>/) with the files GitHub gets and what the steps
// know about them (stable-steps.ts, kb/docs/deployment.md「发布稳定版」). Every step reads the folder, writes at most
// its own file there, and nothing in it names a place on this machine, so the next step can run on another one.
//   <archive>, release.json, install.sh, SHA256SUMS   the files of the GitHub Release
//   vibench-dispatcher-…, vibench-cli-…               and the device programs (devices.ts), for each platform the two
//   <archive's name>.release.json                     release.json again, where `vibench upgrade --from` looks for it
//   candidate.json          written by `verify`
//   checks.json             by `checks`
//   web.tar, web.json       by `web`
//   accepted.json           by `accept`
import { execFileSync } from 'node:child_process';
import { constants, copyFileSync, existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import {
  devicePrograms,
  DEVICES_FILE,
  parseDevices,
  platformsOf,
  releasedProblems,
  type DevicePlatform,
  type DevicesManifest,
} from './devices.ts';
import type { Tried } from './intel.ts';
import {
  archiveName,
  parseBuild,
  parseRelease,
  releaseFileFor,
  sha256File,
  type BuildManifest,
  type ReleaseManifest,
} from './manifest.ts';
import type { PriorBuild } from './published.ts';
import { pnpm, read, run } from './shell.ts';

export interface Candidate {
  schema: 1;
  version: string;
  /** The commit the package is built from: a public one, or with `tree` the private one behind it. */
  build: string;
  /** The public commit the Release and its tag are of. */
  target: string;
  /** Only when `build` is private: the file tree its public snapshot must have. */
  tree?: string;
  /** Nothing the phone or the database depends on may change. */
  hotfix?: true;
  /** The public stable version before this one. A candidate made before 2026-12-23 has only the first two. */
  previous?: {
    version: string;
    contentId: string;
    /** Of its package, in bytes. */
    size?: number;
    /** An upgrade from it leaves the installed App where it is (apps/cli/src/admin/app.ts). */
    keepsApp?: boolean;
    /** A rollback to it has nothing to say about the phone (affectsPhone in apps/cli/src/admin/download.ts). */
    keepsPhone?: boolean;
  };
  /** The interface versions against the previous one's, for a person to read. */
  compatibility: string;
  /** The platforms the package has device programs for. Without: it is from before there were any. */
  devices?: DevicePlatform[];
  /** Whether the packed programs for an Intel Mac ran when `verify` tried. Without: the package has none. */
  intel?: Tried;
  /** File name → SHA-256. */
  files: Record<string, string>;
}

const fields = ['apiVersion', 'tunnelVersion', 'protocolVersion', 'migrations'] as const;
export type Compatibility = Pick<BuildManifest, (typeof fields)[number]>;

export function changes(b: Compatibility, old: BuildManifest | undefined, fix: boolean) {
  const diff = fields.filter((k) => old?.[k] !== b[k]);
  if (fix && (!old || diff.length)) throw Error('不能发修复版，缺少基准或发生变更 ' + diff.join(', '));
  return (
    fields.map((k) => k + ' ' + (old ? old[k] + ' → ' : '') + b[k]).join('，') +
    '。' +
    (!old
      ? '首次发布，手机需配套版本'
      : diff.some((k) => k === 'apiVersion' || k === 'tunnelVersion')
        ? '手机需配套升级'
        : '手机兼容')
  );
}

const APP_FACTS = 'app/Vibench.app/Contents/Info.plist';

export function previousFacts(version: string, old: PriorBuild, build: BuildManifest) {
  return {
    version,
    contentId: old.contentId,
    size: old.packageSize,
    // The version the CLI compares is in this file. One that changed without a new version is not installed over the
    // old App: then the person who looks for the new one finds that out.
    keepsApp: old.files[APP_FACTS] === build.files[APP_FACTS] && old.signing?.teamId === build.signing?.teamId,
    keepsPhone: old.apiVersion === build.apiVersion && old.tunnelVersion === build.tunnelVersion,
  };
}

export function notesFor(text: string, version: string) {
  const sections = text
    .replaceAll('\r', '')
    .split(/^## /m)
    .slice(1)
    .filter((s) => s.split('\n')[0] === version);
  const notes = sections[0]?.split('\n').slice(1).join('\n').trim();
  if (!notes || sections.length !== 1) throw Error('CHANGELOG.md 需要唯一的 ## ' + version + ' 和更新说明');
  return notes;
}

export const unpack = (path: string) => parseBuild(run('tar', '-xOf', path, 'build.json'));

/** devices.json of a package, whose build.json `b` is. */
export const devicesIn = (path: string, b: BuildManifest): DevicesManifest | undefined =>
  Object.hasOwn(b.files, DEVICES_FILE) ? parseDevices(run('tar', '-xOf', path, DEVICES_FILE)) : undefined;

export function candidateProblems(path: string, r: ReleaseManifest, b: BuildManifest, live?: BuildManifest) {
  const errors: string[] = [];
  if (sha256File(path) !== r.sha256 || statSync(path).size !== r.size) errors.push('包的 SHA-256 或大小不符');
  if (
    b.contentId !== r.contentId ||
    b.build !== r.build ||
    (live && (live.contentId !== b.contentId || live.build !== b.build))
  )
    errors.push('contentId 或来源提交不符');
  if (!b.signing) errors.push('没有签名');
  if (b.testOnly) errors.push('测试包');
  if (!b.files[APP_FACTS]) errors.push('缺少 Vibench.app');
  const devices = devicesIn(path, b);
  const wrong = devices ? releasedProblems(devices, dirname(path), r.version) : [];
  if (wrong.length) errors.push('包旁边的设备程序和包里的 devices.json 对不上：' + wrong.join('；'));
  return errors;
}

/** Where the files of a version are in its folder. `uploads` are the ones GitHub gets. */
export function candidateFiles(dir: string, { version, devices = [] }: Pick<Candidate, 'version' | 'devices'>) {
  const archive = join(dir, archiveName(version));
  const manifest = join(dir, 'release.json');
  const script = join(dir, 'install.sh');
  const programs = devicePrograms(devices).map((each) => join(dir, each.released(version)));
  const sums = join(dir, 'SHA256SUMS');
  return { archive, manifest, script, programs, sums, uploads: [archive, manifest, script, ...programs, sums] };
}

const hashesOf = (dir: string, candidate: Pick<Candidate, 'version' | 'devices'>) => {
  const { archive, uploads } = candidateFiles(dir, candidate);
  return Object.fromEntries([...uploads, releaseFileFor(archive)].map((f) => [basename(f), sha256File(f)]));
};

export function writeJson(file: string, value: unknown): void {
  writeFileSync(file + '.tmp', JSON.stringify(value, null, 2) + '\n');
  renameSync(file + '.tmp', file);
}

/** The candidate in `dir`, with its files as `verify` left them. */
export function readCandidate(dir: string, version: string): Candidate {
  const file = join(dir, 'candidate.json');
  if (!existsSync(file)) throw Error(dir + ' 里没有 candidate.json，先运行 verify');
  const candidate = JSON.parse(read(file)) as Candidate;
  if (candidate.schema !== 1 || candidate.version !== version) throw Error(file + ' 不是 ' + version + ' 的候选');
  const files = Object.keys(candidate.files);
  const hashes = hashesOf(dir, candidate);
  if (files.length !== Object.keys(hashes).length || files.some((name) => candidate.files[name] !== hashes[name]))
    throw Error('候选文件 SHA-256 已改变');
  return candidate;
}

export interface CandidateInput extends Omit<Candidate, 'schema' | 'build' | 'devices' | 'intel' | 'files'> {
  /** The signed package, its release.json and its device programs next to it. */
  archive: string;
  notes: string;
  /** The version the package had, when it was built as another one. */
  promotedFrom?: string;
}

/** Makes the candidate from a signed package and checks the package by running it. The same input, the same files. */
export function makeCandidate(dir: string, input: CandidateInput): Candidate {
  const { archive: source, notes, promotedFrom, ...given } = input;
  const { version } = given;
  const original = parseRelease(read(releaseFileFor(source)));
  const build = unpack(source);
  const problems = candidateProblems(source, original, build);
  if (problems.length) throw Error(problems.join('\n'));
  const devices = platformsOf(devicesIn(source, build));
  const facts = { ...given, ...(devices.length ? { devices } : {}) };
  const { archive, manifest, script, programs, sums } = candidateFiles(dir, facts);
  const marker = join(dir, 'candidate.json');
  if (existsSync(marker) && (JSON.parse(read(marker)) as Candidate).files[basename(archive)] !== original.sha256)
    throw Error(dir + ' 里已经是另一个包的候选，换一个目录，或确认不要了再删掉它');

  mkdirSync(dir, { recursive: true });
  const release: ReleaseManifest = {
    ...original,
    channel: 'stable',
    version,
    archive: archiveName(version),
    notes,
    apiVersion: build.apiVersion,
    tunnelVersion: build.tunnelVersion,
    ...(promotedFrom ? { promotedFrom } : {}),
  };
  if (source !== archive) {
    copyFileSync(source, archive);
    // Under the names of this version, which may not be the one they were built as.
    for (const each of devicePrograms(devices))
      copyFileSync(
        join(dirname(source), each.released(original.version)),
        join(dir, each.released(version)),
        constants.COPYFILE_FICLONE,
      );
  }
  writeFileSync(manifest, JSON.stringify(release, null, 2) + '\n');
  copyFileSync(manifest, releaseFileFor(archive));
  writeFileSync(script, execFileSync('git', ['show', build.build + ':deploy/release/install.sh']));
  const listed = [archive, manifest, script, ...programs];
  writeFileSync(sums, listed.map((f) => sha256File(f) + '  ' + basename(f) + '\n').join(''));
  const { intel } = JSON.parse(pnpm('release', 'verify', archive, '--release', manifest)) as { intel: Tried | null };
  const candidate: Candidate = {
    schema: 1,
    ...facts,
    ...(intel ? { intel } : {}),
    build: build.build,
    files: hashesOf(dir, facts),
  };
  writeJson(marker, candidate);
  return candidate;
}
