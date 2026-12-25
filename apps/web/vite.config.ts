import { readFileSync } from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {
  build,
  defineConfig,
  loadEnv,
  type InlineConfig,
  type Plugin,
  type ProxyOptions,
  type ResolvedConfig,
} from 'vite';
import {
  connections,
  holdStylesheets,
  HOSTED_OUT_DIR,
  hostedCsp,
  hostedEntry,
  LICENSES,
  moveInlineScripts,
  pageCsp,
  probeManifest,
  SANDBOX_DIR,
  shellManifest,
  stylesheetLicenses,
  topBarFrom,
  webBuildFrom,
  withBootNotice,
  withPageCsp,
  workspaceNotices,
  writeBuildRecord,
} from './build/web-build.ts';
import { companionIcons } from './build/companion-icons.ts';
import { writeSandboxShell } from './build/sandbox-shell.ts';
import { workReportTemplate } from './build/work-report-template.ts';
import { NO_SHELL, type ShellManifest } from './src/lib/shell-protocol.ts';
import type { WebBuild } from './src/lib/web-build.ts';

/**
 * The service worker (sw/sw.ts) as one classic script, /sw.js, with no hash: a module worker's
 * support on iOS is not known, and a second Rollup entry would split the code it shares with the page
 * into chunks. Built after the page into the same dist/; served by a middleware during development,
 * bundled at each request (kb/plans/2026-10-28-public-access/web-push.md, 方案 8). The hosted build's worker is
 * the offline shell: it is given the page's files to keep (kb/plans/2026-11-05-hosted-offline-shell.md),
 * so a new build is a new sw.js; the local page's and the development server's keep nothing.
 */
function serviceWorker(web: WebBuild, afterBuilt?: (outDir: string) => Promise<void>): Plugin {
  let resolved: ResolvedConfig;
  const bundle = (outDir: string, write: boolean, shell: ShellManifest): InlineConfig => ({
    configFile: false,
    envDir: false,
    root: import.meta.dirname,
    logLevel: 'warn',
    resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
    // The worker knows which build it serves (src/lib/web-build.ts): a hosted page's notifications are
    // read against its pairing, the local page's are fixed.
    define: { __VIBENCH_WEB__: JSON.stringify(web), __VIBENCH_SHELL__: JSON.stringify(shell) },
    build: {
      lib: {
        entry: path.resolve(import.meta.dirname, 'sw/sw.ts'),
        formats: ['iife'],
        name: 'vibenchServiceWorker',
        fileName: () => 'sw.js',
      },
      outDir,
      emptyOutDir: false,
      copyPublicDir: false,
      write,
    },
  });
  return {
    name: 'vibench:service-worker',
    configResolved(config) {
      resolved = config;
    },
    async closeBundle() {
      if (resolved.command !== 'build') return;
      const outDir = path.resolve(resolved.root, resolved.build.outDir);
      // Every file of the page is written by now; sw.js and build.json are not part of the shell.
      if (web.appName) companionIcons(outDir, web.appName, process.env.VIBENCH_COMPANION_ICONS);
      await build(bundle(outDir, true, web.mode === 'hosted' ? shellManifest(outDir, web.build) : NO_SHELL));
      // The last file of the build is in: what needs them all (build.json) goes now.
      await afterBuilt?.(outDir);
    },
    configureServer(server) {
      server.middlewares.use('/sw.js', (_request, response, next) => {
        build(bundle(path.resolve(import.meta.dirname, 'dist'), false, NO_SHELL))
          .then((result) => {
            const [output] = Array.isArray(result) ? result : [result];
            if (!output || !('output' in output)) throw new Error('The service worker was not bundled');
            response.setHeader('Content-Type', 'text/javascript');
            response.setHeader('Cache-Control', 'no-cache');
            response.end(output.output[0].code);
          })
          .catch(next);
      });
    },
  };
}

/**
 * What goes into dist-hosted/ once the page and its service worker are in: given a sandbox origin,
 * the sandbox site's shell in sandbox/ (build/sandbox-shell.ts), which is not the page's and not in
 * its offline shell; then build.json, which lists every file, the shell's too, and the CSPs.
 */
async function hostedRelease(outDir: string, web: WebBuild): Promise<void> {
  if (web.sandboxOrigin) await writeSandboxShell(path.join(outDir, SANDBOX_DIR), web.origin!);
  writeBuildRecord(outDir, web);
}

/**
 * The hosted page (app.vibench.dev, kb/plans/2026-10-29-hosted-pwa-relay/relay-service.md「托管 Web 构建与发布交接」):
 * it starts from its own shell, not the local app; its #root says 正在加载… until React replaces it.
 * Built, its index.html carries the CSP and no inline script, its stylesheet does not hold the first
 * paint, and next to it go the probe page's manifest and, once the service worker is in, build.json.
 */
