// pnpm release cut (deploy/release/cut.ts) in a repository of a few files, with steps that only write small files in
// place of pnpm install, the two page builds and the public snapshot. The query of the online relay is the real step
// with a fake pnpm, and what it answers is compared by the real deploy/hosted/relay-changes.ts. The Discord
// announcement is the real step too, with a script of a few lines in the repository in place of scripts/discord/.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import {
  cut,
  cutChecks,
  places,
  realSteps,
  registeredStable,
  reportDigest,
  type CutCheck,
  type CutSteps,
} from '../release/cut.ts';
import { cliPackage, scratch, write } from './release-fixture.ts';
import { WORKSPACE } from './relay-workspace.ts';

const root = resolve(import.meta.dirname, '../..');
const SAMPLE = 'packages/connection/fixtures/stable-relay.ts';
const CHANGELOG = '# 更新记录\n\n## 1.3.0\n\n- 新功能。\n\n## 1.2.5\n\n- 旧的。\n\n## 1.2.4\n\n- 更旧的。\n';

/** The page builds' stand-ins, which also make the template's committed pages. */
function build(tree: string, step: 'site' | 'docs') {
  const page = (path: string, body: string) => write(tree, 'landing-design/' + path, body);
  const copy = readFileSync(join(tree, 'landing-design/site/copy.toml'), 'utf8');
  const version = /^version = "(.+)"$/m.exec(copy)![1];
  if (step === 'docs') {
    page('docs/html/install.html', 'install ' + version);
    return page('docs/html/faq.html', 'faq');
  }
  const css = readFileSync(join(tree, 'apps/web/product.css'), 'utf8');
  for (const name of ['index', 'review']) page(`site/${name}.html`, `${name} ${version} ${css}`);
  page('site/copy.md', 'no version here');
}

let template: string | undefined;
after(() => template && rmSync(dirname(template), { recursive: true, force: true }));
/** One committed repository for all tests: each copies it, which is faster than eight git commands. */
function templateRepo(): string {
  if (template) return template;
  const repo = join(mkdtempSync(join(tmpdir(), 'vibench cut template ')), 'repo');
  mkdirSync(repo);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo });
  const put = (path: string, body: string) => write(repo, path, body);
  for (const [path, body] of Object.entries(WORKSPACE)) put(path, body);
  git('init', '-q', '-b', 'master', '--template=');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'Test');
  put('.gitignore', 'node_modules/\n');
  put('apps/cli/package.json', cliPackage('1.2.6'));
  put('apps/web/product.css', 'committed css');
  put('README.md', '# Vibench\n\n**当前稳定版为 1.2.5。** 升级时请先运行 `vibench upgrade`。\n');
  put('landing-design/site/copy.toml', '[facts]\nversion = "1.2.5"\nrepo = "x"\n\n["a"]\ntext = "version = 1"\n');
  put('CHANGELOG.md', CHANGELOG);
  put(SAMPLE, "export const stableVersion = '1.2.5';\n");
  put('notes.txt', 'mine\n');
  put('staged.txt', 'mine\n');
  build(repo, 'site');
  build(repo, 'docs');
  git('add', '-A');
  git('commit', '-qm', 'base');
  return (template = repo);
}

/** Runs `query` with only `bin`'s pnpm in reach. It is synchronous, so no other test sees the changed environment. */
function withFakePnpm(bin: string, state: string, query: () => string): string {
  const before = { ...process.env };
  Object.assign(process.env, { PATH: bin + ':/usr/bin:/bin', FAKE_STATE: state, FAKE_CALLS: join(state, 'calls') });
  try {
    return query();
  } finally {
    for (const name of ['PATH', 'FAKE_STATE', 'FAKE_CALLS'])
      if (before[name] === undefined) delete process.env[name];
      else process.env[name] = before[name];
  }
}

