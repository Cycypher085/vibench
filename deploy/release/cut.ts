// pnpm release cut X.Y.Z [--ref COMMIT] [--dry-run] [--skip-relay-check] (kb/docs/deployment.md「发布稳定版」): the
// version commit of a stable release, and the public snapshot prepared from it for a person to review.
//
// The commit is written, generated and made in a temporary worktree of the base commit, never in the checkout the
// command starts from: the page build reads the product's CSS, and that checkout can hold other people's unfinished
// changes to it. The checkout only moves forward to the finished commit, which keeps every other change in it.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { relayChanges } from '../hosted/relay-changes.ts';
import { compareSemver } from './manifest.ts';
import { notesFor } from './stable.ts';

const CLI = 'apps/cli/package.json';
const CHANGELOG = 'CHANGELOG.md';
const SAMPLE = 'packages/connection/fixtures/stable-relay.ts';
/** The scripts for the maintainer's Discord server. The public repository does not have them. */
const DISCORD = 'scripts/discord';

/** Where the version is written: $1 version $3. Each pattern matches once, or the file was reworded and cut stops. */
export const places = [
  { path: CLI, pattern: /^( {2}"version": ")([^"]+)(")/gm },
  { path: 'README.md', pattern: /(当前稳定版为 )(\d+\.\d+\.\d+)()/g },
  { path: 'landing-design/site/copy.toml', pattern: /^(version = ")([^"]+)(")$/gm },
];
/** What landing-design/site/build.py and landing-design/docs/build.py write. A path with a final slash is a folder. */
const generated = [
  'landing-design/site/index.html',
  'landing-design/site/review.html',
  'landing-design/site/copy.md',
  'landing-design/docs/html/',
];

export interface CutSteps {
  /** What `pnpm relay:release status` prints: the online relay's version, only read. */
  relayStatus(repo: string): string;
  /** The Discord announcement of `version`, by the script and CHANGELOG.md in `tree`; throws the script's reason. */
  announcement(tree: string, version: string): string;
  /** The page builds' dependencies: icons and fonts from apps/web/node_modules. */
  install(tree: string): void;
  site(tree: string): void;
  docs(tree: string): void;
  /** `prepare` of the public snapshot, run in `repo`: its exit status and everything it printed. */
  prepare(repo: string, commit: string): { status: number | null; output: string };
}

export interface CutContext {
  /** The checkout the command was started in. */
  repo: string;
  /** A checkout of `base` with nothing changed in it yet. */
  tree: string;
  /** The commit the version commit goes on. */
  base: string;
  version: string;
  /** The stable version before this one, by CHANGELOG.md. */
  previous: string | undefined;
  relayStatus: () => string;
  announcement: () => string;
}

/**
 * Something that must be true before there is a version commit. `run` throws what is wrong and what to do, and may
 * return what it found, to be printed.
 */
export interface CutCheck {
  name: string;
  run(context: CutContext): string | void | Promise<string | void>;
}

/** The stable version whose relay messages the frozen sample covers. */
export function registeredStable(sample: string): string | undefined {
  return /^export const stableVersion = '(\d+\.\d+\.\d+)';$/m.exec(sample)?.[1];
}

const short = (commit: string) => commit.slice(0, 9);

/**
 * How the relay online compares with the base commit, judged as deploy_all.sh does (its `consider relay`), except that
 * not knowing stops the release here. The version commit itself changes nothing that is in the relay's package.
 */
async function compareRelay({ repo, base, relayStatus }: CutContext) {
  const status = relayStatus();
  const online = /"current": ?"([a-f0-9]{40})"/.exec(status)?.[1];
  if (!online) throw Error(`读不出版本，命令的输出是：${status.trim() || '（空）'}`);
  if (online === base) return { online, note: '就是这个提交' };
  const git = (...args: string[]) => spawnSync('git', args, { cwd: repo }).status === 0;
  if (!git('cat-file', '-e', online + '^{commit}'))
    throw Error(`本地没有线上的提交 ${online}，先 git fetch 或找到它在哪台机器上`);
  // A newer relay can do everything this commit's can, and publishing this one's would be a rollback.
  if (git('merge-base', '--is-ancestor', base, online)) return { online, note: `线上已包含 ${short(base)}` };
  const { changed, reasons } = await relayChanges(repo, online, base);
  return changed ? { online, reasons } : { online, note: '中转包没有变化' };
}

/**
 * The stable release is built from a public tag, apart from deploy_all.sh, which publishes the relay before live: its
 * clients may need what the relay on master can do and the one online cannot yet.
 */
const relayCheck: CutCheck = {
  name: '线上中转',
  async run(context) {
    const { online, note, reasons } = await compareRelay(context).catch((error: Error) => {
      throw Error(
        `没有核对成，不能当作已经跟上：${error.message}。发布机暂时连不上、又确知中转发过了，才加 --skip-relay-check`,
      );
    });
    if (!reasons) return `${short(online)}（${note}）`;
    throw Error(
      `${short(online)} → ${short(context.base)}（${reasons.join('；')}）。线上的中转还没跟上，先发中转再运行本命令：\n` +
        '  日常：./deploy_all.sh（先 --dry-run 看计划）\n' +
        `  只发中转：pnpm relay:release build --ref ${context.base}\n` +
        '            pnpm relay:release deploy --host vibench-hosted --yes',
    );
  },
};

export const cutChecks: CutCheck[] = [
  relayCheck,
  {
    name: '中转兼容样例',
    run({ tree, previous }) {
      const registered = registeredStable(readFileSync(join(tree, SAMPLE), 'utf8'));
      if (previous && registered !== previous)
        throw Error(
          `${SAMPLE} 登记的是 ${registered ?? '（没有 stableVersion）'}，上一个稳定版是 ${previous}。` +
            `对照 ${previous} 的 packages/connection/src/relay.ts 更新样例，把 stableVersion 改成 ${previous}，跑 connection 和 relay 的测试并提交`,
        );
    },
  },
  {
    // Once the release is public its notes cannot change, so what cannot be announced is found here.
    name: 'Discord 公告',
    run({ tree, announcement }) {
      if (!existsSync(join(tree, DISCORD))) return `跳过，这个提交里没有 ${DISCORD}/（公开仓库不含它）`;
      return `全文在两条横线之间\n---\n${announcement()}\n---`;
    },
  },
];

export interface CutOptions {
  repo: string;
  version: string;
  /** The commit to put the version commit on; the current one without it. */
  ref: string | undefined;
  dry: boolean;
  /** Do not ask the online relay, for when its host cannot be reached. */
  skipRelayCheck: boolean;
  log: (line: string) => void;
}

function run(cwd: string, command: string, ...args: string[]): string {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0)
    throw Error(
      `${command} ${args.join(' ')} 失败：${(result.stderr || result.stdout || String(result.error)).trim()}`,
    );
  return result.stdout;
}

export const realSteps: CutSteps = {
  relayStatus: (repo) => run(repo, 'pnpm', '-s', 'relay:release', 'status', '--host', 'vibench-hosted'),
  announcement(tree, version) {
    // --dry-run neither reads the bot's token nor connects.
    const args = [join(tree, DISCORD, 'cli.ts'), 'announce', '--version', version, '--dry-run'];
    const { status, stdout, stderr } = spawnSync(process.execPath, args, { cwd: tree, encoding: 'utf8' });
    // The script says what is wrong on standard output; Node's warnings and crashes are on the other.
    if (status !== 0) throw Error([stdout, stderr].join('').trim() || `公告脚本退出码 ${status}`);
    return stdout.trimEnd();
  },
  install: (tree) =>
    void run(
      tree,
      'pnpm',
      'install',
      '--frozen-lockfile',
      '--ignore-scripts',
      '--prefer-offline',
      '--filter',
      '@vibench/web',
    ),
  site: (tree) => void run(tree, 'python3', 'landing-design/site/build.py'),
  docs: (tree) => void run(tree, 'uv', 'run', 'landing-design/docs/build.py'),
  prepare(repo, commit) {
    const args = ['scripts/public-snapshot/cli.ts', 'prepare', '--rev', commit];
    const result = spawnSync(process.execPath, args, { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    return { status: result.status, output: (result.stdout + result.stderr).trim() };
  },
};

function previousStable(changelog: string, version: string): string | undefined {
  return [...changelog.matchAll(/^## (\d+\.\d+\.\d+)\s*$/gm)]
    .map((match) => match[1])
    .filter((candidate) => compareSemver(candidate, version) < 0)
    .sort(compareSemver)
    .at(-1);
}

function versionAt(tree: string, place: (typeof places)[number]): string {
  const found = [...readFileSync(join(tree, place.path), 'utf8').matchAll(place.pattern)];
  if (found.length !== 1) throw Error(`${place.path} 里写版本号的地方应有一处，找到 ${found.length} 处`);
  return found[0][2];
}

function setVersion(tree: string, place: (typeof places)[number], version: string): void {
  const file = join(tree, place.path);
  writeFileSync(file, readFileSync(file, 'utf8').replace(place.pattern, `$1${version}$3`));
}

async function failures(checks: CutCheck[], context: CutContext, log: CutOptions['log']): Promise<string[]> {
  const errors: string[] = [];
  for (const { name, run } of checks)
    try {
      const found = await run(context);
      if (found) log(`核对 ${name}：${found}`);
    } catch (error) {
      errors.push(name + '：' + (error instanceof Error ? error.message : String(error)));
    }
  return errors;
}

/** What a person has to look at in prepare's report.md: the blocking hits one by one, the many review hits counted. */
export function reportDigest(report: string): string[] {
  const section = (title: string) =>
    report
      .split(/^## /m)
      .find((part) => part.startsWith(title))
      ?.split('\n')
      .slice(1)
      .filter(Boolean) ?? [];
  const review = section('人工复核');
  const references = review.filter((line) => line.startsWith('引用 ')).length;
  const patterns = Map.groupBy(
    review.filter((line) => !line.startsWith('引用 ')),
    (line) => line.split(' ')[0],
  );
  return [
    // The first line is the counts.
    ...section('必须为 0')
      .slice(1)
      .map((hit) => '必须处理：' + hit),
    ...[...patterns].map(([name, hits]) => `通用模式：${name} ${hits.length} 处`),
    ...(references ? [`引用了不公开的文件：${references} 处`] : []),
    ...section('图片').map((path) => '图片：' + path),
  ];
}

/** The version files and the generated pages that differ from the base commit; anything else is a surprise. */
function changedFiles(tree: string): string[] {
  const changed = run(tree, 'git', 'status', '--porcelain', '-z', '-uall')
    .split('\0')
    .filter(Boolean)
    .map((entry) => entry.slice(3));
  const expected = (path: string) =>
    places.some((place) => place.path === path) ||
    generated.some((output) => (output.endsWith('/') ? path.startsWith(output) : path === output));
  const others = changed.filter((path) => !expected(path));
  if (others.length) throw Error('生成时改到了版本提交以外的文件：' + others.join('、'));
  return changed;
}

function commitVersion(tree: string, version: string, changed: string[]): string {
  const body = `CLI 版本号、README 的当前稳定版和官网版本改成 ${version}，官网页面重新生成（pnpm release cut）。没有跑测试。`;
  run(tree, 'git', 'add', '--', ...changed);
  run(tree, 'git', 'commit', '-q', '-m', `发布 ${version}`, '-m', body, '-m', 'Verified: none', '--', ...changed);
  return run(tree, 'git', 'rev-parse', 'HEAD').trim();
}

/**
 * Prepares the public snapshot of `commit` and prints where its report is, what in it needs a person, and what to
 * have confirmed next: with `announced`, also the Discord announcement printed before.
 */
function prepareSnapshot(options: CutOptions, steps: CutSteps, commit: string, announced: boolean): void {
  const { repo, log } = options;
  const { status, output } = steps.prepare(repo, commit);
  log(output);
  const report = /\S+\/report\.md/.exec(output)?.[0];
  if (report) {
    log(`报告 ${report}`);
    log(`要人看的：\n- 差异：${report.replace(/report\.md$/, 'diff.patch')}`);
    for (const line of reportDigest(readFileSync(join(repo, report), 'utf8'))) log('- ' + line);
  }
  if (status !== 0)
    throw Error(
      `版本提交 ${commit} 已经建好，公开快照没有备好。按上面的提示处理后重新运行本命令，版本已经写好就不会再多一个提交`,
    );
  const confirmed = announced ? '报告和上面的 Discord 公告全文' : '报告';
  if (report)
    log(
      `下一步：把 ${report.replace(/report\.md$/, 'message.txt')} 里的「待写」换成更新内容，连同${confirmed}交用户确认后再推送（kb/docs/public-snapshot.md）` +
        (announced ? '。公告确认后原样发出，不再问第二次' : ''),
    );
}

export async function cut(options: CutOptions, steps: CutSteps = realSteps, checks: CutCheck[] = cutChecks) {
  const { repo, version, dry, log } = options;
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) throw Error('需要 X.Y.Z 版本号');
  const git = (...args: string[]) => run(repo, 'git', ...args).trim();
  const base = git('rev-parse', '--verify', '--end-of-options', (options.ref ?? 'HEAD') + '^{commit}');
  const current = git('branch', '--show-current');
  // The version commit goes on the current branch only when it can: anywhere else it gets a branch of its own.
  const here = !!current && base === git('rev-parse', 'HEAD');
  const branch = here ? current : 'release/' + version;
  const tip = here ? base : git('for-each-ref', '--format=%(objectname)', 'refs/heads/' + branch);
  if (tip && tip !== base) throw Error(`分支 ${branch} 已经有了，要接着它做就用 --ref ${branch}`);
  const paths = [...places.map((place) => place.path), ...generated];
  const unfinished = here ? git('status', '--porcelain', '--', ...paths) : '';
  if (unfinished) throw Error('版本提交要改的文件有没提交的改动，先处理：\n' + unfinished);
  log(
    `${dry ? '预演 ' : ''}${version} ← ${short(base)}，放在 ${branch} 上。只看这个提交里的内容，工作区没提交的改动不算`,
  );

  const scratch = mkdtempSync(join(tmpdir(), 'vibench-cut-'));
  const tree = join(scratch, 'tree');
  let commit: string;
  try {
    git('worktree', 'add', '--detach', '--quiet', tree, base);
    const changelog = readFileSync(join(tree, CHANGELOG), 'utf8');
    log('更新说明\n' + notesFor(changelog, version));
    const [cli, ...others] = places;
    for (const place of others) versionAt(tree, place);
    if (compareSemver(version, versionAt(tree, cli)) < 0)
      throw Error(`${CLI} 已经是 ${versionAt(tree, cli)}，版本号不能往回走`);
    if (options.skipRelayCheck)
      log(`核对 ${relayCheck.name}：跳过（--skip-relay-check），没有确认线上的中转已经跟上 ${short(base)}`);
    const context: CutContext = {
      repo,
      tree,
      base,
      version,
      previous: previousStable(changelog, version),
      relayStatus: () => steps.relayStatus(repo),
      announcement: () => steps.announcement(tree, version),
    };
    const wanted = options.skipRelayCheck ? checks.filter((check) => check !== relayCheck) : checks;
    const errors = await failures(wanted, context, log);
    if (errors.length) throw Error('发布前核对没有通过\n' + errors.map((error) => '- ' + error).join('\n'));

    setVersion(tree, cli, version);
    for (const place of others) setVersion(tree, place, versionAt(tree, cli));
    log('生成官网页面');
    steps.install(tree);
    steps.site(tree);
    steps.docs(tree);
    const changed = changedFiles(tree);
    log(changed.length ? '改动\n' + changed.map((path) => '- ' + path).join('\n') : `已经是 ${version}，不用再提交`);
    if (dry) {
      log('预演结束，没有提交，没有准备公开快照');
      return { commit: undefined, changed };
    }
    commit = changed.length ? commitVersion(tree, version, changed) : base;
    if (commit !== base) {
      if (here) git('merge', '--ff-only', '--quiet', commit);
      else git('branch', '--force', branch, commit);
      log(`版本提交 ${commit}，在 ${branch} 上`);
    }
    log('准备公开快照');
    prepareSnapshot(options, steps, commit, existsSync(join(tree, DISCORD)));
    return { commit, changed };
  } finally {
    // It may not be there yet; the folder goes either way.
    spawnSync('git', ['worktree', 'remove', '--force', tree], { cwd: repo });
    rmSync(scratch, { recursive: true, force: true });
  }
}
