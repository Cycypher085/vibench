// deploy/release/install.sh in a throwaway HOME (spec「install.sh」, PRD 验证表第一行的自动部分): the real
// ~/.zprofile and ~/.vibench are never touched. Packages come from deploy/release/build.ts with fake steps.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { buildRelease } from '../release/build.ts';
import type { ReleaseManifest } from '../release/manifest.ts';
import { fakeSteps, fixtureRepo, scratch, write } from './release-fixture.ts';

const script = join(import.meta.dirname, '../release/install.sh');
const SYSTEM_PATH = '/usr/bin:/bin:/usr/sbin:/sbin';
const PATH_LINE = 'export PATH="$HOME/.vibench/bin:$PATH"';
/**
 * A terminal's locale. macOS's /bin/sh is bash 3.2, which in a UTF-8 locale reads a multi-byte character right
 * after `$name` as part of the name: `$path_line）` is then unbound under `set -u` and the script ends with 1.
 * Without a locale every byte is a character of its own and the bug does not show.
 */
const UTF8 = { LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8' };

type T = { after(fn: () => void): void };

/** Packages of one fixture repository, by version. */
async function packages(t: T, versions: string[]) {
  const fixture = fixtureRepo(t);
  const out = join(scratch(t, 'vibench install pkg '), 'releases');
  const built: Record<string, { archive: string; release: string }> = {};
  for (const version of versions) {
    // Another commit for each, so that two versions are two contents.
    fixture.write('apps/web/index.html', `<!doctype html><title>${version}</title>\n`);
    fixture.commit(version);
    built[version] = await buildRelease(
      { repo: fixture.repo, ref: 'HEAD', out, version, now: () => new Date('2026-11-13T05:07:00Z') },
      fakeSteps({ smoke: false }),
    );
  }
  return built;
}

function account(t: T) {
  const home = join(scratch(t, 'vibench install home '), 'home');
  mkdirSync(home);
  return { home, root: join(home, '.vibench') };
}

function install(home: string, args: string[], env: Record<string, string> = {}) {
  return new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn('/bin/sh', [script, ...args], {
      env: { HOME: home, PATH: SYSTEM_PATH, TMPDIR: process.env.TMPDIR ?? '/tmp', ...UTF8, ...env },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

const read = (path: string) => readFileSync(path, 'utf8');
const lines = (path: string, line: string) =>
  read(path)
    .split('\n')
    .filter((l) => l === line).length;

test('installs a local package into ~/.vibench, labels the binaries and puts bin on the PATH in ~/.zprofile', async (t) => {
  const { '0.16.0-local.202611130507': pkg } = await packages(t, ['0.16.0-local.202611130507']);
  const { home, root } = account(t);
  const r = await install(home, ['--package', pkg.archive]);
  assert.equal(r.status, 0, r.stderr);

  const version = '0.16.0-local.202611130507';
  const dir = join(root, 'versions', version);
  assert.equal(readlinkSync(join(root, 'current')), `versions/${version}`);
  assert.deepEqual(JSON.parse(read(join(dir, 'release.json'))), JSON.parse(read(pkg.release)));
  assert.ok(existsSync(join(dir, 'build.json')));
  for (const name of ['vibench', 'vibench-dispatcher']) {
    assert.equal(read(join(dir, 'bin', `${name}.version`)), `${version}\n`);
    assert.equal(read(join(root, 'bin', `${name}.version`)), `${version}\n`);
    assert.ok(readFileSync(join(root, 'bin', name)).equals(readFileSync(join(dir, 'bin', name))), name);
    assert.ok(!statSync(join(root, 'bin', name)).isSymbolicLink());
    assert.equal(execFileSync(join(root, 'bin', name), ['--version'], { encoding: 'utf8' }), `${version}\n`);
  }
  assert.equal(statSync(root).mode & 0o777, 0o700);
  assert.deepEqual(readdirSync(join(root, 'versions')), [version], 'no .incoming left');
  assert.deepEqual(readdirSync(root).sort(), ['bin', 'current', 'versions']);

  assert.equal(read(join(home, '.zprofile')), `# Vibench\n${PATH_LINE}\n`);
  assert.ok(!existsSync(join(home, '.bash_profile')), 'no ~/.bash_profile when there was none');
  assert.match(r.stdout, /\.zprofile/);
  assert.ok(r.stdout.includes(`在这个终端里运行 ${PATH_LINE}）`), r.stdout);
  assert.match(r.stdout, /vibench setup/);
});

test('appends to an existing ~/.bash_profile too; a second run adds no line and leaves config.toml and data alone', async (t) => {
  const pkgs = await packages(t, ['0.16.0-local.1']);
  const pkg = pkgs['0.16.0-local.1']!;
  const { home, root } = account(t);
  writeFileSync(join(home, '.zprofile'), 'eval "$(/opt/homebrew/bin/brew shellenv)"');
  writeFileSync(join(home, '.bash_profile'), 'export A=1\n');
  assert.equal((await install(home, ['--package', pkg.archive])).status, 0);
  assert.equal(read(join(home, '.zprofile')), `eval "$(/opt/homebrew/bin/brew shellenv)"\n\n# Vibench\n${PATH_LINE}\n`);
  assert.equal(read(join(home, '.bash_profile')), `export A=1\n\n# Vibench\n${PATH_LINE}\n`);

  write(root, 'config.toml', 'version = 1\n');
  write(root, 'data/vibench.sqlite', '1');
  const before = statSync(join(root, 'config.toml')).mtimeMs;
  const again = await install(home, ['--package', pkg.archive]);
  assert.equal(again.status, 0, again.stderr);
  assert.equal(lines(join(home, '.zprofile'), PATH_LINE), 1);
  assert.equal(lines(join(home, '.bash_profile'), PATH_LINE), 1);
  assert.doesNotMatch(again.stdout, /\.zprofile/, 'nothing to say about a file it did not change');
  assert.equal(read(join(root, 'config.toml')), 'version = 1\n');
  assert.equal(statSync(join(root, 'config.toml')).mtimeMs, before);
  assert.equal(read(join(root, 'data/vibench.sqlite')), '1');
});

test('downloads the package and its release.json with curl', async (t) => {
  const pkgs = await packages(t, ['0.16.0-local.1']);
  const pkg = pkgs['0.16.0-local.1']!;
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(request.url!);
    const file = join(pkg.archive, '..', basename(request.url!));
    if (!existsSync(file)) return void response.writeHead(404).end();
    response.end(readFileSync(file));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/dl`;

  const { home, root } = account(t);
  const r = await install(home, ['--package', `${base}/${basename(pkg.archive)}`]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(requests.sort(), [`/dl/${basename(pkg.release)}`, `/dl/${basename(pkg.archive)}`].sort());
  assert.equal(readlinkSync(join(root, 'current')), 'versions/0.16.0-local.1');

  const other = account(t);
  const missing = await install(other.home, ['--package', `${base}/nothing.tar.gz`]);
  assert.notEqual(missing.status, 0);
  assert.ok(!existsSync(other.root), 'a failed download leaves nothing');
});

test('a package whose checksum is not the one in release.json installs nothing', async (t) => {
  const pkgs = await packages(t, ['0.16.0-local.1']);
  const pkg = pkgs['0.16.0-local.1']!;
  const release = JSON.parse(read(pkg.release)) as ReleaseManifest;
  const work = scratch(t);
  const wrong = join(work, 'wrong.release.json');
  writeFileSync(wrong, JSON.stringify({ ...release, sha256: '0'.repeat(64) }));
  const { home, root } = account(t);
  const r = await install(home, ['--package', pkg.archive, '--release', wrong]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /SHA-256 是 [0-9a-f]{64}，release\.json 说是 0{64}：/);
  assert.ok(!existsSync(join(root, 'current')));
  assert.ok(!existsSync(join(root, 'versions')) || readdirSync(join(root, 'versions')).length === 0);
  assert.ok(!existsSync(join(home, '.zprofile')));

  // A version that would leave versions/ is refused before anything is unpacked.
  const evil = join(work, 'evil.release.json');
  writeFileSync(evil, JSON.stringify({ ...release, version: '../../evil' }));
  const e = await install(home, ['--package', pkg.archive, '--release', evil]);
  assert.notEqual(e.status, 0);
  assert.match(e.stderr, /版本/);
  assert.ok(!existsSync(join(home, 'evil')));

  const newer = join(work, 'newer.release.json');
  writeFileSync(newer, JSON.stringify({ ...release, schema: 2 }));
  const s = await install(home, ['--package', pkg.archive, '--release', newer]);
  assert.equal(s.status, 1);
  assert.match(s.stderr, /格式版本是 2，这个安装脚本只认 1/);
});

test('without --package it says there is no default address yet; anything but macOS on Apple Silicon is refused', async (t) => {
  const { home, root } = account(t);
  const none = await install(home, []);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /--package/);
  assert.match(none.stderr, /默认/);

  const tools = scratch(t);
  write(tools, 'intel/uname', '#!/bin/sh\n[ "$1" = -m ] && echo x86_64 || echo Darwin\n', 0o755);
  write(tools, 'linux/uname', '#!/bin/sh\n[ "$1" = -m ] && echo aarch64 || echo Linux\n', 0o755);
  for (const kind of ['intel', 'linux']) {
    const r = await install(home, ['--package', '/nonexistent.tar.gz'], {
      PATH: `${join(tools, kind)}:${SYSTEM_PATH}`,
    });
    assert.notEqual(r.status, 0, kind);
    assert.match(r.stderr, /Apple Silicon/, kind);
  }
  assert.ok(!existsSync(root));
});

test('clears the quarantine flag a browser puts on a downloaded package', async (t) => {
  const pkgs = await packages(t, ['0.16.0-local.1']);
  const pkg = pkgs['0.16.0-local.1']!;
  execFileSync('xattr', ['-w', 'com.apple.quarantine', '0081;00000000;Safari;', pkg.archive]);
  const { home, root } = account(t);
  assert.equal((await install(home, ['--package', pkg.archive])).status, 0);
  const flagged = execFileSync('find', [root, '-xattrname', 'com.apple.quarantine'], { encoding: 'utf8' });
  assert.equal(flagged, '');
});

test('a host that has data only takes the package it runs: another version is for vibench upgrade', async (t) => {
  const pkgs = await packages(t, ['0.16.0-local.1', '0.16.0-local.2']);
  const { home, root } = account(t);
  assert.equal((await install(home, ['--package', pkgs['0.16.0-local.1']!.archive])).status, 0);

  // Before setup there is no data: installing another version just switches.
  assert.equal((await install(home, ['--package', pkgs['0.16.0-local.2']!.archive])).status, 0);
  assert.equal(readlinkSync(join(root, 'current')), 'versions/0.16.0-local.2');

  write(root, 'data/vibench.sqlite', '1');
  const r = await install(home, ['--package', pkgs['0.16.0-local.1']!.archive]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /已经装了 0\.16\.0-local\.2，并且有数据。换版本请用 vibench upgrade --from .+\.tar\.gz：/);
  assert.equal(readlinkSync(join(root, 'current')), 'versions/0.16.0-local.2');
  assert.equal(read(join(root, 'bin/vibench.version')), '0.16.0-local.2\n');
});

test('after an uninstall that kept the data, a package older than the database is refused', async (t) => {
  const pkgs = await packages(t, ['0.16.0-local.1']);
  const pkg = pkgs['0.16.0-local.1']!;
  const { home, root } = account(t);
  // The fake database says it has had 2 migrations; the package has 1.
  write(root, 'data/vibench.sqlite', '2');
  const r = await install(home, ['--package', pkg.archive]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /比.*库.*旧|older/);
  assert.ok(!existsSync(join(root, 'current')));

  write(root, 'data/vibench.sqlite', '1');
  const ok = await install(home, ['--package', pkg.archive]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(readlinkSync(join(root, 'current')), 'versions/0.16.0-local.1');
});

test('VIBENCH_HOME installs elsewhere and the PATH line names it', async (t) => {
  const pkgs = await packages(t, ['0.16.0-local.1']);
  const { home } = account(t);
  const elsewhere = join(home, 'other place');
  const r = await install(home, ['--package', pkgs['0.16.0-local.1']!.archive], { VIBENCH_HOME: elsewhere });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readlinkSync(join(elsewhere, 'current')), 'versions/0.16.0-local.1');
  assert.ok(!existsSync(join(home, '.vibench')));
  assert.equal(lines(join(home, '.zprofile'), `export PATH="${elsewhere}/bin:$PATH"`), 1);

  const relative = await install(home, ['--package', pkgs['0.16.0-local.1']!.archive], { VIBENCH_HOME: 'rel' });
  assert.notEqual(relative.status, 0);
  assert.match(relative.stderr, /VIBENCH_HOME/);
});