function fixture(t: { after(fn: () => void): void }) {
  const base = scratch(t, 'vibench cut test ');
  const repo = join(base, 'repo');
  cpSync(templateRepo(), repo, { recursive: true });
  /** The online relay: a commit, HEAD without one. `pnpm` is what answers for it. */
  const relay = { online: undefined as string | undefined, pnpm: join(import.meta.dirname, 'fake-deploy-tool') };
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trimEnd();
  const read = (path: string) => readFileSync(join(repo, path), 'utf8');
  const put = (path: string, body: string) => write(repo, path, body);
  const files = () =>
    readdirSync(repo, { recursive: true, encoding: 'utf8' })
      .filter((path) => !/^\.git(\/|$)/.test(path) && statSync(join(repo, path)).isFile())
      .sort();

  const calls: string[] = [];
  const steps: CutSteps = {
    relayStatus(from) {
      for (const dir of ['bin', 'state']) mkdirSync(join(base, dir), { recursive: true });
      rmSync(join(base, 'bin/pnpm'), { force: true });
      symlinkSync(relay.pnpm, join(base, 'bin/pnpm'));
      write(base, 'state/relay', relay.online ?? git('rev-parse', 'HEAD'));
      return withFakePnpm(join(base, 'bin'), join(base, 'state'), () => realSteps.relayStatus(from));
    },
    announcement: realSteps.announcement,
    install(tree) {
      calls.push('install');
      write(tree, 'node_modules/pkg/index.js', '');
    },
    site(tree) {
      calls.push('site');
      build(tree, 'site');
    },
    docs(tree) {
      calls.push('docs');
      build(tree, 'docs');
    },
    prepare(_repo, commit) {
      calls.push('prepare ' + commit);
      return { status: 0, output: '没有变化，不需要发' };
    },
  };
  const lines: string[] = [];
  const run = (
    version: string,
    options: { ref?: string; dry?: boolean; skipRelayCheck?: boolean; checks?: CutCheck[] } = {},
  ) =>
    cut(
      {
        repo,
        version,
        ref: options.ref,
        dry: options.dry ?? false,
        skipRelayCheck: options.skipRelayCheck ?? false,
        log: (line) => lines.push(line),
      },
      steps,
      options.checks ?? cutChecks,
    );
  /** Everything a command that must not change anything has to leave as it was. */
  const state = () => ({
    refs: git('for-each-ref'),
    status: git('status', '--porcelain', '--branch', '-uall'),
    files: files().map((path) => [path, read(path)]),
    worktrees: existsSync(join(repo, '.git/worktrees')) && readdirSync(join(repo, '.git/worktrees')),
  });
  const edit = (path: string, from: string, to: string) => {
    assert.ok(read(path).includes(from), `${path} 里有 ${from}`);
    put(path, read(path).replaceAll(from, to));
  };
  const commit = (message: string) => {
    git('add', '-A');
    git('commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  };
  /** What pnpm was asked. */
  const asked = () => (existsSync(join(base, 'state/calls')) ? readFileSync(join(base, 'state/calls'), 'utf8') : '');
  return { repo, git, read, put, edit, commit, relay, asked, calls, steps, lines, run, state };
}

test('四处版本一致，页面按提交里的样式生成，别人没提交的文件不进提交，也不受影响', async (t) => {
  const f = fixture(t);
  const base = f.git('rev-parse', 'HEAD');
  f.put('notes.txt', 'someone is writing\n');
  f.put('apps/web/product.css', 'unfinished css');
  f.put('staged.txt', 'staged\n');
  f.git('add', 'staged.txt');
  f.put('untracked.txt', 'new\n');
  const status = f.git('status', '--porcelain', '-uall');

  const result = await f.run('1.3.0');
  const commit = f.git('rev-parse', 'master');
  assert.equal(result.commit, commit);
  assert.equal(f.git('rev-parse', 'master^'), base);
  assert.deepEqual(f.calls, ['install', 'site', 'docs', 'prepare ' + commit]);
  assert.equal(JSON.parse(f.read('apps/cli/package.json')).version, '1.3.0');
  assert.equal(f.read('apps/cli/package.json'), cliPackage('1.3.0'), '其余内容和格式不变');
  assert.match(f.read('README.md'), /\*\*当前稳定版为 1\.3\.0。\*\* 升级时/);
  assert.match(f.read('landing-design/site/copy.toml'), /^version = "1\.3\.0"\n[^]*text = "version = 1"/m);
  for (const name of ['index', 'review'])
    assert.equal(f.read(`landing-design/site/${name}.html`), `${name} 1.3.0 committed css`);
  assert.equal(f.read('landing-design/docs/html/install.html'), 'install 1.3.0');
  assert.deepEqual(f.git('show', '--name-only', '--format=', commit).split('\n'), [
    'README.md',
    'apps/cli/package.json',
    'landing-design/docs/html/install.html',
    'landing-design/site/copy.toml',
    'landing-design/site/index.html',
    'landing-design/site/review.html',
  ]);
  assert.match(f.git('show', '-s', '--format=%B', commit), /^发布 1\.3\.0\n[^]*\nVerified: none$/m);
  assert.equal(f.git('status', '--porcelain', '-uall'), status);
  assert.equal(f.git('worktree', 'list').split('\n').length, 1, '临时检出已清掉');
  assert.equal(f.git('branch', '--format=%(refname:short)'), 'master');
});

test('更新说明缺这一节、是空的或有两节都拒绝，什么都不改', async (t) => {
  const f = fixture(t);
  for (const changelog of [
    CHANGELOG.replace('## 1.3.0', '## 1.3.1'),
    CHANGELOG.replace('- 新功能。', ''),
    CHANGELOG + '\n## 1.3.0\n\n- 重复。\n',
  ]) {
    f.put('CHANGELOG.md', changelog);
    f.git('commit', '-qam', 'notes');
    // 工作区里写好了但没提交，也不算。
    f.put('CHANGELOG.md', CHANGELOG);
    const before = f.state();
    await assert.rejects(f.run('1.3.0'), /CHANGELOG\.md 需要唯一的 ## 1\.3\.0/);
    assert.deepEqual(f.state(), before);
  }
  assert.deepEqual(f.calls, []);
});

test('--dry-run 走完生成，列出要改的文件，但不改任何文件、不提交、不准备快照', async (t) => {
  const f = fixture(t);
  f.put('notes.txt', 'someone is writing\n');
  const before = f.state();
  const result = await f.run('1.3.0', { dry: true });
  assert.deepEqual(f.state(), before);
  assert.deepEqual(f.calls, ['install', 'site', 'docs']);
  assert.equal(result.commit, undefined);
  assert.equal(result.changed.length, 6);
  for (const path of result.changed) assert.ok(f.lines.join('\n').includes(path), path);
});

test('发布前核对：样例没登记到上一个稳定版就拒绝，几项不过的一次列全', async (t) => {
  const f = fixture(t);
  f.put(SAMPLE, "export const stableVersion = '1.2.4';\n");
  f.git('commit', '-qam', 'older sample');
  const before = f.state();
  const seen: unknown[] = [];
  const checks: CutCheck[] = [
    ...cutChecks,
    { name: '通过的', run: (context) => void seen.push(context) },
    {
      name: '异步的',
      run: async () => {
        throw Error('线上还没跟上');
      },
    },
  ];
  await assert.rejects(f.run('1.3.0', { checks }), (error: Error) => {
    assert.match(error.message, /中转兼容样例[^]*1\.2\.4[^]*1\.2\.5/);
    assert.match(error.message, /异步的[^]*线上还没跟上/);
    assert.doesNotMatch(error.message, /通过的/);
    return true;
  });
  assert.deepEqual(f.state(), before);
  assert.deepEqual(f.calls, []);
  const [context] = seen as { base: string; version: string; previous: string; repo: string; tree: string }[];
  assert.deepEqual(
    { base: context.base, version: context.version, previous: context.previous, repo: context.repo },
    { base: f.git('rev-parse', 'HEAD'), version: '1.3.0', previous: '1.2.5', repo: f.repo },
  );
  assert.notEqual(context.tree, f.repo);

  // 登记只看要发的提交，工作区里改了不算。
  f.put(SAMPLE, "export const stableVersion = '1.2.5';\n");
  await assert.rejects(f.run('1.3.0'), /中转兼容样例/);
});

/** The commit of a change that is not in the relay's package, and of one that is. */
function relayHistory(f: ReturnType<typeof fixture>) {
  const old = f.git('rev-parse', 'HEAD');
  f.edit('packages/connection/src/version.ts', 'API_VERSION = 47', 'API_VERSION = 48');
  f.edit('apps/relay/src/main.ts', '// limits', '// the record limits');
  const same = f.commit('nothing for the relay');
  f.edit('packages/connection/src/relay.ts', '65536', '131072');
  f.edit('pnpm-lock.yaml', '4.6.5', '4.7.0');
  return { old, same, changed: f.commit('a relay change') };
}

test('线上中转：只读查一次；包相同、线上已包含这个提交都放行，并写明依据', async (t) => {
  const f = fixture(t);
  const { old, same, changed } = relayHistory(f);
  const short = (commit: string) => commit.slice(0, 9);
  const cases: [string, string, RegExp][] = [
    [old, same, new RegExp(`线上中转：${short(old)}（中转包没有变化）`)],
    [same, same, new RegExp(`线上中转：${short(same)}（就是这个提交）`)],
    // 线上比要发的提交新，包也不同：它有这个提交的全部能力，deploy_all.sh 也不会往回发。
    [changed, same, new RegExp(`线上中转：${short(changed)}（线上已包含 ${short(same)}）`)],
  ];
  for (const [online, ref, line] of cases) {
    f.relay.online = online;
    f.lines.length = 0;
    await f.run('1.3.0', { ref, dry: true });
    assert.match(f.lines.join('\n'), line);
  }
  assert.equal(f.asked(), 'pnpm -s relay:release status --host vibench-hosted\n'.repeat(cases.length));
});

test('线上中转的包和版本提交的不同就拒绝，写明原因和先跑哪条命令；发过之后放行', async (t) => {
  const f = fixture(t);
  const { same, changed } = relayHistory(f);
  f.relay.online = same;
  const before = f.state();
  await assert.rejects(f.run('1.3.0'), (error: Error) => {
    assert.ok(
      error.message.includes(
        `线上中转：${same.slice(0, 9)} → ${changed.slice(0, 9)}` +
          '（代码：packages/connection/src/relay.ts；依赖：zod@4.6.5 → zod@4.7.0）',
      ),
      error.message,
    );
    assert.match(error.message, /\.\/deploy_all\.sh/);
    assert.ok(error.message.includes(`pnpm relay:release build --ref ${changed}\n`), error.message);
    assert.match(error.message, /pnpm relay:release deploy --host vibench-hosted --yes/);
    return true;
  });
  assert.deepEqual(f.state(), before);
  assert.deepEqual(f.calls, []);

  f.relay.online = changed;
  assert.ok((await f.run('1.3.0')).commit);
});

test('读不出线上中转的版本，或两边比较不了，都拒绝，不当作已跟上', async (t) => {
  const f = fixture(t);
  const before = f.state();
  const refuse = async (reason: RegExp) => {
    await assert.rejects(f.run('1.3.0'), (error: Error) => {
      assert.match(error.message, /线上中转：没有核对成/);
      assert.match(error.message, reason);
      assert.match(error.message, /--skip-relay-check/);
      return true;
    });
    assert.deepEqual(f.calls, []);
  };
  const { pnpm } = f.relay;
  f.relay.pnpm = '/usr/bin/false'; // 连不上发布机时命令失败。
  await refuse(/relay:release status --host vibench-hosted 失败/);
  f.relay.pnpm = '/usr/bin/true'; // 成功了，但什么都没说。
  await refuse(/读不出版本/);
  f.relay.pnpm = pnpm;
  f.relay.online = 'null'; // 机器上没有当前版本。
  await refuse(/读不出版本/);
  f.relay.online = 'a'.repeat(40);
  await refuse(/aaaaaaaaa.*git fetch/);
  assert.deepEqual(f.state(), before);

  f.relay.online = f.git('rev-parse', 'HEAD');
  f.put('apps/relay/src/broken.ts', "import './missing.ts';\n");
  f.commit('cannot be bundled');
  await refuse(/missing\.ts/);
});

test('--skip-relay-check 不查中转，在输出里写明跳过了什么，别的核对照做', async (t) => {
  const f = fixture(t);
  f.relay.online = 'a'.repeat(40);
  assert.ok((await f.run('1.3.0', { skipRelayCheck: true })).commit);
  assert.match(f.lines.join('\n'), /线上中转：跳过（--skip-relay-check）.*没有确认/);
  assert.equal(f.asked(), '');

  f.put(SAMPLE, "export const stableVersion = '1.2.4';\n");
  f.commit('older sample');
  await assert.rejects(f.run('1.3.0', { skipRelayCheck: true }), /中转兼容样例/);
});

/** Stands in for scripts/discord/cli.ts, which is not in the public repository: the same arguments, output and exit. */
const ANNOUNCE = `import { readFileSync } from 'node:fs';
console.error('(node:1) Warning: not part of the announcement');
const [command, option, version, dry, ...rest] = process.argv.slice(2);
if (command !== 'announce' || option !== '--version' || dry !== '--dry-run' || rest.length) process.exit(2);
const changelog = readFileSync(new URL('../../CHANGELOG.md', import.meta.url), 'utf8');
const notes = changelog.split('## ').find((part) => part.startsWith(version)).trim();
const upgrade = notes.includes('vibench upgrade');
console.log(upgrade ? '## Vibench ' + notes : version + ' 没写怎么升级');
process.exitCode = upgrade ? 0 : 1;
`;
const UPGRADABLE = CHANGELOG.replace('- 新功能。', '- 新功能。\n- 运行 `vibench upgrade`。');
const ANNOUNCED = '\n## Vibench 1.3.0\n\n- 新功能。\n- 运行 `vibench upgrade`。\n';

function withDiscord(t: { after(fn: () => void): void }, changelog: string) {
  const f = fixture(t);
  f.put('scripts/discord/cli.ts', ANNOUNCE);
  f.put('CHANGELOG.md', changelog);
  f.commit('notes and the Discord script');
  // A snapshot with something to publish, which is when cut says what comes next.
  f.steps.prepare = () => {
    f.put('tmp/snapshot/report.md', '## 必须为 0\n\n全是 0\n');
    return { status: 0, output: '可以发 tmp/snapshot/report.md' };
  };
  return f;
}

test('Discord 公告：按要发的提交渲染并打印全文，预演也打印，最后提示和更新说明、报告一起确认', async (t) => {
  const f = withDiscord(t, UPGRADABLE);
  // 工作区里没提交的更新说明和脚本都不算。
  f.put('CHANGELOG.md', UPGRADABLE.replace('新功能', '还没提交的'));
  f.put('scripts/discord/cli.ts', 'process.exit(1);\n');
  for (const dry of [true, false]) {
    f.lines.length = 0;
    await f.run('1.3.0', { dry });
    const found = f.lines.find((line) => line.startsWith('核对 Discord 公告：')) ?? '';
    assert.ok(found.includes(ANNOUNCED), found);
    assert.doesNotMatch(found, /Warning/);
  }
  assert.match(f.lines.at(-1)!, /^下一步：.*message\.txt.*报告.*Discord 公告.*确认/);
});

test('Discord 公告渲染不出来就拒绝，带出脚本说的原因，没有版本提交', async (t) => {
  const f = withDiscord(t, CHANGELOG);
  // 工作区里补上了但没提交，也不算。
  f.put('CHANGELOG.md', UPGRADABLE);
  const refuse = async (reason: RegExp) => {
    const before = f.state();
    await assert.rejects(f.run('1.3.0'), reason);
    assert.deepEqual(f.state(), before);
    assert.deepEqual(f.calls, []);
  };
  await refuse(/- Discord 公告：1\.3\.0 没写怎么升级/);

  // 目录在、脚本不在，是脚本挪了地方，不当作公开仓库跳过。
  f.git('mv', 'scripts/discord/cli.ts', 'scripts/discord/moved.ts');
  f.commit('moved the script');
  await refuse(/- Discord 公告：[^]*scripts\/discord\/cli\.ts/);
});

test('提交里没有 scripts/discord/（公开仓库）就跳过公告，写明原因，照常提交', async (t) => {
  const f = withDiscord(t, CHANGELOG);
  f.git('rm', '-rq', 'scripts/discord');
  f.commit('the public repository');
  assert.ok((await f.run('1.3.0')).commit);
  assert.match(f.lines.join('\n'), /核对 Discord 公告：跳过.*没有 scripts\/discord\//);
  assert.match(f.lines.at(-1)!, /^下一步：/);
  assert.doesNotMatch(f.lines.at(-1)!, /Discord/);
});

const discord = join(root, 'scripts/discord');
const absent = !existsSync(discord) && '公开仓库里没有 scripts/discord/';
test('真实的公告脚本认得 cut 给的参数：写得成就打印，写不成就说原因', { skip: absent }, (t) => {
  const tree = scratch(t, 'vibench cut discord ');
  cpSync(discord, join(tree, 'scripts/discord'), { recursive: true });
  write(tree, 'package.json', '{ "type": "module" }');
  write(tree, 'CHANGELOG.md', UPGRADABLE);
  const text = realSteps.announcement(tree, '1.3.0');
  assert.match(text, /^## Vibench 1\.3\.0 [^]*- 新功能。[^]*运行 `vibench upgrade`。$/);
  write(tree, 'CHANGELOG.md', CHANGELOG);
  assert.throws(() => realSteps.announcement(tree, '1.3.0'), /^Error: 1\.3\.0 [^]*vibench upgrade/);
});

test('--ref 指到别的提交时，版本提交放在新分支上，当前分支和工作区不动', async (t) => {
  const f = fixture(t);
  const base = f.git('rev-parse', 'HEAD');
  f.git('commit', '-q', '--allow-empty', '-m', 'later work');
  const before = f.state();
  const { commit } = await f.run('1.3.0', { ref: base });
  assert.equal(f.git('rev-parse', 'release/1.3.0'), commit);
  assert.equal(f.git('rev-parse', 'release/1.3.0^'), base);
  assert.deepEqual({ ...f.state(), refs: before.refs }, before);
  assert.equal(f.calls.at(-1), 'prepare ' + commit);

  // 分支已经在了：从原来的提交重来会丢掉它，拒绝；从分支自己继续可以。
  await assert.rejects(f.run('1.3.0', { ref: base }), /release\/1\.3\.0/);
  assert.equal((await f.run('1.3.0', { ref: 'release/1.3.0' })).commit, commit);
  assert.equal(f.git('rev-parse', 'release/1.3.0'), commit);
});

test('快照被拦时版本提交保留，处理后重跑同一命令不再多提交', async (t) => {
  const f = fixture(t);
  const prepare = f.steps.prepare;
  f.steps.prepare = (repo, commit) => ({ ...prepare(repo, commit), status: 1 });
  await assert.rejects(f.run('1.3.0'), /公开快照/);
  const commit = f.git('rev-parse', 'HEAD');
  assert.equal(f.git('show', '-s', '--format=%s'), '发布 1.3.0');
  f.steps.prepare = prepare;
  assert.equal((await f.run('1.3.0')).commit, commit);
  assert.equal(f.git('rev-parse', 'HEAD'), commit);
  assert.equal(f.calls.filter((call) => call === 'prepare ' + commit).length, 2);
});

test('版本号写错或往回走、写版本的地方对不上、要改的文件有没提交的改动，都拒绝', async (t) => {
  const f = fixture(t);
  const refuse = (version: string, message: RegExp) => assert.rejects(f.run(version), message);
  const before = f.state();
  for (const bad of ['1.3', 'v1.3.0', '1.3.0-rc.1', '01.3.0', '']) await refuse(bad, /X\.Y\.Z/);
  await refuse('1.2.5', /1\.2\.6/);
  assert.deepEqual(f.state(), before);

  f.put('README.md', f.read('README.md') + '\n别人正在写。\n');
  await refuse('1.3.0', /README\.md/);
  f.git('checkout', '-q', 'README.md');

  f.put('README.md', '# 改写过，没有那一句\n');
  f.git('commit', '-qam', 'reworded');
  await refuse('1.3.0', /README\.md/);
  assert.deepEqual(f.calls, []);
});

test('生成步骤改到别的文件就停下', async (t) => {
  const f = fixture(t);
  const site = f.steps.site;
  f.steps.site = (tree) => {
    site(tree);
    write(tree, 'notes.txt', 'generated');
  };
  const before = f.state();
  await assert.rejects(f.run('1.3.0'), /notes\.txt/);
  assert.deepEqual(f.state(), before);
});

test('仓库里现在的文件：三处版本各有且只有一处，样例登记读得出来', () => {
  for (const { path, pattern } of places) {
    const found = [...readFileSync(join(root, path), 'utf8').matchAll(pattern)];
    assert.equal(found.length, 1, path);
  }
  assert.match(registeredStable(readFileSync(join(root, SAMPLE), 'utf8')) ?? '', /^\d+\.\d+\.\d+$/);
  assert.equal(registeredStable('export const other = 1;'), undefined);
});

test('报告里要人看的：必须处理的逐条列，通用模式和引用只计数', () => {
  const report = [
    '# 有必须处理的问题，不能发 abc tmp/x/report.md',
    '## 变化（新增 / 修改 / 删除及增删行数）',
    'M\tREADME.md',
    '## 必须为 0',
    '排除遗漏 0，父提交或历史异常 0，私有精确值 1，gitleaks 1',
    '机器名 kb/a.md:3',
    'generic-api-key apps/x.ts:9',
    '## 人工复核（通用模式及排除文件引用）',
    '引用 index.md AGENTS.md:3',
    '引用 index.md AGENTS.md:38',
    '引用 exclude.txt a b.ts:1',
    '邮箱 README.md:94',
    '## 图片',
    'landing-design/site/og.png',
    '## 提交说明',
    'Vibench 快照',
  ].join('\n\n');
  assert.deepEqual(reportDigest(report), [
    '必须处理：机器名 kb/a.md:3',
    '必须处理：generic-api-key apps/x.ts:9',
    '通用模式：邮箱 1 处',
    '引用了不公开的文件：3 处',
    '图片：landing-design/site/og.png',
  ]);
  assert.deepEqual(reportDigest('## 必须为 0\n\n全是 0\n\n## 图片\n\n## 提交说明\n'), []);
});

test('命令行只接受一个版本号、--ref、--dry-run 和 --skip-relay-check，最后一个只有 cut 有', () => {
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [join(root, 'deploy/release/cli.ts'), ...args], { encoding: 'utf8' });
  const refused = [
    ['cut'],
    ['cut', '1.3.0', '1.3.1'],
    ['cut', '1.3.0', '--yes'],
    ['cut', '1.3.0', '--ref', ''],
    ['build', '--ref', 'no-such-commit', '--skip-relay-check'],
    ['stable', '1.3.0', '--skip-relay-check'],
  ];
  for (const result of refused.map((args) => run(...args))) {
    assert.equal(result.status, 1);
    assert.match(result.stderr, /pnpm release cut X\.Y\.Z \[--ref COMMIT\] \[--dry-run\] \[--skip-relay-check\]/);
  }
  assert.match(run('cut', 'v1', '--dry-run', '--skip-relay-check').stderr, /^需要 X\.Y\.Z/);
});
