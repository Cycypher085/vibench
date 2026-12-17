// The hooks of a hosted check file: whatever a test started is closed after it (its open pages shot
// first when it failed), and what the file shares (harness.ts: the build, its sites, the browsers)
// after the last test. Call it once at the top of the file.
import { afterAll, afterEach } from 'vitest';
import { HostedHarness, type HostedOptions, closeHostedFile } from './harness.ts';

export interface Closable {
  close(): Promise<void>;
  shoot?(name: string): Promise<void>;
}

export function hostedChecks(defaults: HostedOptions = {}): {
  /** A harness for this test (the file's defaults under `options`), closed after it. */
  start(options?: HostedOptions): Promise<HostedHarness>;
  /** Something else this test started, closed after it. */
  track<T extends Closable>(closable: T): T;
} {
  const open: Closable[] = [];
  afterEach(async (context) => {
    for (const closable of open.splice(0)) {
      if (context.task.result?.state === 'fail') await closable.shoot?.('failed').catch(() => {});
      await closable.close();
    }
  });
  afterAll(closeHostedFile);
  const track = <T extends Closable>(closable: T): T => {
    open.push(closable);
    return closable;
  };
  return { start: async (options) => track(await HostedHarness.start({ ...defaults, ...options })), track };
}
