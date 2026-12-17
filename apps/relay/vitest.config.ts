import '../../scripts/test-guard.ts';
import { defineConfig } from 'vitest/config';
// test/resources.test.ts pushes 100 MiB through a 30-second slow reader: pnpm test:slow (in the root pnpm test:hosted), not pnpm test.
const SLOW = ['test/resources.test.ts'];
const slow = process.env.VIBENCH_RELAY_SLOW === '1';
export default defineConfig({
  // expect.poll checks every 5 ms, not every 50: the network tests wait on a few hundred polls.
  test: {
    include: slow ? SLOW : ['test/**/*.test.ts'],
    exclude: slow ? [] : SLOW,
    maxWorkers: 2,
    testTimeout: 10000,
    expect: { poll: { interval: 5 } },
  },
});
