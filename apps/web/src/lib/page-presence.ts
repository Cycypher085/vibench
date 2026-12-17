import type { PushStream } from './stream.ts';
import type { ConnectionControl, ConnectionStatus } from './tunnel/connection.ts';
import { isUp } from './tunnel/connection-notice.ts';

// What the browser says of the page, and what the page does with it. The connection and the push
// channel can die without saying so (a phone switching networks, a page frozen in the background):
// they are started over whenever that may have happened. What the browser said is kept for the
// connection notices (lib/connection-signal.ts).

/** Away longer than this, the connections are not trusted to still be there. */
const BACKGROUND_RECONNECT_MS = 10_000;

interface PresenceState {
  /** Since when the browser has said the network is gone. */
  offlineSince: number | undefined;
  /** When the page last came back from a long while away (or from being frozen). */
  quietFrom: number;
}

export interface PagePresence {
  readonly state: PresenceState;
  watch: (listener: () => void) => () => void;
  offline(): void;
  online(): void;
  cameBack(): void;
}

export function createPagePresence(): PagePresence {
  let state: PresenceState = { offlineSince: undefined, quietFrom: 0 };
  const listeners = new Set<() => void>();
  const set = (changes: Partial<PresenceState>) => {
    state = { ...state, ...changes };
    for (const listener of listeners) listener();
  };
  return {
    get state() {
      return state;
    },
    watch: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    offline: () => set({ offlineSince: state.offlineSince ?? Date.now() }),
    online: () => set({ offlineSince: undefined }),
    cameBack: () => set({ quietFrom: Date.now() }),
  };
}

export interface FollowPageOptions {
  window: EventTarget;
  document: EventTarget & { readonly visibilityState: DocumentVisibilityState };
  presence: PagePresence;
  stream: Pick<PushStream, 'state' | 'reconnect' | 'networkLost'>;
  /** The hosted page's; undefined on the Mac's own page. */
  connection: ConnectionControl | undefined;
  checkVersion: () => unknown;
  /** The tunnel is up again after being away: what changed meanwhile is read again. */
  onBack: () => void;
}

export function followPage(options: FollowPageOptions): void {
  const { window, document, presence, stream, connection, checkVersion } = options;
  const handshake = () => connection?.resume({ handshake: true }).catch(() => undefined);

  // Counts the times the network was said gone: what an earlier handshake finds on ending is stale.
  let losses = 0;
  window.addEventListener('offline', () => {
    losses += 1;
    presence.offline();
    connection?.networkLost();
    stream.networkLost();
  });
  window.addEventListener('online', () => {
    // After the browser said the network was gone, the tunnel from before may be half open: a new
    // handshake, and only once it has started is the page no longer said to be offline.
    const wasOffline = presence.state.offlineSince !== undefined;
    if (!wasOffline) connection?.retry();
    void checkVersion();
    stream.reconnect();
    const loss = losses;
    const back = () => {
      if (loss === losses) presence.online();
    };
    if (wasOffline && connection) void handshake()?.then(back);
    else back();
  });

  let hiddenSince: number | undefined;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenSince = Date.now();
      return;
    }
    const away = hiddenSince !== undefined && Date.now() - hiddenSince > BACKGROUND_RECONNECT_MS;
    hiddenSince = undefined;
    // Before anything is awaited: what went down while away gets its two seconds again.
    if (away) presence.cameBack();
    void (async () => {
      // The hosted page reads its pairing again, and after a while away does not trust the old tunnel.
      await connection?.resume({ handshake: away }).catch(() => undefined);
      // The versions are asked however long the page was away: the server may have been upgraded
      // meanwhile, and the requests and the push channel wait for the answer.
      void checkVersion();
      if (away) stream.reconnect();
    })();
  });
  // Chromium says when it froze the page: the tunnel from before cannot be trusted to be there.
  document.addEventListener('resume', () => {
    presence.cameBack();
    void handshake();
  });

  if (!connection) return;
  let before: ConnectionStatus = connection.state.status;
  connection.watch(() => {
    const now = connection.state.status;
    const back = now === 'connected' && !isUp(before) && before !== 'connecting';
    before = now;
    if (!back) return;
    options.onBack();
    // The tunnel's push channel does not retry by itself: one that gave up would wait its 5 seconds.
    if (stream.state === 'closed') stream.reconnect();
  });
}
