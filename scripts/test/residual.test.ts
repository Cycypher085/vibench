import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { classifyLine, scanTerminology } from '../residual.ts';

test('仓库里的术语每一处都有对应的保留理由', () => {
  const { unknown } = scanTerminology(new URL('../..', import.meta.url));
  assert.equal(unknown.length, 0, unknown.join('\n'));
});

const mixed = 'pending_acceptance / Agent 验收';

test('同一行里的用户状态只豁免对应片段，后面的旧词仍然报错', () => {
  assert.equal(classifyLine('AGENTS.md', mixed).unknown, true);
  assert.equal(classifyLine('AGENTS.md', 'pending_acceptance').unknown, false);
});

test('只改文档也会检查，新文件在暂存前就报出路径和行号，历史记录、设计讨论记录和一次性实验除外', t => {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-terms-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.org',
    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'base', '--allow-empty'], { cwd: dir });

  mkdirSync(join(dir, 'kb/plans'), { recursive: true });
  writeFileSync(join(dir, 'kb/plans/history.md'), mixed);
  mkdirSync(join(dir, 'kb/docs/coordinator'), { recursive: true });
  writeFileSync(join(dir, 'kb/docs/coordinator/brainstorm-1.md'), mixed);
  mkdirSync(join(dir, 'experiments/x'), { recursive: true });
  writeFileSync(join(dir, 'experiments/x/out.log'), mixed);
  const fixture = fileURLToPath(new URL('./fixtures/fake-run.ts', import.meta.url));
  const check = () => spawnSync(process.execPath, [fixture], {
    encoding: 'utf8',
    env: { ...process.env, FAKE_PLAN: JSON.stringify({ root: dir, command: 'unit', extra: ['--changed'] }) },
  });
  const historical = check();
  assert.equal(historical.status, 0, historical.stderr);
  writeFileSync(join(dir, 'kb/docs/coordinator/prd.md'), mixed);
  const design = check();
  assert.equal(design.status, 1, design.stdout + design.stderr);
  assert.match(design.stderr, /kb\/docs\/coordinator\/prd\.md:1/);
  writeFileSync(join(dir, 'CURRENT.md'), '新增说明\n' + mixed);
  const current = check();
  assert.equal(current.status, 1, current.stdout + current.stderr);
  assert.match(current.stderr, /CURRENT\.md:2/);
});
