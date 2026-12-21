import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { match, parseRules } from '../public-snapshot/rules.ts';
import { buildTree } from '../public-snapshot/tree.ts';
import { redactLine, anonymizeSessions } from '../public-snapshot/redaction.ts';

test('按首次出现顺序为 Coordinator 和会话分别编号，同一标识不变', () => {
  const a = '0'.repeat(26);
  const b = '1'.repeat(26);
  const input = `crd_${b} as_${a} crd_${a}\ncrd_${b} as_${a} as_${b} as_short`;
  const expected = 'Coordinator-01 会话-01 Coordinator-02\nCoordinator-01 会话-01 会话-02 as_short';
  assert.equal(anonymizeSessions(input), expected);
  assert.equal(anonymizeSessions(expected), expected);
});

test('定点脱敏只改指定位置，保留其他行、同名词及换行符', () => {
  let seed = 302;
  for (let i = 0; i < 16; i++) {
    seed = (seed * 16807) % 2147483647;
    const prefix = '字'.repeat(seed % 30);
    const before = 'demo\r\n' + prefix;
    const after = ' demo\r\n末行';
    assert.equal(redactLine(before + 'demo' + after, 2, prefix.length, 4), before + '验收机' + after);
  }
  assert.throws(() => redactLine('demo', 2, 0, 4));
  assert.throws(() => redactLine('demo', 1, 1, 4));
});

const cli = resolve(import.meta.dirname, '../public-snapshot/cli.ts');
const scratch = resolve('tmp/2026-12-18-public-snapshot');
const rules = 'scripts/public-snapshot/exclude.txt';

test('注释归属、目录、隐藏文件和失效规则', () => {
  const list = parseRules('# a\n# b\nx/\n# c\n**/*.txt');
  assert.deepEqual(list[0], { pattern: 'x/', reason: 'a b', line: 3 });
  assert.deepEqual(
    match(list, ['x/.a', 'x/z/c', 'y.txt', 'z/a.txt']).map((r) => r.paths),
    [
      ['x/.a', 'x/z/c'],
      ['y.txt', 'z/a.txt'],
    ],
  );
  for (const bad of ['x', '# why\n!x', '# why\n/x', '# why\na/../x', '#\nx']) {
    assert.throws(() => parseRules(bad));
  }
  assert.throws(() => match(list, []), /3/);
});

