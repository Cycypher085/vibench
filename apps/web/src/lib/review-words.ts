// How files to review are said in a line, wherever they wait for the user. Runs in the service worker as well
// (lib/push-notice.ts): no imports.

/** The files of one request: the first by its title, the others by their number. */
export function reviewTitle(title: string, count: number): string {
  return count > 1 ? `${title}，另有 ${count - 1} 个文件` : title;
}

/** 「要你看：…」, over a file that waits. */
export function askWords({ forUser }: { forUser: string | null }): string {
  return forUser ? `要你看：${forUser}` : '没写要你看什么';
}
