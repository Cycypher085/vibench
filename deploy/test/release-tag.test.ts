// pnpm release tag (deploy/release/tag.ts): when the tag that starts a release may be pushed or moved. The public
// repository is a fake gh; that the snapshot is the right one is deploy/release/snapshot.ts's, and the push itself is
// tested with a real repository in scripts/test/public-snapshot.test.ts. The branch `public` has the snapshots.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { tagRelease, type TagOptions } from '../release/tag.ts';
import { worldIn } from './public-release-fixture.ts';
import { cliPackage, scratch, write } from './release-fixture.ts';

type T = { after(fn: () => void): void };
const other = 'e'.repeat(40);

/** The public master has the version commit of 1.1.0; 1.0.0 is public. */
function ready(t: T) {
  const repo = scratch(t, 'release-tag-');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  // Like the real snapshots, not by `git commit`: a hook of this machine can add a line after Snapshot-Of.
  // Each is a second later than the one before, so that git lists them in one order.
  let now = 1_790_000_000;
  const commitTree = (tree: string, message: string, parents: string[]) => {
    const person = ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid'];
    const args = [...person, 'commit-tree', tree, ...parents.flatMap((parent) => ['-p', parent]), '-m', message];
    const env = { ...process.env, GIT_COMMITTER_DATE: `${++now} +0000` };
    return execFileSync('git', args, { cwd: repo, env, encoding: 'utf8' }).trim();
  };
  let newest: string[] = [];
  const commit = (message = 'snapshot') => {
    git('add', '-A', '--', ':!world', ':!tmp');
    newest = [commitTree(git('write-tree'), message, newest)];
    git('update-ref', 'HEAD', newest[0]);
    return newest[0];
  };
  /** Of what a snapshot was made: a commit on no branch of the public repository. */
  const privateSource = (message: string, ...parents: string[]) => commitTree('HEAD^{tree}', message, parents);
  const kept = () => git('for-each-ref', '--format=%(refname:short) %(objectname)', 'refs/tags');
  git('init', '-qb', 'public', '--template=');
  write(repo, 'apps/cli/package.json', cliPackage('1.1.0'));
  write(repo, 'CHANGELOG.md', '## 1.1.0\n\n- 新的\n');
  write(repo, '.github/workflows/release.yml', 'name: release\n');
  const head = commit();
  git('branch', 'private', privateSource('1.1.0'));
  mkdirSync(join(repo, 'world'));
  const world = worldIn(repo);
  world.set('releases', '[{"tag_name":"v1.0.0","draft":false,"prerelease":false,"assets":[]}]');
  world.set('tag', '');
  const pushes: unknown[][] = [];
  const steps = {
    snapshot: () => ({ commit: git('rev-parse', 'HEAD'), source: git('rev-parse', 'private') }),
    push(...args: unknown[]) {
      pushes.push(args);
      world.set('tag', args[1] + '\n');
    },
  };
  /** It is synchronous, so no other test sees the changed environment. */
  const tag = (options: Partial<TagOptions> = {}) => {
    const { PATH } = process.env;
    Object.assign(process.env, { PATH: world.env.PATH, WORLD: world.env.WORLD });
    try {
      return tagRelease({ repo, version: '1.1.0', replace: false, dry: false, ...options }, steps);
    } finally {
      process.env.PATH = PATH;
      delete process.env.WORLD;
    }
  };
  const draft = () =>
    world.edit('releases', (all) => all.push({ tag_name: 'v1.1.0', draft: true, prerelease: false, assets: [] }));
  return { ...world, repo, git, commit, privateSource, kept, head, tag, pushes, draft };
}

const before = { api: 162, tunnel: 1, protocol: 45, migrations: 2 };

/**
 * 1.2.6 is public. It was a hotfix: its private commit is on a branch that left master at `left`, when master had
 * `newer` already. `side` starts there and is not merged. `next` makes the snapshot of the version after 1.2.6 from a
 * private commit.
 */
