// Test-only: the Server it is loaded into counts a passkey login's user verification for
// VIBENCH_E2E_VERIFY_WINDOW_MS milliseconds instead of five minutes (kb/docs/server-api.md「敏感操作与
// 补验」), so a check can let it run out and watch the hosted page ask for Face ID before a sensitive
// operation. The window is one constant in apps/server/src/auth/service.ts, which the passkey service
// imports. The harness loads it with BUN_OPTIONS=--preload; nothing in production does.
import { rewriteOnLoad } from './rewrite-on-load.ts';

const SERVICE_MODULE = /\/apps\/server\/src\/auth\/service\.ts$/;
const EXPRESSION = 'export const PASSKEY_VERIFICATION_WINDOW_MS = 5 * 60 * 1000;';
const window = Number(process.env.VIBENCH_E2E_VERIFY_WINDOW_MS);

/** The auth service's source with the verification window replaced; throws when the expression is not found. */
export function withVerifyWindow(source: string, ms: number): string {
  const changed = source.replace(EXPRESSION, `export const PASSKEY_VERIFICATION_WINDOW_MS = ${ms};`);
  if (changed === source) throw new Error(`apps/server/src/auth/service.ts no longer says ${EXPRESSION}`);
  return changed;
}

if (Number.isInteger(window) && window > 0) rewriteOnLoad(SERVICE_MODULE, (source) => withVerifyWindow(source, window));
