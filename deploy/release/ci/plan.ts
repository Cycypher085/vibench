// The first job of the release workflow (.github/workflows/release.yml): decides in seconds what the run is for, before
// a macOS machine is asked for. Needs a checkout with the whole history and `gh`, no dependency. Its result, which the
// other jobs go by:
//   mode       release    a pushed tag vX.Y.Z: signs, makes the draft and, once approved, publishes
//              rehearsal  any other run: the package is not signed, no secret is read, there is no Release
//              none       the Release of the tag is public already, as after `pnpm release stable`
//   version    of the package
//   previous   the public stable version the package is compared with and upgraded from
//   realMac    what changed since then that no machine at GitHub can try, for the one who approves; may be empty
import { notesFor } from '../candidate.ts';
import { compareSemver } from '../manifest.ts';
import { runScript } from '../outputs.ts';
import { isStable, releaseOf, releases, stableVersions } from '../published.ts';
import { read, run } from '../shell.ts';
import { snapshotSource } from '../../../scripts/public-snapshot/tree.ts';

const CLI = 'apps/cli/package.json';
const MASTER = 'origin/master';

/**
 * Installing by hand, macOS permissions and the App's identity. The machines at GitHub install without anybody at the
 * screen and start from nothing, so a change here is worth a try on a Mac that has Vibench.
 */
export const realMacPaths = [
  'deploy/release/install.sh',
  'deploy/release/app',
  'deploy/release/entitlements.plist',
  'deploy/release/sign.ts',
  'apps/cli/src/admin/setup.ts',
  'apps/cli/src/admin/signature.ts',
  'apps/cli/src/admin/use-app.ts',
  'apps/dispatcher/src/permissions',
  'apps/dispatcher/src/privacy.ts',
];

const changedForRealMac = (previous: string) =>
  run('git', 'diff', '--no-renames', '--name-only', 'v' + previous, 'HEAD', '--', ...realMacPaths)
    .split('\n')
    .join('、');

/** A rehearsal upgrades from `previous`, so its version is above it, also while the CLI still has the last one. */
function rehearsalVersion(cli: string, previous: string): string {
  if (compareSemver(cli, previous) > 0) return cli;
  const [major, minor, patch] = previous.split('.').map(Number);
  return [major, minor, patch + 1].join('.');
}

function releaseProblems(version: string, cli: string, previous: string): string[] {
  const problems: string[] = [];
  if (cli !== version) problems.push(`${CLI} 是 ${cli}，标签是 ${version}`);
  try {
    notesFor(read('CHANGELOG.md'), version);
  } catch (error) {
    problems.push((error as Error).message);
  }
  if (compareSemver(version, previous) <= 0) problems.push('版本必须高于 ' + previous);
  if (!run('git', 'branch', '--remotes', '--contains', 'HEAD', '--list', MASTER))
    problems.push('标签所在的提交不在公开 master 上');
  if (!snapshotSource('HEAD')) problems.push('标签所在的提交不是公开快照：说明的最后一行不是 Snapshot-Of');
  return problems;
}

function plan() {
  const { GITHUB_EVENT_NAME: event, GITHUB_REF_TYPE: type, GITHUB_REF_NAME: ref = '' } = process.env;
  const cli: string = JSON.parse(read(CLI)).version;
  const all = releases();
  if (event !== 'push' || type !== 'tag') {
    const previous = previousOf(undefined, all);
    return {
      mode: 'rehearsal',
      version: rehearsalVersion(cli, previous),
      previous,
      realMac: changedForRealMac(previous),
    };
  }
  const version = ref.slice(1);
  if (!ref.startsWith('v') || !isStable(version)) throw Error('标签要写成 vX.Y.Z，这个是 ' + ref);
  const own = releaseOf(ref, all);
  if (own && !own.draft) return { mode: 'none', version };
  const previous = previousOf(version, all);
  const problems = releaseProblems(version, cli, previous);
  if (problems.length) throw Error(ref + ' 不能发布\n' + problems.map((problem) => '- ' + problem).join('\n'));
  return { mode: 'release', version, previous, realMac: changedForRealMac(previous) };
}

function previousOf(version: string | undefined, all: ReturnType<typeof releases>): string {
  const previous = stableVersions(all).find((other) => other !== version);
  if (!previous) throw Error('GitHub 上没有公开的稳定版，没有可以比较和升级的基准');
  return previous;
}

if (import.meta.main) await runScript(plan);