function after126(t: T) {
  const f = ready(t);
  const { git, repo, privateSource } = f;
  const next = (version: string, source: string, change: Partial<typeof before> = {}) => {
    const { api, tunnel, protocol, migrations } = { ...before, ...change };
    write(repo, 'apps/cli/package.json', cliPackage(version));
    write(repo, 'CHANGELOG.md', `## ${version}\n\n- 新的\n`);
    write(
      repo,
      'packages/connection/src/version.ts',
      `export const API_VERSION = ${api};\nexport const TUNNEL_VERSION = ${tunnel};\n`,
    );
    write(repo, 'packages/protocol/src/common.ts', `export const PROTOCOL_VERSION = ${protocol};\n`);
    rmSync(join(repo, 'apps/server/drizzle'), { recursive: true, force: true });
    for (let n = 0; n < migrations; n++) write(repo, `apps/server/drizzle/2026010100000${n}_x/migration.sql`, '--\n');
    git('branch', '--force', 'private', source);
    return f.commit(`Vibench 快照\n\nSnapshot-Of: ${source}`);
  };
  const left = privateSource('1.2.5');
  const newer = privateSource('a new interface', left);
  const side = privateSource('a fix on the new interface', newer);
  const source126 = privateSource('发布 1.2.6', privateSource('fix of 1.2.6', left));
  git('branch', 'master', newer);
  f.set('tag-v1.2.6', next('1.2.6', source126) + '\n');
  f.set('releases', '[{"tag_name":"v1.2.6","draft":false,"prerelease":false,"assets":[]}]');
  const release = (version: string) => f.tag({ version, dry: true });
  return { ...f, next, source126, newer, side, release };
}

test('tag: a hotfix does not change what other devices or the database rely on', (t) => {
  const { next, source126, side, privateSource, tag, pushes } = after126(t);
  const hotfix = privateSource('发布 1.2.7', privateSource('fix', source126));
  const changes = [
    [{ api: 163 }, '接口版本 162 → 163'],
    [{ tunnel: 2 }, '隧道版本 1 → 2'],
    [{ protocol: 46 }, '协议版本 45 → 46'],
    [{ migrations: 3 }, '数据库迁移数 2 → 3'],
    [{ api: 163, migrations: 1 }, '接口版本 162 → 163，数据库迁移数 2 → 1'],
  ] as const;
  for (const [change, said] of changes) {
    next('1.2.7', hotfix, change);
    assert.throws(() => tag({ version: '1.2.7' }), new RegExp(`是 1\\.2\\.6 的急修.*：${said}。`));
  }
  // What it merges does not make it a regular version.
  next('1.2.7', privateSource('发布 1.2.7', privateSource('merge', source126, side)), { api: 163 });
  assert.throws(() => tag({ version: '1.2.7', dry: true }), /接口版本 162 → 163/);
  assert.deepEqual(pushes, []);

  next('1.2.7', hotfix);
  assert.equal(tag({ version: '1.2.7', dry: true }).tag, 'v1.2.7');
});

test('tag: a regular version of the same series may change the interface', (t) => {
  const { next, newer, git, privateSource, release } = after126(t);
  const change = { api: 185, protocol: 51, migrations: 4 };
  const version = privateSource('发布 1.2.7', newer);
  // From a branch that starts at master as it is, with only the version commit and with others.
  for (const source of [version, privateSource('发布 1.2.7', privateSource('notes', newer))]) {
    next('1.2.7', source, change);
    assert.equal(release('1.2.7').tag, 'v1.2.7');
  }
  // Cut on master.
  git('branch', '--force', 'master', version);
  next('1.2.7', version, change);
  assert.equal(release('1.2.7').tag, 'v1.2.7');
});

test('tag: a new series from a release branch may change everything, also when its tag is moved', (t) => {
  const f = after126(t);
  const change = { api: 185, tunnel: 2, protocol: 51, migrations: 4 };
  const notes = f.privateSource('更新说明', f.newer);
  // Master went on.
  f.git('branch', '--force', 'master', f.privateSource('later', f.newer));
  const first = f.next('1.3.0', f.privateSource('发布 1.3.0', notes), change);
  assert.equal(f.release('1.3.0').commit, first);

  f.set('tag-v1.3.0', first + '\n');
  f.edit('releases', (all) => all.push({ tag_name: 'v1.3.0', draft: true, prerelease: false, assets: [] }));
  const second = f.next('1.3.0', f.privateSource('发布 1.3.0', f.privateSource('fix', notes)), change);
  assert.throws(() => f.release('1.3.0'), /--replace/);
  assert.equal(f.tag({ version: '1.3.0', replace: true, dry: true }).commit, second);
  // Even a branch that starts at 1.2.6.
  f.next('1.3.0', f.privateSource('发布 1.3.0', f.source126), change);
  assert.equal(f.tag({ version: '1.3.0', replace: true, dry: true }).tag, 'v1.3.0');
});

