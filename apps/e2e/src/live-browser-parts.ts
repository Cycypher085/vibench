// The parts of src/live-browser.ts that need no browser.

/** The pairing link in what `vibench pair-link` prints. The output holds a one-time token: it is never repeated. */
export function pairLinkIn(output: string): string {
  const link = /https?:\/\/[^\s]+\/#offer=[A-Za-z0-9_-]+/.exec(output)?.[0];
  if (!link) throw new Error('没有在输出里找到配对链接');
  return link;
}

/**
 * The saved credential with a signature counter ahead of anything the host has seen. The host refuses a
 * counter that did not move, and a virtual authenticator forgets it when its browser closes; seconds
 * since 1970 move forward by themselves, so nothing has to be written back after a run.
 */
export function freshCredential<T extends { signCount: number }>(credential: T, now: number): T {
  return { ...credential, signCount: Math.floor(now / 1000) };
}

/** The heading of the hosted page when the web and the host differ in version (apps/web ConnectionGate). */
export const VERSION_STOP = '暂时不能使用';

/**
 * Why the hosted page stopped, from the page's text: the version banner above that heading, which names
 * both sides' API, tunnel and build. A passkey belongs to one site, so a site behind the host stays stopped.
 */
export function versionStop(origin: string, text: string): string {
  const banner = text
    .slice(0, Math.max(0, text.indexOf(VERSION_STOP)))
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && line !== '重新检查' && line !== 'VIBENCH');
  return [
    `${origin} 停用了：网页和主机的版本对不上，登录不了。`,
    ...banner.map((line) => `  ${line}`),
    '通行密钥只认建它的那个站点。live 跑 nightly 时用 nightly 上建的那把（--dir），见 kb/docs/live-browser.md。',
  ].join('\n');
}
