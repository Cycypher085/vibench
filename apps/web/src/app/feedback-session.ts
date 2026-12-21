import type { QueryClient } from '@tanstack/react-query';
import type { User } from '@/lib/api/types.ts';
import { incidents } from '@/lib/diagnostics.ts';
import { queryKeys } from '@/lib/query-keys.ts';

// The login cache owns the identity. A tab notified by another tab stays anonymous for
// diagnostics until its own next successful /me or login. Never trigger that read here.
export function followLogin(client: QueryClient) {
  let user: string | undefined;
  let requestedAt: number | undefined;
  client.getQueryCache().subscribe((event) => {
    if (event.query.queryKey[0] !== queryKeys.me[0]) return;
    if (event.type === 'removed') {
      user = undefined;
      incidents.reset(false);
    } else if (event.type === 'updated' && event.action.type === 'fetch') {
      requestedAt = incidents.epoch;
    } else if (event.type === 'updated' && event.action.type === 'success') {
      // An older /me can still resolve after a cross-tab invalidation or a new login.
      if (!event.action.manual && requestedAt !== incidents.epoch) return;
      const next = (event.query.state.data as User | undefined)?.id;
      if (user !== next || !incidents.active) incidents.reset(!!next);
      user = next;
    }
  });
}

let channel: BroadcastChannel | undefined;
const changed = 'vibench.login.changed';

export function followOtherTabs() {
  document.addEventListener('visibilitychange', incidents.prune);
  window.addEventListener('pageshow', incidents.prune);
  if (typeof BroadcastChannel === 'function') {
    channel = new BroadcastChannel(changed);
    channel.onmessage = () => incidents.reset(false);
  } else {
    window.addEventListener('storage', (event) => {
      if (event.key === changed) incidents.reset(false);
    });
  }
}

export function loginChanged() {
  incidents.reset(false);
  if (channel) channel.postMessage(null);
  else {
    try {
      localStorage.setItem(changed, '1');
      localStorage.removeItem(changed);
    } catch {
      // Storage refused. The session cache and hosted pairing still report invalidation.
    }
  }
}
