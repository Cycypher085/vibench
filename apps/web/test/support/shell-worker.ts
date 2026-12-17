import { vi } from 'vitest';
import type { ShellWorker } from '../../src/lib/shell-update.ts';

// The browser's service worker as the hosted page sees it (src/lib/shell-update.ts's ShellWorker), for
// the logic tests: the test says what an update check finds on the static site and when an install ends.

/** The browser's service worker, as the page sees it; the test says what it finds and when installs end. */
export function fakeWorker({ controlled = true }: { controlled?: boolean } = {}) {
  let heard: (build: string) => void = () => {};
  let ended: ((kept: boolean) => void) | undefined;
  const worker = {
    asked: 0,
    updates: 0,
    registered: 0,
    /** What the next update check finds on the static site. */
    finds: 'nothing' as 'nothing' | 'newer' | 'unreachable',
    register: vi.fn(async () => {
      worker.registered += 1;
    }),
    listen: (listener: (build: string) => void) => {
      heard = listener;
    },
    ask: () => {
      worker.asked += 1;
    },
    controlled: () => controlled,
    update: async () => {
      worker.updates += 1;
      if (worker.finds === 'unreachable') throw new TypeError('Failed to update a ServiceWorker');
      if (worker.finds === 'nothing') return null;
      return {
        installed: new Promise<boolean>((resolve) => {
          ended = resolve;
        }),
      };
    },
    /** A worker posts the build it serves. */
    says: (build: string) => heard(build),
    /** The new worker's install ends: kept and in charge, or failed. */
    installEnds: (kept: boolean) => ended?.(kept),
  } satisfies ShellWorker & Record<string, unknown>;
  return worker;
}
