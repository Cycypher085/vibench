// What is public of the stable releases now: the GitHub Releases, their tags and files, and the app site.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import {
  compareSemver,
  isSemver,
  parseBuild,
  parseRelease,
  sha256File,
  type BuildManifest,
  type ReleaseManifest,
} from './manifest.ts';
import { ask, curl, look, run } from './shell.ts';

/**
 * Another repository only to try the steps out, up to a public Release there (VIBENCH_RELEASE_REPO=owner/name). The
 * app site is the real one either way, so it is never switched for such a release.
 */
export const trialRepository = process.env.VIBENCH_RELEASE_REPO || undefined;
export const repository = trialRepository ?? 'reorx/vibench';
export const site = 'https://app.vibench.dev';
export const landing = 'https://vibench.dev/install.sh';

export interface Release {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  target_commitish: string;
  /** GitHub refuses to change its files and its tag. */
  immutable?: boolean;
  assets: { name: string; digest: string }[];
}

/** For a change to a Release. What only reads goes through `look`. */
export const gh = (...args: string[]) => run('gh', 'release', ...args, '--repo', repository);
export const isStable = (v: string) => /^\d+\.\d+\.\d+$/.test(v) && isSemver(v);

export function releases(): Release[] {
  return JSON.parse(look('gh', 'api', '--paginate', '--slurp', 'repos/' + repository + '/releases?per_page=100')).flat();
}

/** The Release of a tag, a draft too. GitHub keeps several drafts of one tag apart; we never want to pick one. */
export function releaseOf(tag: string, all = releases()): Release | undefined {
  const found = all.filter((r) => r.tag_name === tag);
  if (found.length > 1) throw Error('GitHub 上有 ' + found.length + ' 个 ' + tag + ' 的 Release，先手工留下一个');
  return found[0];
}

/** The public stable versions, newest first. */
export function stableVersions(all: Release[]): string[] {
  return all
    .filter((r) => !r.draft && !r.prerelease && r.tag_name.startsWith('v'))
    .map((r) => r.tag_name.slice(1))
    .filter(isStable)
    .sort((a, b) => compareSemver(b, a));
}

/** The commit a public tag is on. The tags are lightweight: an annotated one would give its own object. */
export const tagCommit = (tag: string) =>
  look('gh', 'api', 'repos/' + repository + '/git/ref/tags/' + tag, '--jq', '.object.sha');

export function checkTag(tag: string, target: string): void {
  if (tagCommit(tag) !== target) throw Error('公开标签指向错误');
}

/** The commit of a public tag, or undefined when there is no such tag. */
export function findTag(tag: string): string | undefined {
  const refs: { ref: string; object: { sha: string } }[] = JSON.parse(
    look('gh', 'api', 'repos/' + repository + '/git/matching-refs/tags/' + tag),
  );
  return refs.find((entry) => entry.ref === 'refs/tags/' + tag)?.object.sha;
}

export function requireFreeTag(tag: string): void {
  if (findTag(tag)) throw Error('远端已存在 ' + tag);
}

/** The files of a Release are exactly `files`. With `upload`, a draft gets the ones it does not have; returns them. */
export function assets(release: Release, files: string[], upload: boolean): string[] {
  if (release.assets.some((a) => !files.some((f) => basename(f) === a.name))) throw Error('Release 含有额外文件');
  const uploaded: string[] = [];
  for (const file of files) {
    const asset = release.assets.find((a) => a.name === basename(file));
    if (asset?.digest === 'sha256:' + sha256File(file)) continue;
    if (!upload || !release.draft) throw Error('GitHub 摘要不符 ' + file);
    gh('upload', release.tag_name, file, '--clobber');
    uploaded.push(basename(file));
  }
  return uploaded;
}

/** The release.json the app site serves: the version `vibench upgrade` and the install script get. */
export function current() {
  return parseRelease(curl(site + '/release.json'));
}

const downloads = (version: string) => 'https://github.com/' + repository + '/releases/download/v' + version + '/';

/** release.json of a public stable version. */
export function priorRelease(version: string): ReleaseManifest {
  const r = parseRelease(curl('-L', downloads(version) + 'release.json'));
  if (r.version !== version || r.channel !== 'stable') throw Error('基准清单不符');
  return r;
}

export interface PriorBuild extends BuildManifest {
  /** Of its package, in bytes. */
  packageSize: number;
}

/** build.json of a public stable version, out of its package. */
export function priorBuild(version: string): PriorBuild {
  const r = priorRelease(version);
  const file = join('tmp/release', version, r.archive);
  const bytes = existsSync(file)
    ? readFileSync(file)
    : ask(
        () =>
          execFileSync(
            'curl',
            ['-fsSL', '--proto', '=https', '--connect-timeout', '10', '--max-time', '900', downloads(version) + r.archive],
            { maxBuffer: 256 * 1024 * 1024 },
          ),
        [5],
      );
  if (createHash('sha256').update(bytes).digest('hex') !== r.sha256) throw Error('基准包 SHA-256 不符');
  const b = parseBuild(
    execFileSync('tar', ['-xzOf', '-', 'build.json'], { input: bytes, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }),
  );
  if (b.build !== r.build || b.contentId !== r.contentId) throw Error('基准包不符');
  return { ...b, packageSize: r.size };
}
