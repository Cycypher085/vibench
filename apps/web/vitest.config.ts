import '../../scripts/test-guard.ts';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { playwright } from '@vitest/browser-playwright';
import { configDefaults, defineConfig } from 'vitest/config';
import { fakeRuntime } from './.storybook/fake-runtime.ts';

// The browser tests run in two instances of Chromium, each with its own pages, sharing one Vite server. A page keeps
// the real mouse where its last file left it, and the stories, which move a simulated one, would find it over what
// they open (test/stories-page.test.ts, kb/notes/2026-12-22-quota-panel-flaky.md).
const STORIES_FILE = 'test/stories.test.tsx';
const stories = { browser: 'chromium' as const, include: [STORIES_FILE] };
const otherBrowserTests = {
  browser: 'chromium' as const,
  name: 'browser tests (chromium)',
  exclude: [...configDefaults.exclude, STORIES_FILE],
  // The instances run side by side; with one worker (--quiet) they take turns, for one page at a time.
  // Vitest 5.0.2 applies `sequence` to an instance though its types leave it out there.
  sequence: { groupOrder: process.env.VITEST_MAX_WORKERS === '1' ? 1 : 0 },
};

export default defineConfig({
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, 'src') },
  },
  test: {
    projects: [
      // Data and logic, in Node.
      {
        extends: true,
        // Half the cores, as the Server's: just as fast alone (KI-130), and the root pnpm test runs it beside the Server.
        test: {
          name: 'logic',
          include: ['test/**/*.test.ts'],
          exclude: [...configDefaults.exclude, 'test/build/**'],
          environment: 'node',
          maxWorkers: '50%',
        },
      },
      // The builds themselves: local and hosted built with the package's scripts, the hosted shell in Chromium.
      {
        extends: true,
        test: { name: 'build', include: ['test/build/**/*.test.ts'], environment: 'node', testTimeout: 60_000 },
      },
      // Every Storybook story and the other browser tests, in Chromium, against the pretend server.
      {
        extends: true,
        plugins: [react(), tailwindcss(), fakeRuntime()],
        optimizeDeps: { include: ['react-router/dom', 'react-resizable-panels'] },
        // Which story files test/stories.test.tsx loads, e.g. STORIES=IssuePage,features/workbench/.
        define: { __STORIES__: JSON.stringify(process.env.STORIES ?? '') },
        test: {
          name: 'stories',
          include: ['test/**/*.test.tsx'],
          setupFiles: ['./.storybook/vitest.setup.ts'],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            viewport: { width: 390, height: 844 },
            instances: process.env.STORIES?.trim() ? [stories] : [stories, otherBrowserTests],
          },
        },
      },
    ],
  },
});
