// Compile and run with a synthetic grant only. Never edits a caller-supplied repository.
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strict as assert } from 'node:assert';
import { agentEnvironment } from '../src/agents/environment.ts';
import { ProjectSession } from '../src/companion-project.ts';

const { device, project } = JSON.parse(await Bun.stdin.text());
assert.match(device, /^[a-f0-9]{64}$/);
assert.match(project, /^[\w-]{1,128}$/);
const root = mkdtempSync(join(tmpdir(), 'companion-dispatch-'));
try {
  const repo = join(root, 'demo');
  mkdirSync(repo);
  const git = (...args: string[]) => {
    const proc = Bun.spawnSync(
      [
        'git',
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'user.name=test',
        '-c',
        'user.email=example@example.invalid',
        ...args,
      ],
      { cwd: repo, env: agentEnvironment({ GIT_CONFIG_GLOBAL: '/dev/null' }), stdout: 'ignore', stderr: 'ignore' },
    );
    assert.equal(proc.exitCode, 0);
  };
  git('init', '-b', 'main');
  writeFileSync(join(repo, 'sample.md'), 'initial\n');
  git('add', 'sample.md');
  git('commit', '-m', 'fixture');
  let grant = true;
  const open = () =>
    ProjectSession.open(repo, join(root, 'isolated'), device, project, ['sample.md'], Date.now() + 60000, () => grant);
  const owner = await open(),
    scope = owner.handle;
  assert.deepEqual(owner.inspect(scope).files, ['sample.md']);
  const preview = () => owner.preview(scope, 'sample.md', 'revised\n');
  const interrupted = preview(),
    stale = owner.approveOnMac(interrupted.id, interrupted.digest);
  owner.disconnect();
  assert.equal(owner.resume(device, scope.generation).thread, scope.thread);
  assert.throws(() => owner.apply(scope, stale));
  const p = preview();
  assert.equal(p.before, 'initial\n');
  const permit = owner.approveOnMac(p.id, p.digest);
  assert.match(owner.apply(scope, permit), /-initial\n\+revised/);
  assert.equal(owner.inspect(scope).changed, true);
  assert.equal(readFileSync(join(repo, 'sample.md'), 'utf8'), 'initial\n');
  assert(owner.rollbackOnMac());
  const replacement = await open();
  assert.throws(() => replacement.resume(device, scope.generation));
  grant = false;
  assert.throws(() => owner.resume(device, scope.generation));
  console.log('reviewed isolated diff and rollback');
} finally {
  rmSync(root, { recursive: true, force: true });
}
