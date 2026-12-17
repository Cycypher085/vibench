// Test-only: the process it is loaded into (the Server, or the hosted Web's build) reports another API
// version, so a check can play a host older or newer than the hosted Web for real: the versions the
// two ends exchange inside the tunnel come from the code each runs. The harness loads it into the
// Server with BUN_OPTIONS=--preload, and the build imports its rewrite; nothing in production does.
import { rewriteOnLoad } from './rewrite-on-load.ts';

export const VERSION_MODULE = /\/packages\/connection\/src\/version\.ts$/;
const asked = Number(process.env.VIBENCH_E2E_API_VERSION);

/** The version module's source with API_VERSION replaced; throws when the declaration is not found. */
export function withApiVersion(source: string, version: number): string {
  const changed = source.replace(/export const API_VERSION = \d+;/, `export const API_VERSION = ${version};`);
  if (changed === source) throw new Error('packages/connection/src/version.ts no longer declares API_VERSION');
  return changed;
}

if (Number.isInteger(asked) && asked > 0) rewriteOnLoad(VERSION_MODULE, (source) => withApiVersion(source, asked));
