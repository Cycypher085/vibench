import { test, expect } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { ProjectSession } from '../src/companion-project.ts';
test('only a fresh Mac review can apply one bounded change inside an isolated worktree', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'project-lab-'));
  try {
    const repo = join(dir, 'repo'),
      root = join(dir, 'trees');
    mkdirSync(repo);
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        [
          '-c',
          'core.hooksPath=/dev/null',
          '-c',
          'commit.gpgsign=false',
          '-c',
          'user.name=fixture',
          '-c',
          'user.email=fixture@example.invalid',
          ...args,
        ],
        { cwd: repo, stdio: 'ignore' },
      );
    git('init', '-b', 'main');
    writeFileSync(join(repo, 'sample.md'), 'before\n');
    git('add', 'sample.md');
    git('commit', '-m', 'initial');
    let access = true,
      now = 100;
    const device = 'a'.repeat(64);
    const open = () =>
      ProjectSession.open(
        repo,
        root,
        device,
        'p',
        ['sample.md'],
        200000,
        () => access,
        () => now,
      );
    const owner = await open(),
      s = owner.handle;
    expect(owner.inspect(s)).toEqual({
      thread: s.thread,
      project: s.project,
      generation: s.generation,
      branch: 'review/' + s.thread,
      files: ['sample.md'],
      changed: false,
    });
    const plan = () => owner.preview(s, 'sample.md', 'after\n');
    expect(() => owner.preview(s, '../sample.md', 'x')).toThrow();
    expect(() => owner.preview({ ...s, thread: 'elsewhere' }, 'sample.md', 'x')).toThrow();
    expect(() => owner.apply(s, 'forged')).toThrow();
    const first = plan();
    expect(() => owner.approveOnMac(first.id, 'altered')).toThrow();
    const old = owner.approveOnMac(first.id, first.digest);
    expect(() => owner.approveOnMac(first.id, first.digest)).toThrow();
    owner.disconnect();
    expect(() => owner.apply(s, old)).toThrow();
    const expired = plan(),
      stale = owner.approveOnMac(expired.id, expired.digest);
    now += 61000;
    expect(() => owner.apply(s, stale)).toThrow();
    const approved = plan(),
      ticket = owner.approveOnMac(approved.id, approved.digest);
    expect(owner.apply(s, ticket)).toContain('-before\n+after');
    expect(() => owner.apply(s, ticket)).toThrow();
    expect(readFileSync(join(repo, 'sample.md'), 'utf8')).toBe('before\n');
    expect(owner.rollbackOnMac()).toBe(true);
    expect(owner.resume(device, s.generation).thread).toBe(s.thread);
    const revoked = plan(),
      token = owner.approveOnMac(revoked.id, revoked.digest);
    access = false;
    expect(() => owner.apply(s, token)).toThrow();
    access = true;
    expect(() => owner.apply(s, token)).toThrow();
    const replacement = await open();
    expect(() => replacement.resume(device, s.generation)).toThrow();
    expect(() => owner.resume(device, s.generation)).toThrow();
    owner.revoke();
    expect(() => owner.resume(device, s.generation)).toThrow();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