test('tag: does not take a version for a regular one when the one before cannot be found', (t) => {
  const f = after126(t);
  f.next('1.2.7', f.privateSource('发布 1.2.7', f.source126), { api: 163 });
  f.set('tag-v1.2.6', '');
  assert.throws(() => f.release('1.2.7'), /没有标签 v1\.2\.6/);
  f.set('tag-v1.2.6', f.head + '\n');
  assert.throws(() => f.release('1.2.7'), /v1\.2\.6 .*Snapshot-Of/);
});

test('tag: pushes once, on the public snapshot', (t) => {
  const { tag, head, pushes } = ready(t);
  assert.deepEqual(tag({ dry: true }), { tag: 'v1.1.0', commit: head, pushed: false });
  assert.deepEqual(pushes, []);
  assert.deepEqual(tag(), { tag: 'v1.1.0', commit: head, pushed: true });
  assert.deepEqual(tag(), { tag: 'v1.1.0', commit: head, pushed: false }, 'again');
  assert.deepEqual(pushes, [['v1.1.0', head, undefined]]);
});

test('tag: moves only when told to, takes the draft away, and never after the Release is public', (t) => {
  const f = ready(t);
  f.set('tag', other + '\n');
  f.draft();
  assert.throws(() => f.tag(), /在另一个提交 e+ 上.*--replace/);
  assert.deepEqual(f.tag({ replace: true, dry: true }).pushed, false);
  assert.equal(JSON.parse(f.world('releases')).length, 2, 'the draft is still there');
  assert.deepEqual(f.tag({ replace: true }).pushed, true);
  assert.deepEqual(f.pushes, [['v1.1.0', f.head, other]]);
  assert.equal(JSON.parse(f.world('releases')).length, 1);

  // Somebody deleted the tag by hand: its draft is still of another commit.
  f.set('tag', '');
  f.draft();
  assert.throws(() => f.tag(), /草稿还在.*--replace/);

  for (const prerelease of [false, true]) {
    f.edit('releases', (all) => Object.assign(all[1], { draft: false, prerelease }));
    assert.throws(() => f.tag({ replace: true }), /已经公开/);
  }
  assert.equal(f.pushes.length, 1);
});

test('tag: keeps the private commit of the snapshot, which may be on no branch that stays', (t) => {
  const f = ready(t);
  const source = f.git('rev-parse', 'private');
  f.tag({ dry: true });
  assert.equal(f.kept(), '');
  f.tag();
  assert.equal(f.kept(), 'source/v1.1.0 ' + source);

  // Not public yet, so the version may still become another commit.
  const next = f.privateSource('1.1.0, repaired');
  f.git('branch', '--force', 'private', next);
  write(f.repo, 'CHANGELOG.md', '## 1.1.0\n\n- 更新的\n');
  f.commit();
  f.tag({ replace: true });
  assert.equal(f.kept(), 'source/v1.1.0 ' + next);
});

test('tag: refuses a snapshot that is not this version', (t) => {
  const f = ready(t);
  assert.throws(() => f.tag({ version: '1.1' }), /X\.Y\.Z/);
  assert.throws(() => f.tag({ version: '1.2.0' }), /是 1\.1\.0，不是 1\.2\.0[\s\S]*## 1\.2\.0/);
  f.edit('releases', (all) => (all[0].tag_name = 'v1.3.0'));
  assert.throws(() => f.tag(), /必须高于 1\.3\.0/);
  write(f.repo, '.github/workflows/release.yml', '');
  execFileSync('git', ['rm', '-qf', '.github/workflows/release.yml'], { cwd: f.repo });
  write(f.repo, '.github/CLA.md', 'x');
  f.commit();
  assert.throws(() => f.tag(), /没有 \.github\/workflows\/release\.yml/);
  assert.deepEqual(f.pushes, []);
});
