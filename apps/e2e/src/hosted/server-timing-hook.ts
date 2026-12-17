// Test-only: shorter Server timings, for checks that would otherwise sit out the real ones. Each is
// replaced in the Server's source as it loads, and only when its variable is set:
// - VIBENCH_E2E_RECHECK_MS: open streams are pinged, and their logins checked again, this often instead
//   of every 15 seconds (config.ts; relay/streams.ts takes its recheck from the same constant), so a
//   check can watch a login removed behind the Server's back (an offline password change) end them.
// - VIBENCH_E2E_LINGER_MS: after a logout or a version mismatch the host closes a channel the device
//   keeps open after this long instead of 5 seconds (relay/data.ts DATA_LIMITS.lingerMs).
// - VIBENCH_E2E_DIRECT_ANONYMOUS_MS: the direct listener closes an anonymous channel after this
//   long instead of one minute (relay/direct.ts DIRECT_LIMITS.anonymousMs).
// The harness loads it with BUN_OPTIONS=--preload (src/tunnel/harness.ts serverHooks); nothing in
// production does. test/server-timing-hook.test.ts checks the expressions against the Server's source.
import { rewriteOnLoad } from './rewrite-on-load.ts';

export interface Timing {
  env: string;
  /** The Server module, from the repository root. */
  module: string;
  expression: string;
  replacement: (ms: number) => string;
}

export const TIMINGS: Timing[] = [
  {
    env: 'VIBENCH_E2E_RECHECK_MS',
    module: 'apps/server/src/config.ts',
    expression: 'const STREAM_PING_MS = 15_000;',
    replacement: (ms) => `const STREAM_PING_MS = ${ms};`,
  },
  {
    env: 'VIBENCH_E2E_LINGER_MS',
    module: 'apps/server/src/relay/data.ts',
    expression: '  lingerMs: 5000,',
    replacement: (ms) => `  lingerMs: ${ms},`,
  },
  {
    env: 'VIBENCH_E2E_DIRECT_ANONYMOUS_MS',
    module: 'apps/server/src/relay/direct.ts',
    expression: 'anonymousMs: 60_000,',
    replacement: (ms) => `anonymousMs: ${ms},`,
  },
];

/** The module's source with the timing replaced; throws when the expression is not in it exactly once. */
export function withTiming(source: string, timing: Timing, ms: number): string {
  const parts = source.split(timing.expression);
  if (parts.length !== 2) throw new Error(`${timing.module} no longer says ${timing.expression.trim()} exactly once`);
  return parts.join(timing.replacement(ms));
}

for (const timing of TIMINGS) {
  const ms = Number(process.env[timing.env]);
  if (Number.isInteger(ms) && ms > 0)
    rewriteOnLoad(new RegExp(`/${timing.module.replaceAll('.', '\\.')}$`), (source) => withTiming(source, timing, ms));
}
