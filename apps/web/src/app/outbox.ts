import { createOutbox, type Outbox, type OutboxOptions } from '@/lib/coordinator-outbox.ts';
import { localId } from '@/lib/local-id.ts';
import type { PushStream } from '@/lib/stream.ts';

/**
 * The page's list of messages on their way to a Coordinator (lib/coordinator-outbox.ts), with the browser's clock.
 * Whether the page is connected is what its push channel says, as the notice at its top has it.
 */
export function createPageOutbox({
  stream,
  ...options
}: Pick<OutboxOptions, 'deliver' | 'surelyUnsent' | 'storage'> & { stream: PushStream }): Outbox {
  // A channel that never opened yet has no time it went away.
  const opened = Date.now();
  return createOutbox({
    ...options,
    clock: {
      now: () => Date.now(),
      after: (ms, run) => {
        const timer = setTimeout(run, ms);
        return () => clearTimeout(timer);
      },
    },
    connection: {
      downSince: () => (stream.state === 'open' ? undefined : (stream.downSince ?? opened)),
      // The channel says it is open before what the page holds turns to the new connection (runtime.ts, onReady): sent
      // at once, a message would have its receipt taken for the old one's, and left out of the Thread.
      watch: (listener) => stream.watch(() => queueMicrotask(listener)),
    },
    newId: localId,
  });
}
