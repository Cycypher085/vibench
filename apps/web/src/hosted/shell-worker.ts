import { readShellReady, SHELL_ASK, type ShellAsk } from '@/lib/shell-protocol.ts';
import type { ShellWorker } from '@/lib/shell-update.ts';

// The browser's service worker as the hosted page's offline shell uses it (lib/shell-update.ts says
// what the answers mean): /sw.js for the whole site, the builds the workers say they serve, and an
// update check that follows the new worker's install to its end. Undefined without service workers.

export function browserShellWorker(): ShellWorker | undefined {
  if (!('serviceWorker' in navigator)) return undefined;
  const container = navigator.serviceWorker;
  return {
    register: async () => {
      await container.register('/sw.js', { scope: '/' });
    },
    // Messages a worker posts while the page loads wait until the document is parsed: the entry
    // listens before that.
    listen: (heard) => {
      container.addEventListener('message', (event: MessageEvent<unknown>) => {
        const build = readShellReady(event.data);
        if (build) heard(build);
      });
    },
    ask: () => container.controller?.postMessage({ type: SHELL_ASK } satisfies ShellAsk),
    controlled: () => container.controller !== null,
    update: async () => {
      const registration = await container.getRegistration('/');
      if (!registration) return null;
      await registration.update();
      // The new worker, if the site had one: installing while it keeps its files.
      const next = registration.installing ?? registration.waiting;
      return next ? { installed: installed(next) } : null;
    },
  };
}

/** True once the worker is in charge (activated), false when it was dropped (its install failed). */
function installed(worker: ServiceWorker): Promise<boolean> {
  return new Promise((resolve) => {
    const settle = () => {
      if (worker.state === 'activated') resolve(true);
      else if (worker.state === 'redundant') resolve(false);
    };
    worker.addEventListener('statechange', settle);
    settle();
  });
}
