// The hosted page's cookie jar for the host (kb/plans/2026-10-29-hosted-pwa-relay/tunnel.md「Web 连接、凭据和错误
// 语义」). The browser never sees these cookies: they come back in the tunnel's responses, the
// adapter reads them here and drops them from the Response. Only three names are kept, each on its
// own path: the login (`vibench_session`, Path=/, kept in IndexedDB) and the two passkey pre-auth
// cookies (Path=/api/auth/passkey, five minutes, in this tab's memory). Anything else, a Domain, or
// another path is dropped. HttpOnly / Secure / SameSite are read past: storage scripts can reach does
// not have those protections, whatever the attributes say.

export const SESSION_COOKIE = 'vibench_session';
const PREAUTH_COOKIES = ['vibench_preauth_login', 'vibench_preauth_register'] as const;
type PreauthName = (typeof PREAUTH_COOKIES)[number];
const PREAUTH_PATH = '/api/auth/passkey';
export const PREAUTH_TTL_MS = 5 * 60_000;

export interface HeldCookie {
  value: string;
  /** Epoch milliseconds; not sent from then on. */
  expiresAt: number;
}

export type CookieChange =
  | { kind: 'session'; value: string; expiresAt: number }
  | { kind: 'session_cleared' }
  | { kind: 'preauth'; name: PreauthName; value: string; expiresAt: number }
  | { kind: 'preauth_cleared'; name: PreauthName };

/** cookie-octet of RFC 6265, without the quotes form the server never uses. */
const VALUE = /^[\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]*$/;

/** One Set-Cookie header: the change it makes to the jar, or undefined when it is not one of ours. */
export function readSetCookie(header: string, now: number): CookieChange | undefined {
  const [pair, ...attributes] = header.split(';');
  const equals = pair!.indexOf('=');
  if (equals < 1) return undefined;
  const name = pair!.slice(0, equals).trim();
  const value = pair!.slice(equals + 1).trim();
  if (!VALUE.test(value)) return undefined;
  const session = name === SESSION_COOKIE;
  const preauth = (PREAUTH_COOKIES as readonly string[]).includes(name);
  if (!session && !preauth) return undefined;

  let path: string | undefined;
  let maxAge: number | undefined;
  let expires: number | undefined;
  for (const attribute of attributes) {
    const at = attribute.indexOf('=');
    const key = (at < 0 ? attribute : attribute.slice(0, at)).trim().toLowerCase();
    const raw = at < 0 ? '' : attribute.slice(at + 1).trim();
    if (key === 'domain') return undefined;
    if (key === 'path') path = raw;
    else if (key === 'max-age') {
      if (!/^-?\d+$/.test(raw)) return undefined;
      maxAge = Number(raw);
    } else if (key === 'expires') {
      const parsed = Date.parse(raw);
      if (Number.isNaN(parsed)) return undefined;
      expires = parsed;
    }
  }
  if (path !== (session ? '/' : PREAUTH_PATH)) return undefined;
  // Max-Age wins over Expires (RFC 6265 5.3); the server always says one of them.
  const expiresAt = maxAge !== undefined ? now + maxAge * 1000 : expires;
  if (expiresAt === undefined) return undefined;
  const cleared = expiresAt <= now || value === '';
  if (session) return cleared ? { kind: 'session_cleared' } : { kind: 'session', value, expiresAt };
  const preauthName = name as PreauthName;
  if (cleared) return { kind: 'preauth_cleared', name: preauthName };
  return { kind: 'preauth', name: preauthName, value, expiresAt: Math.min(expiresAt, now + PREAUTH_TTL_MS) };
}

/** The Cookie header for a request to `path`: the login everywhere, the pre-auth cookies under their path. */
export function cookieHeader(
  path: string,
  session: HeldCookie | undefined,
  preauth: ReadonlyMap<string, HeldCookie>,
  now: number,
): string | undefined {
  const pairs: string[] = [];
  if (session && session.expiresAt > now) pairs.push(`${SESSION_COOKIE}=${session.value}`);
  const pathname = path.split('?')[0]!;
  if (pathname === PREAUTH_PATH || pathname.startsWith(`${PREAUTH_PATH}/`)) {
    for (const name of PREAUTH_COOKIES) {
      const held = preauth.get(name);
      if (held && held.expiresAt > now) pairs.push(`${name}=${held.value}`);
    }
  }
  return pairs.length ? pairs.join('; ') : undefined;
}
