import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { candidateProblems, changes, publish, withdraw, notesFor, checkPolicy, type State } from '../release/stable.ts';
import {
  archiveName,
  releaseFileFor,
  sha256File,
  type BuildManifest,
  type ReleaseManifest,
} from '../release/manifest.ts';

test('require the sandbox response to match this exact build before going public', () => {
  assert.throws(() => checkPolicy('Content-Security-Policy: old', 'new'));
  assert.throws(() => checkPolicy('Content-Security-Policy: new\r\nContent-Security-Policy: old', 'new'));
  checkPolicy('HTTP/2 200\r\ncontent-security-policy: new\r\n', 'new');
});
const build: BuildManifest = {
  schema: 1,
  platform: 'darwin-arm64',
  builtAt: '2026-12-18',
  build: 'a'.repeat(40),
  contentId: 'b'.repeat(64),
  signing: { identity: 'test', teamId: 'TESTTEAM01' },
  files: { 'app/Vibench.app/Contents/Info.plist': 'c'.repeat(64) },
  apiVersion: 2,
  tunnelVersion: 1,
  protocolVersion: 10,
  migrations: 9,
};
test('promotion checks the actual tar against the live package', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'stable-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'tar');
  writeFileSync(path, 'a');
  const release = { ...build, size: 1, sha256: sha256File(path) } as unknown as ReleaseManifest;
  assert.deepEqual(candidateProblems(path, release, build, build), []);
  for (const patch of [{ contentId: 'x' }, { signing: null }, { testOnly: true as const }, { files: {} }])
    assert.ok(candidateProblems(path, release, { ...build, ...patch }, build).length);
  writeFileSync(path, 'b');
  assert.match(candidateProblems(path, release, build, build).join(), /SHA-256/);
});
test('every incompatible change blocks hotfixes', () => {
  for (const key of ['apiVersion', 'tunnelVersion', 'protocolVersion', 'migrations']) {
    const next = { ...build, [key]: 99 };
    assert.throws(() => changes(next, build, true), new RegExp(key));
    assert.match(changes(next, build, false), new RegExp(key));
  }
  assert.throws(() => changes(build, undefined, true));
});
test('notes end at the next version and match literal dots', () => {
  assert.equal(notesFor('## 1x0x0\nwrong\n## 1.0.0\n\n- hello\n## 0.9.0\nold', '1.0.0'), '- hello');
  assert.throws(() => notesFor('## 1x0x0\nwrong', '1.0.0'));
});
const order = [
  'verify',
  'checks',
  'web',
  'rehearse',
  'accept',
  'draft',
  'upload',
  'digests',
  'public',
  'deploy',
  'external',
] as const;
for (const failure of order)
  test('resume after ' + failure, async () => {
    const seen: string[] = [];
    let fail = true;
    let saved: State = {};
    const run = () =>
      publish(
        structuredClone(saved),
        (s) => {
          saved = structuredClone(s);
        },
        async (step) => {
          seen.push(step);
          if (fail && step === failure) throw Error('interrupted');
        },
      );
    await assert.rejects(run(), /interrupted/);
    assert.deepEqual(seen, order.slice(0, order.indexOf(failure) + 1));
    fail = false;
    seen.length = 0;
    await run();
    assert.equal(seen.at(-1), 'external');
    if (order.indexOf(failure) > 5) assert.ok(!seen.includes('accept'));
    if (failure === 'external') assert.ok(!seen.includes('deploy'));
  });
test('withdraw only current and restore its predecessor before marking prerelease', () => {
  const calls: string[] = [];
  const run = (versions: string[]) =>
    withdraw(
      '1.1.0',
      versions,
      (v) => calls.push('rollback ' + v),
      (v) => calls.push('hide ' + v),
    );
  assert.throws(() => run(['1.1.0']));
  assert.throws(() => run(['1.2.0', '1.1.0']));
  run(['1.1.0', '1.0.0']);
  assert.deepEqual(calls, ['rollback 1.0.0', 'hide 1.1.0']);
});

