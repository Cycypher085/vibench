import '../../scripts/test-guard.ts';
import { configDefaults, defineConfig } from 'vitest/config';

const enabled = process.env.VIBENCH_E2E === '1';
// pnpm test:hosted: only the tunnel and hosted Web browser checks. The full pnpm e2e keeps them too.
const hosted = process.env.VIBENCH_E2E_HOSTED === '1';
// They start a real relay and Server, most of them build the hosted Web and open it in Chromium: minutes, so not in pnpm test.
const HOSTED = [
  'test/tunnel.test.ts',
  'test/hosted.test.ts',
  'test/hosted-pairing.test.ts',
  'test/hosted-push.test.ts',
  'test/hosted-security.test.ts',
  'test/hosted-sandbox.test.ts',
  'test/hosted-direct.test.ts',
];

export default defineConfig({
  test: {
    include: hosted ? HOSTED : ['test/**/*.test.ts'],
    exclude: hosted || enabled ? configDefaults.exclude : [...configDefaults.exclude, ...HOSTED],
    // The scenarios share one server and one dispatcher and run one after another.
    fileParallelism: false,
    testTimeout: 5 * 60_000,
    hookTimeout: 3 * 60_000,
    teardownTimeout: 60_000,
    // One line per scenario when the checks actually run.
    reporters: enabled || hosted ? ['verbose'] : ['default'],
  },
});
