// `pnpm install-local`: puts the compiled command line at <home>/bin/vibench on this Mac, the path the
// dev Server's session notes give agents. The home is VIBENCH_HOME, by default ~/.vibench.dev: a
// development checkout never installs into the production ~/.vibench, which belongs to live (its
// deployment installs there itself). For the main device, whose Dispatcher was not installed by the
// install script; a paired device gets the command line from that script.
// Usage: bun scripts/install-local.ts [<binary>]   (default: dist/vibench, written by `pnpm build`)
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { resolveVibenchHome } from '@vibench/home';
import { installLocal } from './install.ts';

try {
  const source = resolve(process.argv[2] ?? join(import.meta.dirname, '../dist/vibench'));
  const home = resolveVibenchHome({ VIBENCH_HOME: process.env.VIBENCH_HOME || '~/.vibench.dev' }, homedir());
  console.log(installLocal(source, { home }));
} catch (error) {
  console.error(`install-local: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
