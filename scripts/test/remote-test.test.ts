import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'vrt-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' });
  const write = (name: string, data: string) => writeFileSync(join(cwd, name), data, { mode: 0o755 });
  git('init', '-q');
  write('.gitignore', 'ignored\n*.ignored\ntmp/\nvibench-remote/\n');
  write('tracked', 'original');
  write('pnpm-lock.yaml', 'lock');
  git('add', '.');
  const commit = (...args: string[]) =>
    git(
      '-c',
      'user.name=test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-q',
      ...args,
    );
  commit('-m', 'initial');
  commit('--allow-empty', '-m', 'current');
  write('tracked', 'staged');
  git('add', 'tracked');
  write('tracked', 'working');
  write('new', 'new');
  write('secret.ignored', 'secret');
  mkdirSync(join(cwd, 'ignored'));
  return { cwd, git, write };
}

function run(cwd: string, host = '') {
  const child = spawn(process.execPath, [resolve('scripts/remote-test.ts'), 'unit', '--changed'], {
    cwd,
    env: {
      ...process.env,
      HOME: join(cwd, 'ignored'),
      PATH: join(cwd, 'ignored') + ':' + process.env.PATH,
      VIBENCH_REMOTE_TEST_HOST: host,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  const listeners: (() => void)[] = [];
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', (chunk) => {
      output += chunk;
      listeners.forEach((fn) => fn());
    });
  const done = new Promise<number | null>((resolve) => child.on('close', resolve));
  const until = (pattern: RegExp) =>
    Promise.race([
      new Promise<void>((resolve) => {
        const check = () => {
          if (pattern.test(output)) resolve();
        };
        listeners.push(check);
        check();
      }),
      done.then(() => {
        throw Error(output);
      }),
    ]);
  return { child, done, until, output: () => output };
}

function transport(t: TestContext) {
  const f = fixture(t);
  f.git('config', 'vibench.remoteTestHost', 'tester@local.invalid');
  f.write(
    'ignored/ssh',
    `#!/bin/bash
case "$*" in *tester@local.invalid*) ;; *) echo 'unexpected host' >&2; exit 255;; esac
cd "$HOME"
export VRT_TEST_CLOCK=1200
exec bash -c "\${!#}"
`,
  );
  for (const cmd of ['mise', 'uv']) f.write('ignored/' + cmd, '#!/bin/sh\nexit 0');
  f.write(
    'ignored/pnpm',
    `#!/bin/sh
[ "$1" = test ] || exit 0
git status --porcelain
echo "other lane $VIBENCH_TEST_OTHER_LANE"
test "$(git rev-list --count HEAD)" = 1 || exit 19
git cat-file -e "$(git cat-file -p HEAD | awk '/^parent / {print $2;exit}')" 2>/dev/null && exit 20
git show :tracked
cat tracked new
test ! -f secret.ignored || exit 18
if test -f hold; then
  echo "holding $$"
  exec tail -f /dev/null
fi
exit 37`,
  );
  return f;
}

test('offline has no result', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'vrt-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, 'ignored'));
  writeFileSync(join(cwd, 'ignored/ssh'), '#!/bin/sh\nexit 255', { mode: 0o755 });
  const missing = run(cwd);
  assert.equal(await missing.done, 75);
  assert.match(missing.output(), /git config --local vibench.remoteTestHost .*账号.*主机/);
  const job = run(cwd, 'offline.invalid');
  assert.equal(await job.done, 75, job.output());
  assert.match(job.output(), /pnpm test --changed/);
});

test(
  'closing SSH stdin releases the lane to the next isolated snapshot and preserves its exit code',
  { timeout: 30000 },
  async (t) => {
    const { cwd, write, git } = transport(t);
    const override = run(cwd, 'tester@offline.invalid');
    assert.equal(await override.done, 75);
    assert.match(override.output(), /unexpected host/);
    const status = git('status', '--porcelain');
    const index = readFileSync(join(cwd, '.git/index'));
    write('hold', '');
    const first = run(cwd);
    t.after(() => {
      first.child.kill();
    });
    await first.until(/holding \d+/);
    const pid = Number(first.output().match(/holding (\d+)/)![1]);
    rmSync(join(cwd, 'hold'));
    const second = run(cwd);
    t.after(() => {
      second.child.kill();
    });
    await second.until(/排队/);
    first.child.kill('SIGINT');
    assert.equal(await first.done, 130);
    assert.equal(await second.done, 37, second.output());
    assert.ok(second.output().includes(status), second.output());
    assert.match(second.output(), /stagedworkingnew/);
    assert.match(second.output(), /^other lane \/.*\/vibench-remote\/2\.lane$/m);
    assert.deepEqual(readFileSync(join(cwd, '.git/index')), index);
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  },
);
