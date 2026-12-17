import { vi } from '@vibench/test-kit';
import { AgentDirectory } from '../../src/domain/agent-directory.ts';

export interface HeldPreflight {
  /** Resolves once the first look into the device's agents has its answer and is being held. */
  entered: Promise<void>;
  release(): void;
  /** Releases it if still held and puts the directory back. Call it in finally. */
  restore(): void;
}

/**
 * Holds the next look into a device's agents until release() is called: the preflight that every
 * start, resume and execution goes through before anything is written. What the server does
 * meanwhile is what a second command arriving at that moment meets.
 */
export function holdFirstPreflight(): HeldPreflight {
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  const list = AgentDirectory.prototype.list;
  const spy = vi.spyOn(AgentDirectory.prototype, 'list').mockImplementationOnce(async function (
    this: AgentDirectory,
    ...args
  ) {
    const result = await list.apply(this, args);
    entered.resolve();
    await released.promise;
    return result;
  });
  return {
    entered: entered.promise,
    release: () => released.resolve(),
    restore: () => {
      released.resolve();
      spy.mockRestore();
    },
  };
}
