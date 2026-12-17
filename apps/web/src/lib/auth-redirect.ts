export const LOGIN_PATH = '/login';
const HOME_PATH = '/';

/** The login page, remembering where the user wanted to go. */
export function loginPathFor(location: { pathname: string; search: string }): string {
  if (location.pathname === LOGIN_PATH) return LOGIN_PATH + location.search;
  const target = location.pathname + location.search;
  if (target === HOME_PATH) return LOGIN_PATH;
  return `${LOGIN_PATH}?${new URLSearchParams({ next: target })}`;
}

/** Where to go after logging in. Only paths of this site are followed. */
export function nextPathFrom(search: string): string {
  const next = new URLSearchParams(search).get('next');
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return HOME_PATH;
  if (next === LOGIN_PATH || next.startsWith(`${LOGIN_PATH}?`)) return HOME_PATH;
  return next;
}

/** "9 分 1 秒" for a Retry-After value; empty when there is nothing to wait for. */
export function formatWait(seconds: number | undefined): string {
  if (seconds === undefined || seconds <= 0) return '';
  const minutes = Math.floor(seconds / 60);
  const rest = Math.ceil(seconds % 60);
  if (minutes === 0) return `${rest} 秒`;
  if (rest === 0) return `${minutes} 分钟`;
  return `${minutes} 分 ${rest} 秒`;
}
