import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join, basename } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { releaseSnapshot } from './snapshot.ts';
import {
  archiveName,
  compareSemver,
  isSemver,
  parseBuild,
  parseRelease,
  releaseFileFor,
  sha256File,
  type BuildManifest,
  type ReleaseManifest,
} from './manifest.ts';

const repository = 'reorx/vibench';
const site = 'https://app.vibench.dev';
const landing = 'https://vibench.dev/install.sh';
const host = ['--profile', 'app', '--host', 'vibench-hosted', '--yes'];
const read = (path: string) => readFileSync(path, 'utf8');
const run = (cmd: string, ...args: string[]) =>
  execFileSync(cmd, args, {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim();
const pnpm = (...args: string[]) => run('pnpm', '-s', ...args);
const gh = (...args: string[]) => run('gh', 'release', ...args, '--repo', repository);
const curl = (...args: string[]) =>
  run('curl', '-fsS', '--proto', '=https', '--connect-timeout', '10', '--max-time', '30', ...args);
const valid = (v: string) => /^\d+\.\d+\.\d+$/.test(v) && isSemver(v);
const unpack = (path: string) => parseBuild(run('tar', '-xOf', path, 'build.json'));

export function notesFor(text: string, version: string) {
  const sections = text
    .replaceAll('\r', '')
    .split(/^## /m)
    .slice(1)
    .filter((s) => s.split('\n')[0] === version);
  const notes = sections[0]?.split('\n').slice(1).join('\n').trim();
  if (!notes || sections.length !== 1) throw Error('CHANGELOG.md 需要唯一的 ## ' + version + ' 和更新说明');
  return notes;
}

export function candidateProblems(path: string, r: ReleaseManifest, b: BuildManifest, live?: BuildManifest) {
  const errors: string[] = [];
  if (sha256File(path) !== r.sha256 || statSync(path).size !== r.size) errors.push('包的 SHA-256 或大小不符');
  if (
    b.contentId !== r.contentId ||
    b.build !== r.build ||
    (live && (live.contentId !== b.contentId || live.build !== b.build))
  )
    errors.push('contentId 或来源提交不符');
  if (!b.signing) errors.push('没有签名');
  if (b.testOnly) errors.push('测试包');
  if (!b.files['app/Vibench.app/Contents/Info.plist']) errors.push('缺少 Vibench.app');
  return errors;
}

const fields = ['apiVersion', 'tunnelVersion', 'protocolVersion', 'migrations'] as const;
type Compatibility = Pick<BuildManifest, (typeof fields)[number]>;
function compatibilityAt(sha: string): Compatibility {
  const constant = (file: string, key: string) => {
    const match = run('git', 'show', sha + ':' + file).match(new RegExp('export const ' + key + '\\s*=\\s*(\\d+);'));
    if (!match) throw Error('无法读取 ' + key);
    return Number(match[1]);
  };
  return {
    apiVersion: constant('packages/connection/src/version.ts', 'API_VERSION'),
    tunnelVersion: constant('packages/connection/src/version.ts', 'TUNNEL_VERSION'),
    protocolVersion: constant('packages/protocol/src/common.ts', 'PROTOCOL_VERSION'),
    migrations: run('git', 'ls-tree', '--name-only', sha + ':apps/server/drizzle')
      .split('\n')
      .filter((name) => /^\d{14}_/.test(name)).length,
  };
}
export function changes(b: Compatibility, old: BuildManifest | undefined, fix: boolean) {
  const diff = fields.filter((k) => old?.[k] !== b[k]);
  if (fix && (!old || diff.length)) throw Error('不能发修复版，缺少基准或发生变更 ' + diff.join(', '));
  return (
    fields.map((k) => k + ' ' + (old ? old[k] + ' → ' : '') + b[k]).join('，') +
    '。' +
    (!old
      ? '首次发布，手机需配套版本'
      : diff.some((k) => k === 'apiVersion' || k === 'tunnelVersion')
        ? '手机需配套升级'
        : '手机兼容')
  );
}

const steps = [
  'verify',
  'checks',
  'web',
  'rehearse',
  'accept',
  'draft',
  'upload',
  'digests',
  'public',
  'deploy',
  'external',
] as const;
type Step = (typeof steps)[number];
export interface State {
  done?: Step;
  source?: string;
  web?: { archive: string; sha256: string };
  hashes?: Record<string, string>;
  previous?: string;
}
export async function publish(state: State, save: (s: State) => void, execute: (step: Step) => Promise<void>) {
  for (const step of steps.slice(state.done ? steps.indexOf(state.done) + 1 : 0)) {
    console.error('执行 ' + step);
    await execute(step);
    state.done = step;
    save(state);
  }
}

export function withdraw(
  version: string,
  versions: string[],
  rollback: (v: string) => void,
  hide: (v: string) => void,
) {
  if (versions[0] !== version || !versions[1]) throw Error('只能撤回最新稳定版，且必须有上一个稳定版');
  rollback(versions[1]);
  hide(version);
}

interface Release {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  target_commitish: string;
  assets: { name: string; digest: string }[];
}
function releases(): Release[] {
  return JSON.parse(run('gh', 'api', '--paginate', '--slurp', 'repos/' + repository + '/releases?per_page=100')).flat();
}
function assets(tag: string, target: string, files: string[], upload: boolean) {
  const release = releases().find((r) => r.tag_name === tag);
  if (!release || release.prerelease) throw Error('找不到可发布的 ' + tag);
  if (release.target_commitish !== target) throw Error('Release 目标与公开快照不符');
  if (release.assets.some((a) => !files.some((f) => basename(f) === a.name))) throw Error('Release 含有额外文件');
  for (const file of files) {
    const asset = release.assets.find((a) => a.name === basename(file));
    if (asset?.digest === 'sha256:' + sha256File(file)) continue;
    if (!upload || !release.draft) throw Error('GitHub 摘要不符 ' + file);
    gh('upload', tag, file, '--clobber');
  }
}
function hostedChecks(sha: string, dir: string, fix: boolean) {
  const logs = 'tmp/deploy-all';
  if (
    !fix &&
    existsSync(logs) &&
    readdirSync(logs).some((name) => {
      if (!name.startsWith(sha.slice(0, 9) + '.log.')) return false;
      const log = read(join(logs, name));
      return (
        log.includes('archiving ' + sha) &&
        log.includes('构建前检查：pnpm test:hosted') &&
        log.includes('Verified: hosted')
      );
    })
  )
    return;
  const tree = mkdtempSync(join(dir, 'checks-'));
  run('git', 'worktree', 'add', '--detach', tree, sha);
  try {
    for (const name of ['.pc_env', 'apps/web/.env']) if (existsSync(name)) copyFileSync(name, join(tree, name));
    for (const args of [['install', '--frozen-lockfile'], ['test:hosted']])
      execFileSync('pnpm', args, { cwd: tree, stdio: 'inherit' });
  } finally {
    run('git', 'worktree', 'remove', '--force', tree);
  }
}
async function confirm(prompt: string) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    if (!process.stdin.isTTY || (await rl.question(prompt + ' [yes] ')) !== 'yes')
      throw Error('尚未确认，重新运行可继续');
  } finally {
    rl.close();
  }
}

// Keep the body separate from curl's metadata. Only this exact download may be run.
function fetchInstaller(file: string) {
  const [status, url, type] = run(
    'curl',
    '-q',
    '-sS',
    '--proto',
    '=https',
    '--connect-timeout',
    '10',
    '--max-time',
    '30',
    '-L',
    '--max-redirs',
    '1',
    '-w',
    '%{http_code}\n%{url_effective}\n%{content_type}',
    landing,
    '-o',
    file,
  ).split('\n');
  if (status !== '200') throw Error('安装地址返回 HTTP ' + status);
  if (url !== site + '/install.sh') throw Error('安装地址未跳转到 ' + site + '/install.sh');
  const mime = type?.split(';')[0].trim().toLowerCase();
  if (!mime || mime.includes('html')) throw Error('安装脚本 Content-Type 无效：' + (type || '缺失'));
  const body = read(file);
  if (!body.startsWith('#!/bin/sh\n')) throw Error('缺少安装脚本的 #!/bin/sh shebang');
  if (!body.split('\n').includes('downloads=https://github.com/' + repository + '/releases/download'))
    throw Error('缺少 Vibench 安装脚本的 GitHub 下载地址');
}

function install(dir: string, script: string, r: ReleaseManifest, local: boolean) {
  const home = mkdtempSync(join(dir, 'home-'));
  try {
    installInHome(home, dir, script, r, local);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

function installInHome(home: string, dir: string, script: string, r: ReleaseManifest, local: boolean) {
  const root = join(home, '.vibench');
  const file = join(home, 'install.sh');
  if (local) copyFileSync(script, file);
  else fetchInstaller(file);
  if (sha256File(file) !== sha256File(script)) throw Error('安装脚本 SHA-256 与候选脚本不一致');
  execFileSync('sh', [file, '--no-setup', ...(local ? ['--package', join(dir, r.archive)] : [])], {
    env: { ...process.env, HOME: home, VIBENCH_HOME: root },
    stdio: 'inherit',
  });
  if (parseBuild(read(join(root, 'current/build.json'))).contentId !== r.contentId)
    throw Error('安装后 contentId 不一致');
}
export function checkPolicy(headers: string, expected: string) {
  const values = headers.split(/\r?\n/).filter((line) => /^content-security-policy:/i.test(line));
  if (!expected || values.length !== 1 || values[0].split(':').slice(1).join(':').trim() !== expected)
    throw Error('线上沙箱 CSP 不匹配。请用户确认后由 deploy 会话应用 role，核对响应头后续做');
}
function current() {
  return parseRelease(curl(site + '/release.json'));
}
function priorBuild(version: string) {
  const url = 'https://github.com/' + repository + '/releases/download/v' + version + '/';
  const r = parseRelease(curl('-L', url + 'release.json'));
  if (r.version !== version || r.channel !== 'stable') throw Error('基准清单不符');
  const file = join('tmp/release', version, r.archive);
  const bytes = existsSync(file)
    ? readFileSync(file)
    : execFileSync('curl', ['-fsSL', '--proto', '=https', '--max-time', '900', url + r.archive], {
        maxBuffer: 256 * 1024 * 1024,
      });
  if (createHash('sha256').update(bytes).digest('hex') !== r.sha256) throw Error('基准包 SHA-256 不符');
  const b = parseBuild(
    execFileSync('tar', ['-xzOf', '-', 'build.json'], { input: bytes, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }),
  );
  if (b.build !== r.build || b.contentId !== r.contentId) throw Error('基准包不符');
  return b;
}

export async function stable(
  command: 'stable' | 'withdraw',
  version: string,
  ref: string | undefined,
  dry: boolean,
  yes: boolean,
) {
  if (!valid(version)) throw Error('需要 X.Y.Z 版本号');
  const tag = 'v' + version;
  const dir = join(process.cwd(), 'tmp/release', version);
  const checkpoint = join(dir, 'state.json');
  const state: State = existsSync(checkpoint) ? JSON.parse(read(checkpoint)) : {};
  const save = (s: State) => {
    writeFileSync(checkpoint + '.tmp', JSON.stringify(s, null, 2));
    renameSync(checkpoint + '.tmp', checkpoint);
  };
  const errors: string[] = [];
  function check(label: string, action: () => void) {
    try {
      action();
    } catch (e) {
      errors.push(label + ' ' + (e instanceof Error ? e.message : String(e)).split('\n')[0]);
    }
  }
  let all: Release[] = [];
  check('GitHub', () => {
    run('gh', 'auth', 'status', '--active', '--hostname', 'github.com');
    if (run('gh', 'repo', 'view', repository, '--json', 'visibility', '--jq', '.visibility') !== 'PUBLIC')
      throw Error(repository + ' 尚未公开');
    all = releases();
  });
  const versions = all
    .filter((r) => !r.draft && !r.prerelease && r.tag_name.startsWith('v'))
    .map((r) => r.tag_name.slice(1))
    .filter(valid)
    .sort((a, b) => compareSemver(b, a));
  if (command === 'withdraw') {
    if (errors.length) throw Error(errors.join('\n'));
    withdraw(
      version,
      versions,
      (previous) => {
        const target = priorBuild(previous);
        const app = current();
        if (app.version === version) pnpm('hosted', 'rollback', target.build, ...host);
        else if (app.version !== previous) throw Error('app 站不是要撤回的版本');
        if (current().contentId !== target.contentId) throw Error('回滚后 app 清单不符');
      },
      () => gh('edit', tag, '--prerelease'),
    );
    console.log('已撤回 ' + version + '，app 恢复到 ' + versions[1]);
    return;
  }
  const notes = notesFor(read('CHANGELOG.md'), version);
  const bin = join(homedir(), '.vibench/bin/vibench');
  const live = ref ? undefined : JSON.parse(run(bin, 'status', '--json'));
  const sha: string = ref ? run('git', 'rev-parse', '--verify', '--end-of-options', ref + '^{commit}') : live.build;
  if (!/^[a-f0-9]{40}$/.test(sha)) throw Error('来源提交无效');
  console.log((dry ? '预演 ' : '发布 ') + tag + ' ← ' + sha + ' ' + (ref ?? live.version) + '\n' + notes);
  if (live) {
    const days = (Date.now() - lstatSync(join(live.home, 'current')).mtimeMs) / 86400000;
    console.log('live 本次切换后 ' + days.toFixed(1) + ' 天' + (days < 3 ? '，建议至少三天' : ''));
  }
  console.log(
    '验包 → 托管检查 → 构建 app → 本机演练 → 表一确认 → GitHub 草稿、上传和摘要核对 → 核对线上沙箱 CSP → 公开标签和发布包 → 更新 app → 核对安装跳转和脚本内容 → 外部安装',
  );
  let target = '',
    tree = '';
  check('公开来源', () => {
    ({ target, tree } = releaseSnapshot(sha));
  });
  function recheckSnapshot() {
    const current = releaseSnapshot(sha);
    if (current.target !== target || current.tree !== tree) throw Error('公开快照已变化');
  }
  function checkTag() {
    if (run('gh', 'api', 'repos/' + repository + '/git/ref/tags/' + tag, '--jq', '.object.sha') !== target)
      throw Error('公开标签指向错误');
  }
  function requireFreeTag() {
    const refs: { ref: string }[] = JSON.parse(
      run('gh', 'api', 'repos/' + repository + '/git/matching-refs/tags/' + tag),
    );
    if (refs.some((entry) => entry.ref === 'refs/tags/' + tag)) throw Error('远端已存在 ' + tag);
  }
  const existing = all.find((r) => r.tag_name === tag);
  check('标签核对', existing && !existing.draft ? checkTag : requireFreeTag);
  if (existing && (!state.hashes || existing.prerelease || existing.target_commitish !== target))
    errors.push('不能覆盖已有 Release');
  const previous = versions.find((v) => v !== version);
  if (previous && compareSemver(version, previous) <= 0) errors.push('版本必须高于 ' + previous);
  if (state.done && state.previous !== previous) errors.push('上一个稳定版已变更');
  let old: BuildManifest | undefined;
  if (previous)
    check('上一个稳定版', () => {
      old = priorBuild(previous);
      const app = current();
      if (app.contentId !== old.contentId && !(existing && !existing.draft && app.version === version))
        throw Error('app 与上一个稳定版不一致');
      if (old.build === sha) throw Error('网页按提交保存，不能复用同一个提交');
    });
  if (ref) {
    if (!previous || version.split('.').slice(0, 2).join('.') !== previous.split('.').slice(0, 2).join('.'))
      errors.push('急修必须来自上一稳定版的同一系列');
    if (old)
      check('急修来源', () => {
        run('git', 'merge-base', '--is-ancestor', old!.build, sha);
        console.log(changes(compatibilityAt(sha), old, true));
      });
  }
  const sourceDir = ref ? join(dir, 'source') : join(process.cwd(), 'tmp/releases/vibench');
  const source = join(sourceDir, archiveName(ref ? version : live.version));
  if (ref && !existsSync(releaseFileFor(source))) {
    if (dry || errors.length) {
      console.log('急修将另行构建并比较接口、隧道、协议、迁移，运行完整托管检查');
      if (errors.length) throw Error(errors.join('\n'));
      return;
    }
    pnpm('release', 'build', '--ref', sha, '--version', version, '--out', sourceDir);
  }
  const original = parseRelease(read(releaseFileFor(source)));
  if (live) {
    const installed = parseRelease(read(join(live.home, 'current/release.json')));
    if (installed.sha256 !== original.sha256 || installed.version !== live.version || installed.build !== sha)
      errors.push('live 安装清单与来源包的版本、提交或 SHA-256 不一致');
  }
  const build = unpack(source);
  if (original.build !== sha || original.version !== (ref ? version : live.version))
    errors.push('来源包版本或提交不符');
  errors.push(
    ...candidateProblems(
      source,
      original,
      build,
      live ? parseBuild(read(join(live.home, 'current/build.json'))) : undefined,
    ),
  );
  console.log('SHA-256 ' + original.sha256);
  check('兼容性', () => console.log(changes(build, old, !!ref)));
  const key = JSON.stringify({ sha, target, tree, sha256: original.sha256, notes, ref });
  if ((state.done || state.source) && state.source !== key) errors.push('断点与来源、公开快照或说明不一致');
  if (errors.length) throw Error('发布条件未满足\n' + errors.join('\n'));
  if (dry) return;
  mkdirSync(dir, { recursive: true });
  state.source = key;
  state.previous = previous;
  const r: ReleaseManifest = {
    ...original,
    channel: 'stable',
    version,
    archive: archiveName(version),
    notes,
    apiVersion: build.apiVersion,
    tunnelVersion: build.tunnelVersion,
    ...(!ref ? { promotedFrom: original.version } : {}),
  };
  const archive = join(dir, r.archive);
  const manifest = join(dir, 'release.json');
  const script = join(dir, 'install.sh');
  const sums = join(dir, 'SHA256SUMS');
  const files = [archive, manifest, script, sums];
  const hashes = () => Object.fromEntries([...files, releaseFileFor(archive)].map((f) => [basename(f), sha256File(f)]));
  function validate() {
    if (JSON.stringify(hashes()) !== JSON.stringify(state.hashes) || sha256File(archive) !== original.sha256)
      throw Error('候选文件 SHA-256 已改变');
    if (state.web && sha256File(state.web.archive) !== state.web.sha256) throw Error('网页包 SHA-256 已改变');
  }
  if (state.hashes) validate();
  const webArgs = () => ['hosted', 'deploy', ...host, '--archive', state.web!.archive, '--sha256', state.web!.sha256];
  await publish(state, save, async (step) => {
    switch (step) {
      case 'verify':
        copyFileSync(source, archive);
        writeFileSync(manifest, JSON.stringify(r, null, 2) + '\n');
        copyFileSync(manifest, releaseFileFor(archive));
        writeFileSync(script, execFileSync('git', ['show', sha + ':deploy/release/install.sh']));
        writeFileSync(sums, [archive, manifest, script].map((f) => sha256File(f) + '  ' + basename(f) + '\n').join(''));
        pnpm('release', 'verify', archive, '--release', manifest);
        state.hashes = hashes();
        break;
      case 'checks':
        hostedChecks(sha, dir, !!ref);
        break;
      case 'web': {
        const web = JSON.parse(
          pnpm('hosted', 'build', '--profile', 'app', '--ref', sha, '--release', manifest, '--install-script', script),
        );
        const m = JSON.parse(run('tar', '-xOf', web.archive, './build.json'));
        if (
          m.build !== sha ||
          m.apiVersion !== build.apiVersion ||
          m.tunnelVersion !== build.tunnelVersion ||
          m.files['release.json'] !== sha256File(manifest) ||
          m.files['install.sh'] !== sha256File(script)
        )
          throw Error('网页和安装包不一致');
        state.web = web;
        break;
      }
      case 'rehearse':
        pnpm(...webArgs(), '--local-target', join(process.cwd(), 'tmp/releases/rehearsal', version));
        install(dir, script, r, true);
        break;
      case 'accept':
        console.log(
          '复制候选 tar 和同名 .release.json 到测试机长期账号，在所在目录执行 vibench upgrade --from ' +
            r.archive +
            '\n' +
            dir,
        );
        if (yes) throw Error('--yes 不能跳过表一');
        await confirm('表一全部通过？');
        break;
      case 'draft':
        validate();
        recheckSnapshot();
        if (!existing) gh('create', tag, '--draft', '--target', target, '--title', tag, '--notes=' + notes);
        break;
      case 'upload':
        assets(tag, target, files, true);
        break;
      case 'digests':
        assets(tag, target, files, false);
        break;
      case 'public':
        validate();
        assets(tag, target, files, false);
        console.log('请先核对沙箱响应头。如需应用 role，由 deploy 会话经用户确认后操作。');
        checkPolicy(
          curl('-I', 'https://artifact.vibench.dev/frame.html'),
          JSON.parse(run('tar', '-xOf', state.web!.archive, './build.json')).sandboxCsp,
        );
        if (!yes) await confirm('确认推送 ' + tag + '、公开 GitHub Release 并更新 app 站？');
        recheckSnapshot();
        if (!existing || existing.draft) {
          requireFreeTag();
          gh('edit', tag, '--draft=false', '--target', target);
        }
        break;
      case 'deploy':
        validate();
        assets(tag, target, files, false);
        if (!releases().some((r) => r.tag_name === tag && !r.draft && !r.prerelease))
          throw Error('GitHub 尚未公开 ' + tag);
        checkTag();
        recheckSnapshot();
        pnpm(...webArgs());
        break;
      case 'external':
        console.error('app 站已切换。若安装地址或脚本未就绪，请在站点部署正确跳转后重跑原命令，从 deploy 断点续做。');
        validate();
        if (curl(site + '/release.json') !== read(manifest).trim()) throw Error('app 站清单不一致');
        install(dir, script, r, false);
        break;
    }
  });
  console.log(
    '已核对 ' +
      tag +
      '。更新中转稳定版样例，' +
      (ref ? '清理急修分支' : '递增 CLI 次版本') +
      '，全新账号表二通过后再通知受邀者。',
  );
}