function hostedPage(web: WebBuild): Plugin {
  const relayUrl = web.relayUrl!;
  const sandboxOrigin = web.sandboxOrigin;
  const probe = () =>
    `${JSON.stringify(probeManifest(JSON.parse(readFileSync(path.resolve(import.meta.dirname, 'public/manifest.webmanifest'), 'utf8'))), null, 2)}\n`;
  return {
    name: 'vibench:hosted-page',
    enforce: 'post',
    transformIndexHtml: {
      order: 'pre',
      handler: (html, context) => {
        const page = withBootNotice(hostedEntry(html));
        return context.server ? page : withPageCsp(page, pageCsp(relayUrl, sandboxOrigin, connections(web)));
      },
    },
    configureServer(server) {
      server.middlewares.use('/probe.webmanifest', (_request, response) => {
        response.setHeader('Content-Type', 'application/manifest+json');
        response.end(probe());
      });
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const page = bundle['index.html'];
        if (page?.type !== 'asset') throw new Error('The hosted build has no index.html');
        const { html, scripts } = moveInlineScripts(String(page.source));
        page.source = holdStylesheets(html);
        for (const { fileName, code } of scripts) this.emitFile({ type: 'asset', fileName, source: code });
        this.emitFile({ type: 'asset', fileName: 'probe.webmanifest', source: probe() });
      },
    },
  };
}

export default defineConfig(({ mode }) => {
  /** Which build, from the process's environment only (build/web-build.ts). */
  const web = webBuildFrom(process.env, mode);
  const hosted = web.mode === 'hosted';
  // The local page: the process's environment plus apps/web/.env (see .env.example), the process's
  // environment winning. The hosted page reads no .env: its parameters are public and passed explicitly.
  const env = hosted ? process.env : loadEnv(mode, import.meta.dirname, '');
  /** Where /api is forwarded during development, so that the login cookie stays same-origin. */
  const serverUrl = env.VIBENCH_SERVER_URL ?? 'http://127.0.0.1:4620';
  const port = Number(env.VIBENCH_WEB_PORT ?? (hosted ? 4623 : 4621));
  /** Extra host names Vite answers to, such as a tunnel's. */
  const allowedHosts = env.TUNNEL_HOST ? [env.TUNNEL_HOST] : [];
  // The local entrance only: a passkey is used in a device's tunnel, never decided by a header
  // (kb/plans/2026-10-29-hosted-pwa-relay/pairing-login.md「清理旧入口与文档」).
  const api: ProxyOptions = { target: serverUrl, changeOrigin: false };

  return {
    plugins: [
      react(),
      tailwindcss(),
      serviceWorker(web, hosted ? (outDir) => hostedRelease(outDir, web) : undefined),
      // The work report's exported web page, one HTML file (build/work-report-template.ts).
      workReportTemplate(),
      ...(hosted ? [hostedPage(web)] : []),
      {
        name: 'vibench:licenses',
        generateBundle: {
          order: 'post',
          handler(_options, bundle) {
            const licenses = bundle[LICENSES];
            if (licenses?.type !== 'asset') throw new Error(`The Web build has no ${LICENSES}`);
            licenses.source = [
              String(licenses.source).trimEnd(),
              stylesheetLicenses(import.meta.dirname, path.resolve(import.meta.dirname, 'src/index.css')),
              workspaceNotices(import.meta.dirname),
            ].join('\n\n');
          },
        },
      },
    ],
    // What the page knows of its build (src/lib/web-build.ts).
    define: { __VIBENCH_WEB__: JSON.stringify(web), __VIBENCH_TOP_BAR__: JSON.stringify(topBarFrom(env)) },
    envDir: hosted ? false : undefined,
    resolve: {
      alias: { '@': path.resolve(import.meta.dirname, 'src') },
    },
    // The hosted build: its own directory, the bundled dependencies' licenses, and no source maps.
    build: { ...(hosted && { outDir: HOSTED_OUT_DIR, sourcemap: false }), license: { fileName: LICENSES } },
    // The hosted page talks to no server of its own: no /api proxy.
    server: {
      host: '127.0.0.1',
      port,
      strictPort: true,
      allowedHosts,
      proxy: hosted ? undefined : { '/api': api },
    },
    preview: {
      host: '127.0.0.1',
      port,
      strictPort: true,
      allowedHosts,
      proxy: hosted ? undefined : { '/api': api },
      // As the static site answers (its CSP); preview:hosted is dist-hosted/ under the real policy.
      headers: hosted
        ? { 'Content-Security-Policy': hostedCsp(web.relayUrl!, web.sandboxOrigin, web.directOrigins) }
        : undefined,
    },
  };
});
