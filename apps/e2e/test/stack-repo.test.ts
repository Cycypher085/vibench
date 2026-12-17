import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { Run } from '../src/run.ts';
import { Stack } from '../src/stack.ts';

// KI-114: the stack's dispatcher has a HOME of its own, so the user's global ignore rules (tmp/
// among them) do not reach the repositories it works in. The agents put scratch files in tmp/, and a
// merge stayed in To Merge because the checkout was never clean.

let root: string;
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** git as the dispatcher runs it: no global or system configuration, a HOME of its own. */
function git(cwd: string, ...args: string[]): string {
  const home = join(root, 'home');
  mkdirSync(home, { recursive: true });
  const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, '.config'), GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const result = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout;
}

it('new-repo 的仓库忽略 tmp/，它的 worktree 也忽略；第一个提交里仍只有 README.md', () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-stack-repo-')));
  const run = Object.assign(Object.create(Run.prototype), { root });
  const stack = Object.assign(Object.create(Stack.prototype), { run, log: () => {} });
  const repo: string = stack.newRepo('demo');

  mkdirSync(join(repo, 'tmp'));
  writeFileSync(join(repo, 'tmp', 'scratch.ts'), 'console.log(1);\n');
  expect(git(repo, 'status', '--porcelain')).toBe('');

  const worktree = join(root, 'worktree');
  git(repo, 'worktree', 'add', '-q', '-b', 'vibench/1', worktree);
  mkdirSync(join(worktree, 'tmp'));
  writeFileSync(join(worktree, 'tmp', 'notes.md'), '# notes\n');
  expect(git(worktree, 'status', '--porcelain')).toBe('');

  expect(git(repo, 'ls-files').split('\n').filter(Boolean)).toEqual(['README.md']);
  // Only tmp/ at the top: a tmp directory deeper in the project is the project's own.
  mkdirSync(join(repo, 'src', 'tmp'), { recursive: true });
  writeFileSync(join(repo, 'src', 'tmp', 'kept.ts'), 'export {};\n');
  expect(git(repo, 'status', '--porcelain')).toBe('?? src/\n');
});
