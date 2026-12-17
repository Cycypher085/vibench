// Builds the hosted Web with Vite's own API and the Web's own config, plus one test-only plugin:
// API_VERSION replaced by VIBENCH_E2E_API_VERSION, for a hosted Web newer than its host. Run by
// web.ts as `node build-web.ts <outDir>` with the hosted build's environment; never for a release.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { VERSION_MODULE, withApiVersion } from './version-hook.ts';

const WEB_DIR = process.env.VIBENCH_E2E_WEB_DIR ?? resolve(import.meta.dirname, '..', '..', '..', 'web');
const VITE = join(WEB_DIR, 'node_modules', 'vite', 'dist', 'node', 'index.js');
if (!existsSync(VITE)) throw new Error(`no vite at ${VITE}: run pnpm install`);
// Typed by hand: vite is the Web's dependency, not this package's.
const { build } = (await import(pathToFileURL(VITE).href)) as { build(config: Record<string, unknown>): Promise<unknown> };
const version = Number(process.env.VIBENCH_E2E_API_VERSION);

await build({
  configFile: join(WEB_DIR, 'vite.config.ts'),
  root: WEB_DIR,
  mode: 'hosted',
  logLevel: 'warn',
  build: { outDir: resolve(process.argv[2]!), emptyOutDir: true },
  plugins: [
    {
      name: 'vibench-e2e:api-version',
      enforce: 'pre',
      transform(code: string, id: string) {
        return VERSION_MODULE.test(id.split('?')[0]!) ? withApiVersion(code, version) : undefined;
      },
    },
  ],
});