function fixture(t: import('node:test').TestContext) {
  mkdirSync(scratch, { recursive: true });
  const cwd = mkdtempSync(join(scratch, 'test-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  // 测试机不装 gitleaks。仅在这个裸库用例的子进程中模拟 dir 接口。
  writeFileSync(
    join(cwd, 'gitleaks'),
    `#!/bin/sh
test "$1" = dir && test -f README.md && test ! -e hidden || exit 2
if test -n "$FAKE_LEAK"; then
  while test "$1" != --report-path; do shift; done
  echo '[{"File":"README.md","RuleID":"example","StartLine":1}]' > "$2"
  exit 10
fi
exit 0
`,
    { mode: 0o700 },
  );
  const env = {
    ...process.env,
    PATH: cwd + ':' + process.env.PATH,
    FAKE_LEAK: '',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    VIBENCH_PUBLIC_REPO_URL: join(cwd, 'public.git'),
    VIBENCH_SNAPSHOT_SCAN_FILE: join(cwd, 'scan'),
  };
  const git = (...args: string[]) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trimEnd();
  const write = (path: string, body: string) => writeFileSync(join(cwd, path), body);
  git('init', '-q', '-b', 'master');
  git('config', 'user.name', 'Tester');
  git('config', 'user.email', 'test@example.org');
  return { cwd, env, git, write };
}

test('固定种子，临时索引与逐目录 mktree 一致，保留 blob 和模式', (t) => {
  const { cwd, write, git } = fixture(t);
  let seed = 456;
  const random = () => (seed = (seed * 16807) % 2147483647);
  for (let i = 0; i < 8; i++) {
    mkdirSync(join(cwd, 'd' + i));
    for (let j = 0; j < 6; j++) write('d' + i + '/' + j + '-' + random(), String(random()));
  }
  git('add', ...Array.from({ length: 8 }, (_, i) => 'd' + i));
  git('commit', '-qm', 'base');
  const paths = git('ls-files').split('\n');
  const mk = (rows: string[]) =>
    execFileSync('git', ['mktree'], { cwd, input: rows.join('\n') + '\n', encoding: 'utf8' }).trim();
  for (let i = 0; i < 5; i++) {
    const d = 'd' + (random() % 8);
    const prefix = String(random() % 6);
    const removed = match(parseRules('# reason\n' + d + '/\n# reason\n*/' + prefix + '-*'), paths).flatMap(
      (r) => r.paths,
    );
    const rows = git('ls-tree', 'HEAD')
      .split('\n')
      .map((row) => row.split('\t')[1])
      .filter((dir) => dir !== d)
      .map((dir) => {
        const keep = git('ls-tree', 'HEAD:' + dir)
          .split('\n')
          .filter((row) => !row.includes('\t' + prefix + '-'));
        return '040000 tree ' + mk(keep) + '\t' + dir;
      });
    assert.equal(buildTree('HEAD', removed, cwd), mk(rows));
  }
  assert.equal(git('diff', '--cached'), '');
});

test('只发布确认过的树，重扫并核对父提交，裸库仅增加一个快照', (t) => {
  const { cwd, env, write, git } = fixture(t);
  const run = (status: number, ...args: string[]) => {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd, env, encoding: 'utf8' });
    assert.equal(result.status, status, result.stderr + result.stdout);
    return result.stdout + result.stderr;
  };
  write('a', 'unchanged');
  mkdirSync(join(cwd, 'apps/server/drizzle/old'), { recursive: true });
  write('apps/server/drizzle/old/snapshot.json', '{}\n');
  git('add', 'a', 'apps');
  git('commit', '-qm', 'private');
  const trailer = 'Snapshot-Of: ' + git('rev-parse', 'HEAD');
  const root = git('commit-tree', 'HEAD^{tree}', '-m', trailer);
  git('init', '--bare', '-q', '-b', 'master', 'public.git');
  const remote = (...args: string[]) => git('--git-dir=public.git', ...args);
  git('push', '-q', env.VIBENCH_PUBLIC_REPO_URL, root + ':refs/heads/master');
  mkdirSync(join(cwd, 'scripts/public-snapshot'), { recursive: true });
  write(rules, '# self\n' + rules + '\n# private\nhidden');
  write('hidden', 'canary');
  write('README.md', 'hidden\ncanary\nhello@example.org');
  write('image.png', 'image');
  git('rm', '-q', 'apps/server/drizzle/old/snapshot.json');
  mkdirSync(join(cwd, 'packages/sessions/drizzle/new'), { recursive: true });
  write('packages/sessions/drizzle/new/snapshot.json', '{\n}\n');
  write('packages/sessions/drizzle/new/migration.sql', 'SELECT 1;\n');
  git('add', 'scripts', 'README.md', 'image.png', 'hidden', 'packages');
  git('commit', '-qm', 'changes canary');
  write(rules, '# self\n' + rules + '\n# private\nhiddden');
  git('commit', '-qam', 'typo');
  assert.match(run(2, 'prepare'), /第 4 行/);
  write(rules, '# self\n' + rules + '\n# private\nhidden');
  git('commit', '-qam', 'restore');
  assert.match(run(2, 'prepare'), /清单/);
  write('scan', '测试\tcanary');
  const output = run(1, 'prepare');
  const dir = join(cwd, output.match(/tmp\/[^\s]+\/report.md/)![0], '..');
  const report = () => readFileSync(join(dir, 'report.md'), 'utf8');
  assert.doesNotMatch(report() + output, /canary/);
  assert.match(report(), /README.md:2/);
  write('scan', '测试\tabsent');
  env.FAKE_LEAK = '1';
  run(1, 'prepare');
  assert.match(report(), /example README.md:1/);
  env.FAKE_LEAK = '';
  run(0, 'prepare');
  assert.match(report(), /README.md:3/);
  assert.match(report(), /image.png/);
  assert.match(report(), /原始统计.*5 个文件，新增 7 行，删除 1 行/);
  assert.match(report(), /其中 Drizzle 结构快照.*2 个文件，新增 2 行，删除 1 行/);
  assert.match(report(), /扣除结构快照.*3 个文件，新增 5 行，删除 0 行/);
  const message = join(dir, 'message.txt');
  const publish = ['publish', '--rev', 'master', '--message', message];
  const confirmed = [...publish, '--confirm', dir.slice(-12)];
  run(0, ...publish);
  run(2, ...publish, '--confirm', '000000000000');
  run(2, ...confirmed);
  writeFileSync(message, readFileSync(message, 'utf8').replace('待写', 'one\ntwo\nthree'));
  write('scan', '测试\tcanary');
  run(1, ...confirmed);
  assert.equal(remote('rev-parse', 'master'), root);
  write('scan', '测试\tabsent');
  const moved = git('commit-tree', root + '^{tree}', '-p', root, '-m', trailer);
  git('push', '-q', env.VIBENCH_PUBLIC_REPO_URL, moved + ':refs/heads/master');
  run(2, ...confirmed);
  assert.equal(remote('rev-parse', 'master'), moved);
  run(0, 'prepare');
  run(0, ...confirmed);
  assert.equal(remote('rev-parse', 'master^'), moved);
  assert.equal(remote('rev-list', '--count', 'master'), '3');
  assert.equal(remote('rev-parse', 'master^{tree}').slice(0, 12), dir.slice(-12));
  assert.equal(
    remote('ls-tree', '-r', '--name-only', 'master'),
    'README.md\na\nimage.png\npackages/sessions/drizzle/new/migration.sql\npackages/sessions/drizzle/new/snapshot.json',
  );
  assert.match(run(0, 'prepare'), /没有变化/);
  mkdirSync(join(cwd, 'kb/confidential/nested'), { recursive: true });
  write('kb/confidential/nested/.hidden', 'never publish');
  write('kb/confidential/local-operations.md', 'never publish');
  git('add', 'kb');
  git('commit', '-qm', 'confidential documents without a rule');
  assert.match(run(2, 'prepare'), /缺少.*kb\/confidential\//);
  const before = readFileSync(join(cwd, rules), 'utf8');
  write(rules, before + '\n# partial\nkb/confidential/*.md');
  git('commit', '-qam', 'partial rule');
  assert.match(run(2, 'prepare'), /缺少.*kb\/confidential\//);
  write(rules, before + '\n# private documents\nkb/confidential/');
  git('commit', '-qam', 'complete rule');
  assert.match(run(0, 'prepare'), /没有变化/);
  write('kb/confidential/public-snapshot-scan.txt', '测试\tabsent');
  git('add', 'kb');
  git('commit', '-qm', 'private scan list');
  const { VIBENCH_SNAPSHOT_SCAN_FILE, ...defaults } = env;
  const result = spawnSync(process.execPath, [cli, 'prepare'], {
    cwd,
    env: { ...defaults, HOME: cwd },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /没有变化/);
});

test('gitleaks 使用当前工作区的 .gitleaksignore，而不是源提交树里的', (t) => {
  const { cwd, env, write, git } = fixture(t);
  writeFileSync(
    join(cwd, 'gitleaks'),
    `#!/bin/sh
ignore=""
report=""
while [ $# -gt 0 ]; do
  case "$1" in
    --gitleaks-ignore-path) ignore="$2"; shift 2 ;;
    --report-path) report="$2"; shift 2 ;;
    *) shift ;;
  esac
done
if [ -n "$ignore" ] && grep -q '^README.md:example:1$' "$ignore"; then
  exit 0
fi
echo '[{"File":"README.md","RuleID":"example","StartLine":1}]' > "$report"
exit 10
`,
    { mode: 0o700 },
  );
  write('README.md', 'base\n');
  git('add', 'README.md');
  git('commit', '-qm', 'base');
  const root = git('commit-tree', 'HEAD^{tree}', '-m', 'Snapshot-Of: ' + git('rev-parse', 'HEAD'));
  git('init', '--bare', '-q', '-b', 'master', 'public.git');
  git('push', '-q', env.VIBENCH_PUBLIC_REPO_URL, root + ':refs/heads/master');
  mkdirSync(join(cwd, 'scripts/public-snapshot'), { recursive: true });
  write(rules, '# self\n' + rules + '\n');
  write('README.md', 'updated\n');
  write('scan', '测试\tabsent\n');
  git('add', 'scripts', 'README.md');
  git('commit', '-qm', 'target without ignore');
  const target = git('rev-parse', 'HEAD');
  // 源提交里不含 .gitleaksignore，只放在当前工作区（未提交也可）。
  write('.gitleaksignore', 'README.md:example:1\n');
  const passWithWorktree = spawnSync(process.execPath, [cli, 'prepare', '--rev', target], {
    cwd,
    env,
    encoding: 'utf8',
  });
  assert.equal(passWithWorktree.status, 0, passWithWorktree.stdout + passWithWorktree.stderr);
  // 源提交里有 .gitleaksignore，但工作区没有时，不应沿用源提交里的。
  write('.gitleaksignore', 'README.md:example:1\n');
  git('add', '.gitleaksignore');
  git('commit', '-qm', 'commit with ignore');
  const targetWithIgnore = git('rev-parse', 'HEAD');
  rmSync(join(cwd, '.gitleaksignore'));
  const failWithoutWorktree = spawnSync(process.execPath, [cli, 'prepare', '--rev', targetWithIgnore], {
    cwd,
    env,
    encoding: 'utf8',
  });
  assert.equal(failWithoutWorktree.status, 1, failWithoutWorktree.stdout + failWithoutWorktree.stderr);
});
