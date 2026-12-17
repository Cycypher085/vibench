// Preload for `bun test` (bunfig.toml `[test] preload`): Bun's fetch sends even http://127.0.0.1 through
// HTTP_PROXY when the environment has one, and the tests talk to their own servers on 127.0.0.1 (rl-p4-bunrun,
// new difference 5). Node's fetch ignores HTTP_PROXY, so Vitest needs nothing.
import { withLoopback } from './no-proxy.ts';

process.env.NO_PROXY = withLoopback(process.env.NO_PROXY);
if (process.env.no_proxy !== undefined) process.env.no_proxy = withLoopback(process.env.no_proxy);
