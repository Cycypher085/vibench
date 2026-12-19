import { worktreeCreate } from '../src/commands/worktree.ts';
import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fsRead } from '../src/commands/fs.ts';
import { repoChanges, repoStatus, repoValidate } from '../src/commands/repo.ts';
import { CommandError } from '../src/errors.ts';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-cmd-')));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function git(cwd: string, ...args: string[]) {
  const proc = Bun.spawnSync(['git', ...args], { cwd, stderr: 'pipe' });
  if (proc.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${proc.stderr}`);
  return proc.stdout.toString().trim();
}

function makeRepo(name: string, branch = 'main') {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', branch);
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'user.name', 'test');
  writeFileSync(join(dir, 'README.md'), '# demo\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'init');
  return dir;
}

async function rejection(promise: Promise<unknown>): Promise<CommandError> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  if (!(error instanceof CommandError)) throw new Error(`expected a CommandError, got ${error}`);
  return error;
}

describe('repo.validate', () => {
  it('返回仓库根目录和当前分支', async () => {
    const repo = makeRepo('validate-ok', 'trunk');
    expect(await repoValidate({ path: repo })).toEqual({ dir: repo, gitRoot: repo, currentBranch: 'trunk' });
  });

  it('给的是仓库里的子目录时返回仓库根目录', async () => {
    const repo = makeRepo('validate-sub');
    mkdirSync(join(repo, 'src'));
    expect(await repoValidate({ path: join(repo, 'src') })).toMatchObject({ dir: join(repo, 'src'), gitRoot: repo });
  });

  it('返回的路径解析了符号链接', async () => {
    const repo = makeRepo('validate-real');
    const link = join(root, 'validate-link');
    symlinkSync(repo, link);
    expect(await repoValidate({ path: link })).toMatchObject({ dir: repo, gitRoot: repo });
  });

  it('HEAD 处于 detached 状态时当前分支为 null', async () => {
    const repo = makeRepo('validate-detached');
    git(repo, 'checkout', '-q', '--detach');
    expect((await repoValidate({ path: repo })).currentBranch).toBeNull();
  });

  it('路径不存在时返回 path_not_found', async () => {
    expect((await rejection(repoValidate({ path: join(root, 'missing') }))).code).toBe('path_not_found');
  });

  it('普通目录可验证，状态和变更仍要求 git', async () => {
    const dir = join(root, 'plain');
    mkdirSync(dir);
    expect(await repoValidate({ path: dir })).toEqual({ dir, gitRoot: null, currentBranch: null });
    expect((await rejection(repoStatus({ path: dir }))).code).toBe('not_a_git_repo');
    const create = worktreeCreate({ repoPath: dir, mode: 'new', branch: 'topic' }, join(root, 'worktrees'));
    expect((await rejection(create)).code).toBe('not_a_git_repo');
    const changes = repoChanges({
      path: dir,
      since: '2026-01-01T00:00:00Z',
      until: '2026-01-02T00:00:00Z',
      maxCommits: 1,
      maxFiles: 1,
    });
    expect((await rejection(changes)).code).toBe('not_a_git_repo');
  });
});

describe('repo.changes', () => {
  it('limits HEAD history by committer time and counts omitted commits and paths', async () => {
    const path = makeRepo('changes');
    for (const minute of ['01', '02', '03', '04', '05']) {
      for (const file of ['a\nfile.ts', '文档.md']) writeFileSync(join(path, file), minute);
      git(path, 'add', '.');
      const date = '2030-01-01T12:' + minute + ':00Z';
      const result = Bun.spawnSync(['git', 'commit', '-qm', minute], {
        cwd: path,
        env: { ...process.env, GIT_COMMITTER_DATE: date },
      });
      expect(result.exitCode).toBe(0);
    }
    mkdirSync(join(path, 'notes'));
    for (const file of ['a', 'b', 'c']) writeFileSync(join(path, 'notes', file), '');
    const facts = await repoChanges({
      path,
      since: '2030-01-01T12:02:00Z',
      until: '2030-01-01T12:04:00Z',
      maxCommits: 1,
      maxFiles: 1,
    });
    expect(facts).toEqual({
      commits: [
        {
          commit: git(path, 'rev-parse', 'HEAD~1'),
          subject: '04',
          committedAt: '2030-01-01T12:04:00.000Z',
          files: [{ status: 'M', path: 'a\nfile.ts' }],
          moreFiles: 1,
        },
      ],
      moreCommits: 2,
      uncommitted: [{ status: '??', path: 'notes/a' }],
      moreUncommitted: 2,
    });
  });
});

describe('fs.read', () => {
  it('返回内容、大小、修改时间', async () => {
    const file = join(root, 'plan.md');
    writeFileSync(file, '# Plan\n\n1. 加登录接口\n');
    utimesSync(file, new Date('2026-09-28T10:15:30.123Z'), new Date('2026-09-28T10:15:30.123Z'));
    expect(await fsRead({ path: file })).toEqual({
      path: file,
      content: '# Plan\n\n1. 加登录接口\n',
      size: Buffer.byteLength('# Plan\n\n1. 加登录接口\n'),
      truncated: false,
      modifiedAt: '2026-09-28T10:15:30.123Z',
    });
  });

  it('可以读项目目录之外的文件', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'vibench-outside-'));
    writeFileSync(join(outside, 'x.md'), 'x');
    expect((await fsRead({ path: join(outside, 'x.md') })).content).toBe('x');
    rmSync(outside, { recursive: true });
  });

  it('超过 maxBytes 的部分截掉并标记 truncated，size 仍是整个文件的大小', async () => {
    const file = join(root, 'big.txt');
    writeFileSync(file, 'abcdefghij');
    expect(await fsRead({ path: file, maxBytes: 4 })).toMatchObject({ content: 'abcd', size: 10, truncated: true });
  });

  it('默认最多读 1 MiB', async () => {
    const file = join(root, 'huge.txt');
    writeFileSync(file, 'a'.repeat(1024 * 1024 + 10));
    const result = await fsRead({ path: file });
    expect(result.content.length).toBe(1024 * 1024);
    expect(result.truncated).toBe(true);
  });

  it('截断不会切开一个多字节字符', async () => {
    const file = join(root, 'utf8.txt');
    writeFileSync(file, '登录接口');
    const result = await fsRead({ path: file, maxBytes: 7 });
    expect(result.content).toBe('登录');
    expect(result.truncated).toBe(true);
  });

  it('文件不存在时返回 path_not_found', async () => {
    expect((await rejection(fsRead({ path: join(root, 'nope.md') }))).code).toBe('path_not_found');
  });

  it('路径是目录时返回 not_a_file', async () => {
    expect((await rejection(fsRead({ path: root }))).code).toBe('not_a_file');
  });
});
