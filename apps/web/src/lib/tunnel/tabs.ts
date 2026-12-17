// What one tab of the hosted page tells the others (kb/plans/2026-10-29-hosted-pwa-relay/tunnel.md「Web 连接、凭据
// 和错误语义」): only that the pairing's generation moved on, what happened to the login, or that the
// way to the host changed (`path`, kb/plans/2026-12-04-hosted-direct-connect/direct-connection.md), never a
// secret. Each tab then reads IndexedDB itself. BroadcastChannel where there is one, else a
// storage event on a key holding the same secret-free signal.

export interface TabSignal {
  generation: number;
  kind: 'disconnect' | 'logout' | 'credentials-changed' | 'path';
}

export interface TabSync {
  post(signal: TabSignal): void;
  listen(listener: (signal: TabSignal) => void): () => void;
}

const CHANNEL = 'vibench-hosted';
const STORAGE_KEY = 'vibench-hosted-signal';

function isSignal(value: unknown): value is TabSignal {
  const signal = value as TabSignal;
  return (
    typeof value === 'object' &&
    value !== null &&
    Number.isSafeInteger(signal.generation) &&
    ['disconnect', 'logout', 'credentials-changed', 'path'].includes(signal.kind)
  );
}

export function createTabSync(scope: typeof globalThis = globalThis): TabSync {
  if (typeof scope.BroadcastChannel === 'function') {
    const channel = new scope.BroadcastChannel(CHANNEL);
    const listeners = new Set<(signal: TabSignal) => void>();
    channel.onmessage = (event: MessageEvent) => {
      if (isSignal(event.data))
        for (const listener of listeners) listener({ generation: event.data.generation, kind: event.data.kind });
    };
    return {
      post: (signal) => channel.postMessage({ generation: signal.generation, kind: signal.kind }),
      listen: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
  }
  return {
    post: (signal) => {
      try {
        scope.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...signal, at: Date.now() }));
      } catch {
        // The others find out when they come back to the foreground or before a write.
      }
    },
    listen: (listener) => {
      const onStorage = (event: StorageEvent) => {
        if (event.key !== STORAGE_KEY || !event.newValue) return;
        try {
          const value: unknown = JSON.parse(event.newValue);
          if (isSignal(value)) listener({ generation: value.generation, kind: value.kind });
        } catch {
          // Not ours.
        }
      };
      scope.addEventListener('storage', onStorage);
      return () => scope.removeEventListener('storage', onStorage);
    },
  };
}
