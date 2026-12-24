import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { candidateProblems, changes, notesFor } from '../release/candidate.ts';
import { checkPolicy } from '../release/app-site.ts';
import { deviceFiles, parseDevices } from '../release/devices.ts';
import { publish, withdraw, type State } from '../release/stable.ts';
import { archiveName, releaseFileFor, sha256File, type ReleaseManifest } from '../release/manifest.ts';
import { fixtureBuild, liveRelease, releaseCli } from './live-release-fixture.ts';

test('require the sandbox response to match this exact build before going public', () => {
  assert.throws(() => checkPolicy('Content-Security-Policy: old', 'new'));
  assert.throws(() => checkPolicy('Content-Security-Policy: new\r\nContent-Security-Policy: old', 'new'));
  checkPolicy('HTTP/2 200\r\ncontent-security-policy: new\r\n', 'new');
});
test('promotion checks the actual tar against the live package', (t) => {
  const build = fixtureBuild;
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
  const build = fixtureBuild;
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
  const f = liveRelease(t);
  const { cwd, dir, home, git, point, script, hidden, rules, root, tree, trailer, snapshot, build, target, tar, env } = f;
  const { version } = f;
  const devices = parseDevices(readFileSync(join(home, 'current/devices.json'), 'utf8'));
  const run = (...flags: string[]) =>
    spawnSync(process.execPath, [releaseCli, 'stable', '1.0.0', '--yes', ...flags], { cwd, encoding: 'utf8', env });
  const installed = join(home, 'current/release.json');
  // The same number of exclusions, but a product input substituted for a document.
  writeFileSync(join(cwd, rules), readFileSync(join(cwd, rules), 'utf8').replace(hidden, 'deploy/release/install.sh'));
  git('commit', '-qam', 'hide code');
  const badRules = run('--dry-run', '--ref', 'HEAD');
  assert.match(badRules.stderr, /排除范围/);
  const source = readFileSync(releaseFileFor(tar), 'utf8');
  writeFileSync(installed, source.replace(sha256File(tar), '0'.repeat(64)));
  assert.match(run('--dry-run').stderr, /live.*SHA-256/);
  writeFileSync(installed, source);
  for (const [bad, reason] of [
    [root, /Snapshot-Of/],
    [snapshot(trailer, 'HEAD^{tree}'), /文件树/],
    [snapshot(trailer + '\n' + trailer), /Snapshot-Of/],
    [snapshot(trailer, tree, target), /Snapshot-Of/],
    [snapshot(trailer, tree, build.build), /公开历史/],
  ] as const) {
    point(bad);
    const failed = run('--dry-run');
    assert.notEqual(failed.status, 0);
    assert.match(failed.stderr, reason);
  }
  point(target);
  const [program] = deviceFiles(devices, version).map((name) => join(cwd, 'tmp/releases/vibench', name));
  const bytes = readFileSync(program);
  rmSync(program);
  assert.match(run('--dry-run').stderr, /设备程序.*vibench-dispatcher-1\.0\.0-local\.1-darwin-x64/);
  writeFileSync(program, bytes);
  const dry = run('--dry-run');
  assert.equal(dry.status, 0, dry.stderr);
  assert.ok(dry.stdout.includes(target) && dry.stdout.includes(tree));
  assert.match(dry.stdout, /^设备程序 darwin-x64、linux-x64、linux-arm64$/m);
  assert.ok(!existsSync(dir));
  assert.match(run().stderr, /不能跳过表一/);
  assert.ok(!existsSync(join(cwd, 'draft')));
  assert.equal(sha256File(join(dir, archiveName('1.0.0'))), sha256File(tar));
  // Promoted like the package: under the stable version's names, not one byte changed.
  const promoted = deviceFiles(devices, '1.0.0');
  assert.equal(promoted.length, 6);
  for (const [index, name] of deviceFiles(devices, version).entries())
    assert.deepEqual(readFileSync(join(dir, promoted[index])), readFileSync(join(cwd, 'tmp/releases/vibench', name)));
  const path = join(dir, 'state.json');
  const state = () => JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(state().done, 'rehearse');
  assert.equal(JSON.parse(readFileSync(join(dir, 'release.json'), 'utf8')).build, build.build);
  for (const id of [build.build, tree, target, sha256File(tar)]) assert.ok(state().source.includes(id));
  point(snapshot('replacement\n\n' + trailer));
  assert.match(run().stderr, /断点/);
  point(snapshot('next\n\nSnapshot-Of: ' + root, tree, target));
  writeFileSync(path, JSON.stringify({ ...state(), done: 'accept' }));
  writeFileSync(join(cwd, 'fail'), '');
  const partial = run();
  assert.notEqual(partial.status, 0);
  assert.equal(state().done, 'draft', partial.stderr);
  rmSync(join(cwd, 'fail'));
  const draft = join(cwd, 'draft');
  const saved = readFileSync(draft, 'utf8');
  writeFileSync(draft, saved.replace(target, build.build));
  assert.match(run().stderr, /不能覆盖已有 Release/);
  assert.equal(state().done, 'draft');
  writeFileSync(draft, saved);
  writeFileSync(join(cwd, 'policy'), 'old');
  assert.match(run().stderr, /CSP/);
  assert.equal(state().done, 'digests');
  assert.ok(!existsSync(join(cwd, 'switched')));
  writeFileSync(join(cwd, 'policy'), 'new');
  writeFileSync(join(cwd, 'wrong-tag'), '');
  assert.match(run().stderr, /公开标签/);
  assert.ok(!existsSync(join(cwd, 'switched')));
  rmSync(join(cwd, 'wrong-tag'));
  const reply = (body: string, type: string, url = 'https://app.vibench.dev/install.sh', code = 200) => {
    writeFileSync(join(cwd, 'response'), body);
    writeFileSync(join(cwd, 'metadata'), [code, url, type].join('\n'));
  };
  const plain = 'text/plain; charset=utf-8';
  for (const [body, type, url, code, reason] of [
    [script, plain, 'https://vibench.dev/install.sh', 200, /跳转/],
    [script, plain, undefined, 404, /404/],
    ['<!doctype html>', 'text/html; charset=UTF-8', undefined, 200, /Content-Type/],
    [script, 'TeXt/HtMl; charset=UTF-8', undefined, 200, /Content-Type/],
    [script, 'application/xhtml+xml', undefined, 200, /Content-Type/],
    [script, '', undefined, 200, /Content-Type/],
    [script.slice(10), plain, undefined, 200, /shebang/],
    ['#!/bin/sh\necho hello', plain, undefined, 200, /下载地址/],
    [script + '# changed', plain, undefined, 200, /SHA-256/],
  ] as const) {
    reply(body, type, url, code);
    const stopped = run();
    assert.notEqual(stopped.status, 0);
    assert.match(stopped.stderr, reason);
    assert.equal(state().done, 'deploy');
    assert.equal(readFileSync(join(cwd, 'runs'), 'utf8'), 'installed\n');
  }
  assert.ok(!existsSync(join(cwd, 'early')));
  reply(script, plain);
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(cwd, 'switched'), 'utf8'), 'switched\n');
  assert.equal(readFileSync(join(cwd, 'runs'), 'utf8'), 'installed\ninstalled\n');
  assert.equal(state().done, 'external');
  const published = JSON.parse(readFileSync(draft, 'utf8')).assets.map((asset: { name: string }) => asset.name);
  assert.deepEqual(published.sort(), ['SHA256SUMS', 'install.sh', 'release.json', archiveName('1.0.0'), ...promoted].sort());
});
