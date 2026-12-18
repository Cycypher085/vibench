import path from 'node:path';
import { build, type Plugin, type Rolldown } from 'vite';
import { TEMPLATE_PATH } from '../../../packages/work-report/src/template.ts';
import { templatePage } from '../src/features/work-report/export/template.ts';

// The work report's exported web page (kb/plans/2026-12-17-work-report「8. 导出的是什么」): the public replay
// as one HTML file, its script and styles inlined, so the export only has to put the public data in.
// Built with the page into dist/ (and dist-hosted/) at TEMPLATE_PATH; during development the dev server
// and Storybook build it at each request. Nothing of the app's runtime is in it: the entry imports the
// report's components and lib/work-report only.

const root = path.resolve(import.meta.dirname, '..');
const ENTRY = path.resolve(root, 'src/features/work-report/export/page.tsx');
const LICENSES = 'licenses.md';

/** The template's HTML, built now. */
export async function buildReportTemplate(): Promise<string> {
  const result = await build({
    configFile: false,
    envDir: false,
    root,
    logLevel: 'warn',
    // JSX compiled for production whatever NODE_ENV the caller runs under (a test runner says test).
    oxc: { jsx: { runtime: 'automatic', development: false } },
    resolve: { alias: { '@': path.resolve(root, 'src') } },
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
      lib: {
        entry: ENTRY,
        formats: ['iife'],
        name: 'vibenchWorkReport',
        fileName: () => 'report.js',
        cssFileName: 'report',
      },
      outDir: path.resolve(root, 'dist'),
      emptyOutDir: false,
      copyPublicDir: false,
      write: false,
      minify: true,
      license: { fileName: LICENSES },
    },
  });
  const outputs = (Array.isArray(result) ? result : [result]) as Rolldown.RolldownOutput[];
  const files = outputs.flatMap((output) => output.output);
  const text = (name: string) => {
    const file = files.find((f) => f.fileName === name);
    if (!file) return '';
    return file.type === 'chunk' ? file.code : String(file.source);
  };
  const script = text('report.js');
  if (!script) throw new Error('The work report template has no script');
  return templatePage(script, text('report.css'), text(LICENSES));
}

/** Emits the template into the build, and serves it during development. */
export function workReportTemplate(): Plugin {
  const fileName = TEMPLATE_PATH.slice(1);
  return {
    name: 'vibench:work-report-template',
    async generateBundle() {
      this.emitFile({ type: 'asset', fileName, source: await buildReportTemplate() });
    },
    configureServer(server) {
      server.middlewares.use(TEMPLATE_PATH, (_request, response, next) => {
        buildReportTemplate()
          .then((html) => {
            response.setHeader('Content-Type', 'text/html; charset=utf-8');
            response.setHeader('Cache-Control', 'no-cache');
            response.end(html);
          })
          .catch(next);
      });
    },
  };
}