test('CLI rehearses live bytes and resumes a partial draft only after approval and matching CSP', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'release-cli-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const dir = join(cwd, 'tmp/release/1.0.0');
  const home = join(cwd, '.vibench');
  for (const d of ['tmp/deploy-all', 'tmp/releases/vibench', '.vibench/current', '.vibench/bin', 'web'])
    mkdirSync(join(cwd, d), { recursive: true });
  const version = '1.0.0-local.1';
  writeFileSync(join(cwd, 'CHANGELOG.md'), '## 1.0.0\n- 一行说明');
  writeFileSync(
    join(cwd, 'tmp/deploy-all/aaaaaaaaa.log.test'),
    '构建前检查：pnpm test:hosted\nVerified: hosted\narchiving ' + build.build,
  );
  writeFileSync(join(home, 'current/build.json'), JSON.stringify(build));
  const tar = join(cwd, 'tmp/releases/vibench', archiveName(version));
  execFileSync('tar', ['-czf', tar, '-C', join(home, 'current'), 'build.json']);
  writeFileSync(
    releaseFileFor(tar),
    JSON.stringify({
      schema: 1,
      version,
      channel: 'local',
      build: build.build,
      contentId: build.contentId,
      archive: archiveName(version),
      createdAt: build.builtAt,
      sha256: sha256File(tar),
      size: readFileSync(tar).length,
    }),
  );
  const script =
    '#!/bin/sh\nmkdir -p "$VIBENCH_HOME/current"\ncp .vibench/current/build.json "$VIBENCH_HOME/current/"\n';
  writeFileSync(join(cwd, 'installer'), script);
  function tool(name: string, body: string) {
    writeFileSync(join(cwd, name), '#!/bin/sh\nset -eu\n' + body, { mode: 0o755 });
  }
  tool('.vibench/bin/vibench', "echo '" + JSON.stringify({ home, version, build: build.build }) + "'");
  tool('git', 'cat installer');
  tool(
    'curl',
    `case "$*" in
 *redirect_url*) echo https://app.vibench.dev/install.sh;;
 *frame.html*) echo "content-security-policy: $(cat policy)";;
 *release.json*) cat tmp/release/1.0.0/release.json;;
 *) for last do :; done; cp installer "$last";;
 esac`,
  );
  tool(
    'gh',
    `case "$*" in
 auth*) ;;
 repo*) echo PUBLIC;;
 *commits*) echo aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa;;
 *matching-refs*) echo '[]';;
 api*) if test -e draft; then jq -cs '[.]' draft; else echo '[]'; fi;;
 'release create'*) echo '{"tag_name":"v1.0.0","draft":true,"target_commitish":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","assets":[]}' >draft;;
 'release upload'*) if test -e fail && test "$(basename "$4")" = release.json; then exit 1; fi
 jq --arg name "$(basename "$4")" --arg digest "sha256:$(shasum -a 256 "$4" | cut -d' ' -f1)" '.assets += [{$name,$digest}]' draft >next; mv next draft;;
 'release edit'*) jq '.draft=false' draft >next; mv next draft;;
 *) exit 1;;
 esac`,
  );
  tool(
    'pnpm',
    `case "$*" in
 *'release verify'*) ;;
 *'hosted build'*)
 cd tmp/release/1.0.0
 jq '{build,apiVersion,tunnelVersion,sandboxCsp:"new",files:{"release.json":$r,"install.sh":$s}}' --arg r "$(shasum -a 256 release.json|cut -d' ' -f1)" --arg s "$(shasum -a 256 install.sh|cut -d' ' -f1)" release.json >../../../web/build.json
 cd ../../..; tar -cf web.tar -C web .
 echo "{\\"archive\\":\\"web.tar\\",\\"sha256\\":\\"$(shasum -a 256 web.tar|cut -d' ' -f1)\\"}";;
 *--local-target*) ;;
 *'hosted deploy'*) touch switched;;
 *) exit 1;;
 esac`,
  );
  const run = (...flags: string[]) =>
    spawnSync(process.execPath, [resolve('deploy/release/cli.ts'), 'stable', '1.0.0', '--yes', ...flags], {
      cwd,
      encoding: 'utf8',
      env: { HOME: cwd, PATH: cwd + ':' + process.env.PATH },
    });
  const installed = join(home, 'current/release.json');
  const source = readFileSync(releaseFileFor(tar), 'utf8');
  writeFileSync(installed, source.replace(sha256File(tar), '0'.repeat(64)));
  assert.match(run('--dry-run').stderr, /live.*SHA-256/);
  writeFileSync(installed, source);
  const dry = run('--dry-run');
  assert.equal(dry.status, 0, dry.stderr);
  assert.ok(!existsSync(dir));
  assert.match(run().stderr, /不能跳过表一/);
  assert.ok(!existsSync(join(cwd, 'draft')));
  assert.equal(sha256File(join(dir, archiveName('1.0.0'))), sha256File(tar));
  const path = join(dir, 'state.json');
  const state = () => JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(state().done, 'rehearse');
  writeFileSync(path, JSON.stringify({ ...state(), done: 'accept' }));
  writeFileSync(join(cwd, 'fail'), '');
  assert.notEqual(run().status, 0);
  assert.equal(state().done, 'draft');
  rmSync(join(cwd, 'fail'));
  writeFileSync(join(cwd, 'policy'), 'old');
  assert.match(run().stderr, /CSP/);
  assert.equal(state().done, 'digests');
  assert.ok(!existsSync(join(cwd, 'switched')));
  writeFileSync(join(cwd, 'policy'), 'new');
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.ok(existsSync(join(cwd, 'switched')));
  assert.equal(state().done, 'external');
});
