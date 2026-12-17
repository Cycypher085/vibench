// Test-only: the Server it is loaded into gives logins (password and passkey alike) a lifetime of
// VIBENCH_E2E_LOGIN_TTL_MS milliseconds instead of whole days, so a check can watch a login run out
// for real: the expiry timer of the open streams (apps/server/src/relay/streams.ts) and the cookie's Max-Age both follow
// the config. The harness loads it with BUN_OPTIONS=--preload; nothing in production does.
import { rewriteOnLoad } from './rewrite-on-load.ts';

const CONFIG_MODULE = /\/apps\/server\/src\/config\.ts$/;
const ttl = Number(process.env.VIBENCH_E2E_LOGIN_TTL_MS);

/** Both lifetimes: the password login's and, since API 6, the passkey login's (30 days). */
const LIFETIMES = ['parsed.VIBENCH_LOGIN_TTL_DAYS * DAY_MS', 'parsed.VIBENCH_PASSKEY_LOGIN_TTL_DAYS * DAY_MS'];

/** The config module's source with the login lifetimes replaced; throws when an expression is not found. */
export function withLoginTtl(source: string, ms: number): string {
  let changed = source;
  for (const expression of LIFETIMES) {
    const next = changed.replace(expression, String(ms));
    if (next === changed) throw new Error(`apps/server/src/config.ts no longer computes a login lifetime from ${expression}`);
    changed = next;
  }
  return changed;
}

if (Number.isInteger(ttl) && ttl > 0) rewriteOnLoad(CONFIG_MODULE, (source) => withLoginTtl(source, ttl));
