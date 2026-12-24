// Making a release the one the app site has: the page's archive, the switch, and an installation the way a user does it.
// For the steps of a stable release (stable-steps.ts) and `pnpm release switch-app` (switch.ts).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseBuild, parseRelease, sha256File } from './manifest.ts';
import { landing, repository, site } from './published.ts';
import { curl, look, pnpm, read, run, show } from './shell.ts';

/** Where `pnpm hosted` finds the app site. */
const target = ['--profile', 'app', '--host', 'vibench-hosted'];

/** The files of a release that its page has too. */
export interface ReleaseFiles {
  manifest: string;
  script: string;
}

export interface Page {
  archive: string;
  sha256: string;
  build: string;
  /** Its build.json, as the site serves it. */
  manifest: string;
  sandboxCsp: string;
}

/** The page's archive, when it has this digest and is of this commit and these files of the release. */
export function openPage(archive: string, sha256: string, build: string, files: ReleaseFiles): Page {
  if (sha256File(archive) !== sha256) throw Error('网页包 SHA-256 已改变');
  const text = run('tar', '-xOf', archive, './build.json');
  const manifest = JSON.parse(text);
  const release = parseRelease(read(files.manifest));
  if (
    manifest.build !== build ||
    manifest.apiVersion !== release.apiVersion ||
    manifest.tunnelVersion !== release.tunnelVersion ||
    manifest.files['release.json'] !== sha256File(files.manifest) ||
    manifest.files['install.sh'] !== sha256File(files.script)
  )
    throw Error('网页和安装包不一致');
  for (const [name, file] of [
    ['release.json', files.manifest],
    ['install.sh', files.script],
  ]) {
    const bytes = execFileSync('tar', ['-xOf', archive, './' + name]);
    if (createHash('sha256').update(bytes).digest('hex') !== sha256File(file))
      throw Error('网页包里的 ' + name + ' 和安装包的不是同一份');
  }
  return { archive: resolve(archive), sha256, build, manifest: text, sandboxCsp: manifest.sandboxCsp };
}

export function checkPolicy(headers: string, expected: string) {
  const values = headers.split(/\r?\n/).filter((line) => /^content-security-policy:/i.test(line));
  if (!expected || values.length !== 1 || values[0].split(':').slice(1).join(':').trim() !== expected)
    throw Error('线上沙箱 CSP 不匹配。请用户确认后由 deploy 会话应用 role，核对响应头后续做');
}

/** The sandbox site's headers are configured on its machine. A page that needs others would fail its probe. */
export const checkSandbox = (page: Page) =>
  checkPolicy(curl('-I', 'https://artifact.vibench.dev/frame.html'), page.sandboxCsp);

export const isServed = (page: Page) => curl(site + '/build.json') === page.manifest;

/** `pnpm hosted deploy` with this page; `flags` make it a rehearsal. */
export const deployPage = ({ archive, sha256 }: Page, ...flags: string[]) =>
  pnpm('hosted', 'deploy', ...target, '--yes', '--archive', archive, '--sha256', sha256, ...flags);

export const switchBack = (build: string) => pnpm('hosted', 'rollback', build, ...target, '--yes');

/**
 * Makes `page` the app site. Its machine takes a build once and keeps it when the probe fails, so the next try only
 * switches to it (kb/docs/deployment.md「发布事务」). When what it kept is another page of this commit, the site goes back.
 */
export function switchTo(page: Page): void {
  const status: { current: string | null; releases: string[] } = JSON.parse(pnpm('hosted', 'status', ...target));
  if (status.releases.includes(page.build)) switchBack(page.build);
  else deployPage(page);
  if (isServed(page)) return;
  if (status.current) switchBack(status.current);
  throw Error('发布机上的 ' + page.build + ' 和这份网页包不是同一份，app 站已切回 ' + status.current + '，先查清');
}

// Keep the body separate from curl's metadata. Only this exact download may be run.
export function fetchInstaller(file: string) {
  const [status, url, type] = look(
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

/**
 * Installs into a throwaway home inside `dir` and returns the contentId: the package `local`, or without it what a
 * user gets from the website now.
 */
export function tryInstall(dir: string, files: ReleaseFiles, local?: string): string {
  const home = mkdtempSync(join(resolve(dir), 'home-'));
  try {
    return installInHome(home, files, local);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

function installInHome(home: string, { manifest, script }: ReleaseFiles, local?: string): string {
  const root = join(home, '.vibench');
  const file = join(home, 'install.sh');
  if (local) copyFileSync(script, file);
  else fetchInstaller(file);
  if (sha256File(file) !== sha256File(script)) throw Error('安装脚本 SHA-256 与候选脚本不一致');
  show('sh', [file, '--no-setup', ...(local ? ['--package', resolve(local)] : [])], {
    env: { ...process.env, HOME: home, VIBENCH_HOME: root },
  });
  const { contentId } = parseBuild(read(join(root, 'current/build.json')));
  if (contentId !== parseRelease(read(manifest)).contentId) throw Error('安装后 contentId 不一致');
  return contentId;
}

/** The app site has this release, and the command on the website installs it. Returns the contentId. */
export function checkInstall(dir: string, files: ReleaseFiles): string {
  if (curl(site + '/release.json') !== read(files.manifest).trim()) throw Error('app 站清单不一致');
  return tryInstall(dir, files);
}
