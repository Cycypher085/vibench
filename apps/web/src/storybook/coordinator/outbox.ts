import { useState } from 'react';
import { createOutbox, type Outbox, type OutboxOptions } from '@/lib/coordinator-outbox.ts';
import { localId } from '@/lib/local-id.ts';

/**
 * The messages on their way for a page whose data a story holds: connected all along, nothing kept in the tab.
 * `deliver` is asked for each message as it was at the first render, so it reads what changes through a ref.
 */
export function useStoryOutbox(deliver: OutboxOptions['deliver']): Outbox {
  const [outbox] = useState(() =>
    createOutbox({
      deliver,
      clock: {
        now: () => Date.now(),
        after: (ms, run) => {
          const timer = setTimeout(run, ms);
          return () => clearTimeout(timer);
        },
      },
      connection: { downSince: () => undefined, watch: () => () => {} },
      surelyUnsent: () => false,
      storage: () => undefined,
      newId: localId,
    }),
  );
  return outbox;
}
