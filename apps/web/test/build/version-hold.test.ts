import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { API_VERSION } from '@vibench/connection/version';
import { chromium, webkit } from 'playwright';
import { build } from 'vite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { HOSTED_RELAY_URL, hostedCsp, shellManifest } from '../../build/web-build.ts';
import { serveStatic } from './static-site.ts';

const web = path.resolve(import.meta.dirname, '../..');
const root = mkdtempSync(path.join(tmpdir(), 'version-hold-'));

async function release(id: string, api: number) {
  const outDir = path.join(root, id);
  for (const name of ['page', 'sw']) {
    const entry = path.join(web, name === 'sw' ? 'sw/sw.ts' : 'test/build/hold-page.ts');
    await build({
      configFile: false,
      envFile: false,
      publicDir: false,
      logLevel: 'error',
      resolve: { alias: { '@': path.join(web, 'src') } },
      define: {
        __VIBENCH_WEB__: JSON.stringify({ mode: 'hosted', build: id, relayUrl: HOSTED_RELAY_URL }),
        __VIBENCH_SHELL__: JSON.stringify(name === 'sw' ? shellManifest(outDir, id) : null),
      },
      plugins: [
        {
          name: 'test-version',
          enforce: 'pre',
          transform(code, file) {
            if (file.endsWith('/connection/src/version.ts'))
              return code.replace(/export const API_VERSION = \d+;/, 'export const API_VERSION = ' + api + ';');
          },
        },
      ],
      build: { outDir, emptyOutDir: false, lib: { entry, formats: ['iife'], name, fileName: () => name + '.js' } },
    });
    if (name === 'page')
      writeFileSync(path.join(outDir, 'index.html'), '<input><button>check</button><script src="/page.js"></script>');
  }
  return outDir;
}

let a: string, b: string, fix: string;
beforeAll(async () => {
  a = await release('a', API_VERSION);
  b = await release('b', API_VERSION + 1);
  fix = await release('fix', API_VERSION + 1);
}, 60000);
afterAll(() => rmSync(root, { recursive: true, force: true }));

for (const engine of [chromium, webkit]) {
  it(
    engine.name() + ' keeps A until the host upgrades, reloads once with drafts, then accepts a compatible fix',
    async () => {
      const site = await serveStatic(a, hostedCsp(HOSTED_RELAY_URL));
      const browser = await engine.launch();
      try {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
        const open = async () => {
          const page = await context.newPage();
          await page.addInitScript((api) => {
            localStorage.host ??= String(api);
          }, API_VERSION);
          await page.goto(site.url);
          await page.waitForFunction(() => document.body.dataset.build);
          return page;
        };
        const first = await open();
        expect(await first.getAttribute('body', 'data-build')).toBe('a');
        await first.waitForFunction(() => navigator.serviceWorker.controller !== null);
        site.root = b;
        const update = () =>
          navigator.serviceWorker.ready.then(async (registration) => {
            await registration.update();
            const next = registration.installing ?? registration.waiting;
            if (!next) return 'unchanged';
            return new Promise<string>((resolve) => {
              const done = () => {
                if (next.state === 'redundant' || next.state === 'activated') resolve(next.state);
              };
              next.addEventListener('statechange', done);
              done();
            });
          });
        expect(await first.evaluate(update)).toBe('redundant');
        await first.close();
        const page = await open();
        expect(await page.getAttribute('body', 'data-build')).toBe('a');
        const loads: string[] = [];
        page.on('framenavigated', (frame) => loads.push(frame.url()));
        await page.fill('input', '还没发出');
        await page.evaluate((api) => {
          localStorage.host = String(api);
        }, API_VERSION + 1);
        await page.click('button');
        await page.waitForSelector('body[data-build=b]');
        expect(await page.inputValue('input')).toBe('还没发出');
        site.root = fix;
        expect(await page.evaluate(update)).toBe('activated');
        expect(loads).toHaveLength(1);
        await page.close();
        expect(await (await open()).getAttribute('body', 'data-build')).toBe('fix');
      } finally {
        await browser.close();
        await site.close();
      }
    },
  );
}
