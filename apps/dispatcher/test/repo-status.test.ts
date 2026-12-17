import { afterAll, expect, it } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { repoStatus } from '../src/commands/repo.ts';
const root = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-repo-status-')));
afterAll(() => rmSync(root, { recursive: true, force: true }));
function git(path: string, ...args: string[]) {
  const p = Bun.spawnSync(['git', ...args], { cwd: path });
  if (p.exitCode) throw new Error(p.stderr.toString());
  return p.stdout.toString().trim();
}
const source = join(root, 'source');
mkdirSync(source);
git(source, 'init', '-b', 'main');
git(source, 'config', 'user.name', 'Test');
git(source, 'config', 'user.email', 'test@example.test');
writeFileSync(join(source, 'file'), 'hello');
git(source, 'add', '.');
git(source, 'commit', '-m', 'initial');
it('reads status including dirty paths and an optional delivery branch without changing the source', async () => {
  const head = git(source, 'rev-parse', 'HEAD');
  expect(await repoStatus({ path: source, branch: 'vibench/missing' })).toEqual({
    currentBranch: 'main',
    head,
    dirty: 0,
    branchHead: null,
  });
  git(source, 'branch', 'vibench/test');
  writeFileSync(join(source, 'untracked'), 'dirty');
  const result = await repoStatus({ path: source, branch: 'vibench/test' });
  expect(result.dirty).toBe(1);
  expect(result.branchHead?.commit).toBe(head);
  rmSync(join(source, 'untracked'));
});
