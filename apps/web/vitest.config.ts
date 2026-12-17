import '../../scripts/test-guard.ts';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { playwright } from '@vitest/browser-playwright';
import { configDefaults, defineConfig } from 'vitest/config';
import { fakeRuntime } from './.storybook/fake-runtime.ts';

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
      // Every Storybook story, in Chromium, against the pretend server.
      {
        extends: true,
        plugins: [react(), tailwindcss(), fakeRuntime()],
        optimizeDeps: { include: ['react-router/dom', 'react-resizable-panels'] },
        // Which story files test/stories.test.tsx loads, e.g. STORIES=IssuePage,features/workbench/.
        define: { __STORIES__: JSON.stringify(process.env.STORIES ?? '') },
        test: {
          name: 'stories',
          include: process.env.STORIES?.trim() ? ['test/stories.test.tsx'] : ['test/**/*.test.tsx'],
          setupFiles: ['./.storybook/vitest.setup.ts'],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: 'chromium', viewport: { width: 390, height: 844 } }],
          },
        },
      },
    ],
  },
});
