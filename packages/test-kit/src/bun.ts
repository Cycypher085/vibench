// @vibench/test-kit under `bun test` (the "bun" export condition; Vitest resolves src/vitest.ts). The tests are
// written against Vitest; Bun answers `vitest` with its own bun:test, which in 1.4.2 lacks or differs on a few
// things. Each is filled in by the module named below; everything else is Bun's own. What is covered and why:
// kb/plans/2026-12-07-runtime-layering/server-on-bun.md (B8, M10) and this package's AGENTS.md.
export * from 'bun:test';
export { expect } from './expect.ts';
export { afterAll, afterEach, describe, it, test } from './suite.ts';
export { vi } from './timers.ts';
