// Where the repository's packages are, from this experiment (E3: relative paths, no workspace).
// drizzle is imported from packages/sessions/node_modules so it is the very copy the package uses
// (pnpm's symlink resolves to the same real path for packages/coordinator and apps/server).
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = dirname(dirname(fileURLToPath(import.meta.url)));
export const REPO = resolve(HERE, '../../..');
export const EVIDENCE = join(REPO, 'tmp/2026-12-07-runtime-layering/rl-p3-sessions');
export const runtime =
  typeof (globalThis as { Bun?: unknown }).Bun === 'undefined'
    ? `node ${process.version}`
    : `bun ${(globalThis as unknown as { Bun: { version: string } }).Bun.version}`;
