import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readCommits, summarizeCommits } from '../verified.ts';

function repo(t: { after: (fn: () => void) => void }) {
  // Outside the checkout: old tmp/ folders get archived to an exFAT disk, where macOS adds ._ files that `git add .` commits.
  const root = mkdtempSync(join(tmpdir(), 'vibench-verification-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q'); git('config', 'user.name', 'test'); git('config', 'user.email', 'test@example.invalid');
  writeFileSync(join(root, 'README.md'), 'base'); git('add', '.'); git('commit', '-qm', 'docs');
  return { root, git };
}
function run(root: string, extra: string[] = ['--changed']) {
  return spawnSync(process.execPath, [new URL('./fixtures/fake-run.ts', import.meta.url).pathname], {
    encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined, FAKE_PLAN: JSON.stringify({ command: 'unit', root, extra }), VIBENCH_TEST_QUIET: '', VIBENCH_TEST_VERBOSE: '' },
  });
}

test('changed script run prints R2 after results and a successful stamp; failure retains checklist without stamp', (t) => {
  const { root } = repo(t);
  mkdirSync(join(root, 'scripts/test'), { recursive: true });
  const file = join(root, 'scripts/test/example.test.ts');
  writeFileSync(file, "import { test } from 'node:test'; test('ok', () => {});");
  const passed = run(root);
  assert.equal(passed.status, 0, passed.stderr + passed.stdout);
  assert.match(passed.stdout, /R2.*未跟踪的源文件/);
  assert.ok(passed.stdout.indexOf('改动核对清单') > passed.stdout.indexOf('════'));
  assert.match(passed.stdout, /提交说明带上：Verified: unit/);
  writeFileSync(file, "import { test } from 'node:test'; test('fails', () => { throw Error('expected'); });");
  const failed = run(root);
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /R2/);
  assert.doesNotMatch(failed.stdout, /提交说明带上/);
});

test('docs-only runs no checks or stamp; invalid base warns without changing success', (t) => {
  const { root } = repo(t);
  writeFileSync(join(root, 'README.md'), 'changed');
  const docs = run(root);
  assert.equal(docs.status, 0);
  assert.doesNotMatch(docs.stdout, /核对清单|Verified:/);
  // Non-git root with injected cheap steps exercises the advisory failure boundary directly.
  const script = new URL('../test-run.ts', import.meta.url).href;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { printChecklist } from ${JSON.stringify(script)}; printChecklist(${JSON.stringify(root)}, 'bad-base', console.log);`], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim().split('\n').length, 1);
  assert.match(result.stdout, /清单提示不可用/);
});

test('real git history: root docs exempt, body examples ignored, trailers and revision ranges honored', (t) => {
  const { root, git } = repo(t);
  writeFileSync(join(root, 'code.ts'), 'one'); git('add', '.');
  git('commit', '-qm', 'body example\n\nVerified: unit\n\nThis is not a trailer.');
  const missing = git('rev-parse', 'HEAD');
  writeFileSync(join(root, 'code.ts'), 'two'); git('add', '.');
  git('commit', '-qm', 'verified\n\nVerified: unit, manual');
  const result = summarizeCommits(readCommits(root));
  assert.deepEqual(result.missing.map((c) => c.hash), [missing]);
  assert.equal(result.eligible, 2);
  assert.equal(result.counts.unit, 1);
  assert.equal(readCommits(root, 'HEAD~1..HEAD').length, 1);
});
