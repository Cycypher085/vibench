import { copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { build, type InlineConfig } from 'vite';

// The sandbox site's two files (kb/plans/2026-11-10-design-session-artifact-pages.md「沙箱的壳」):
// sandbox/frame.html as it is, and sandbox/frame.ts bundled into one classic script, frame.js, with
// the hosted page's origin written in. The hosted build puts them in dist-hosted/sandbox/ when it is
// given a sandbox origin (vite.config.ts); the stories serve them at their own origin
// (.storybook/page-sandbox.ts).

const webRoot = path.resolve(import.meta.dirname, '..');

/** The shell's sources. */
const SHELL_SOURCE = path.join(webRoot, 'sandbox');

/** frame.ts for the hosted page at `appOrigin`, as frame.js in `outDir`: no imports, no hash (frame.html names it). */
function shellBundle(appOrigin: string, outDir: string, write: boolean): InlineConfig {
  return {
    configFile: false,
    envDir: false,
    root: webRoot,
    logLevel: 'warn',
    define: { __VIBENCH_APP_ORIGIN__: JSON.stringify(appOrigin) },
    build: {
      lib: {
        entry: path.join(SHELL_SOURCE, 'frame.ts'),
        formats: ['iife'],
        name: 'vibenchSandboxShell',
        fileName: () => 'frame.js',
      },
      outDir,
      emptyOutDir: false,
      copyPublicDir: false,
      write,
    },
  };
}

/** Writes the shell for the hosted page at `appOrigin` into `outDir` (dist-hosted/sandbox/). */
export async function writeSandboxShell(outDir: string, appOrigin: string): Promise<void> {
  mkdirSync(outDir, { recursive: true });
  await build(shellBundle(appOrigin, outDir, true));
  copyFileSync(path.join(SHELL_SOURCE, 'frame.html'), path.join(outDir, 'frame.html'));
}
