import { useLayoutEffect } from 'react';
import { stream, sync, userClock, version } from '@/app/runtime.ts';
import { reportActivity } from '@/lib/user-presence.ts';

export function useCoordinatorPresence(id: string | undefined, connected: boolean) {
  useLayoutEffect(() => {
    if (!id || !connected) return;
    return reportActivity(
      { page: document, win: window, ...userClock },
      () => stream.state === 'open' && version.state.status === 'equal',
      // A failed report must not delay a push. Wait for new input to try again.
      (idleMs) => void sync.coordinators.markActive(id, idleMs).catch(() => {}),
    );
  }, [id, connected]);
}
