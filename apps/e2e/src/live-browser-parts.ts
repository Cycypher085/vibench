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
