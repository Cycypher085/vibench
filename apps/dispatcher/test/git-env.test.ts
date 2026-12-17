// git, run by the dispatcher, starts code that lives in the repository: the core.fsmonitor command
// on every git status, the hooks on git worktree add. The Agent can write all of
// these, so git gets agentEnvironment() as well: none of the dispatcher's own VIBENCH_ variables,
// everything else git and ssh need.
import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-git-env-')));
afterAll(() => rmSync(root, { recursive: true, force: true }));

// Variables git and ssh need, which still have to get through. Made up for the test: the throwaway
// HOME and the empty global config also keep the user's own git configuration out.
const kept = {
  HOME: join(root, 'home'),
  SSH_AUTH_SOCK: join(root, 'agent.sock'),
  GIT_CONFIG_GLOBAL: join(root, 'gitconfig'),
};
mkdirSync(kept.HOME);
writeFileSync(kept.GIT_CONFIG_GLOBAL, '');

/**
 * The dispatcher's environment: what dev, stack and e2e hand it (the token is the server's
 * dispatcherSecret there), and what a dispatcher started inside a Vibench session inherits.
 */
const dispatcherEnv = {
  ...process.env,
  ...kept,
  VIBENCH_SERVER_URL: 'http://127.0.0.1:4620',
  VIBENCH_DISPATCHER_TOKEN: 'dispatcher-secret-of-the-server',
  VIBENCH_SESSION: 'ses_outer',
  VIBENCH_SESSION_AUTH: 'credential-of-the-outer-session',
};

/** Runs the dispatcher's command in a process that starts with dispatcherEnv (support/git-command.ts). */
async function dispatcherCommand(name: string, ...args: unknown[]) {
  const proc = Bun.spawn(
    [process.execPath, join(import.meta.dir, 'support/git-command.ts'), name, JSON.stringify(args)],
    { env: dispatcherEnv, stdout: 'pipe', stderr: 'pipe' },
  );
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code) throw new Error(`${name} failed: ${stderr}`);
  return JSON.parse(stdout);
}

let dirs = 0;
function tempDir() {
  const dir = join(root, `case-${++dirs}`);
  mkdirSync(dir);
  return dir;
}

function git(cwd: string, ...args: string[]) {
  const proc = Bun.spawnSync(['git', ...args], { cwd, env: { ...process.env, ...kept }, stderr: 'pipe' });
  if (proc.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${proc.stderr}`);
  return proc.stdout.toString().trim();
}

function makeRepo(dir: string) {
  const repo = join(dir, 'repo');
  mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'config', 'user.email', 'test@example.com');
  git(repo, 'config', 'user.name', 'test');
  writeFileSync(join(repo, 'README.md'), '# demo\n');
  git(repo, 'add', 'README.md');
  git(repo, 'commit', '-q', '-m', 'init');
  return repo;
}

/**
 * A script that writes down the VIBENCH_ names it sees (names only: a failed assertion prints
 * them) and the variables git needs, then runs `then`.
 */
function recorder(path: string, record: string, then = 'exit 0') {
  const script = [
    '#!/bin/sh',
    `{ env | sed -n 's/^\\(VIBENCH_[A-Z_]*\\)=.*/VIBENCH \\1/p'`,
    `  printf 'HOME=%s\\nPATH=%s\\nSSH_AUTH_SOCK=%s\\nGIT_CONFIG_GLOBAL=%s\\n' "$HOME" "$PATH" "$SSH_AUTH_SOCK" "$GIT_CONFIG_GLOBAL"`,
    `} > '${record}'`,
    then,
    '',
  ];
  writeFileSync(path, script.join('\n'), { mode: 0o755 });
}

/** What the recorder wrote down; fails when it never ran. */
function expectGitEnvironment(record: string): void {
  const lines = readFileSync(record, 'utf8').trim().split('\n');
  const vibench = lines.filter((line) => line.startsWith('VIBENCH ')).map((line) => line.slice(8));
  const vars = Object.fromEntries(
    lines
      .filter((line) => !line.startsWith('VIBENCH '))
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  );
  expect(vibench).toEqual([]);
  expect(vars.HOME).toBe(kept.HOME);
  // git puts its own exec-path in front for the code it runs.
  expect(vars.PATH).toContain(process.env.PATH!);
  expect(vars.SSH_AUTH_SOCK).toBe(kept.SSH_AUTH_SOCK);
  expect(vars.GIT_CONFIG_GLOBAL).toBe(kept.GIT_CONFIG_GLOBAL);
}

test('worktree.status: the core.fsmonitor command git status runs has none of them', async () => {
  const dir = tempDir();
  const repo = makeRepo(dir);
  const record = join(dir, 'fsmonitor.env');
  // Exits 1: git then scans the worktree itself, and the status is the same.
  recorder(join(dir, 'fsmonitor'), record, 'exit 1');
  // In the repository's .git/config, which its worktrees share.
  git(repo, 'config', 'core.fsmonitor', join(dir, 'fsmonitor'));
  const created = await dispatcherCommand(
    'worktreeCreate',
    { repoPath: repo, branch: 'vibench/iss_env', mode: 'new' },
    join(dir, 'wt'),
  );
  rmSync(record, { force: true });
  const status = await dispatcherCommand('worktreeStatus', {
    repoPath: repo,
    path: created.path,
    branch: created.branch,
    target: created.target,
  });
  expect(status.dirty).toBe(0);
  expectGitEnvironment(record);
});

test('worktree.create: the post-checkout hook git worktree add runs has none of them', async () => {
  const dir = tempDir();
  const repo = makeRepo(dir);
  const record = join(dir, 'post-checkout.env');
  recorder(join(repo, '.git/hooks/post-checkout'), record);
  await dispatcherCommand(
    'worktreeCreate',
    { repoPath: repo, branch: 'vibench/iss_env', mode: 'new' },
    join(dir, 'wt'),
  );
  expectGitEnvironment(record);
});
