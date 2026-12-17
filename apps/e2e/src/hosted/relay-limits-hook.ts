// Test-only: the relay it is loaded into starts with some per-address limits raised
// (VIBENCH_E2E_RELAY_LIMITS, JSON of apps/relay/src/config.ts's keys), so one loopback address can
// stand for many: a device flood that only many addresses could make in production reaches the host.
// Per-host and global limits are whatever the check leaves them at. The harness loads it with
// NODE_OPTIONS=--import; nothing in production does.
import { registerHooks } from 'node:module';

const CONFIG_MODULE = /\/apps\/relay\/src\/config\.ts$/;
const limits = process.env.VIBENCH_E2E_RELAY_LIMITS;

/** The config module's source with its defaults changed at load; throws when they are not declared. */
export function withRelayLimits(source: string, json: string): string {
  if (!source.includes('export const defaults = {'))
    throw new Error('apps/relay/src/config.ts no longer declares its defaults');
  return `${source}\nObject.assign(defaults, ${JSON.stringify(JSON.parse(json))});\n`;
}

if (limits) {
  registerHooks({
    load(url, context, nextLoad) {
      const result = nextLoad(url, context);
      if (!CONFIG_MODULE.test(new URL(url).pathname)) return result;
      return { ...result, source: withRelayLimits(String(result.source), limits) };
    },
  });
}
