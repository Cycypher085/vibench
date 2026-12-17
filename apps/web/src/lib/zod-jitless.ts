import { config } from 'zod';

// The shared packages' schemas (@vibench/connection) run in the page with zod. On its first parse
// zod probes whether it may compile with `new Function`; under the hosted page's CSP (script-src
// 'self') the probe fails quietly but is still reported as a violation. Without JIT there is no probe.
// Imported first by the page's entries, before anything parses; `pnpm test:build` (its pairing
// case) reports the violation if an entry parses before this runs.
config({ jitless: true });
