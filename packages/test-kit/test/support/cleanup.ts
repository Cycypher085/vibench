// A helper that registers a top-level afterEach when imported, the way Server's test/support/host.ts does.
import { afterEach } from '@vibench/test-kit';

export const cleanupLog: string[] = [];

afterEach(() => {
  cleanupLog.push('helper');
});
